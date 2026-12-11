import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express, { type Express, type Request, type Response } from 'express';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import { GoogleGenAI, Type } from '@google/genai';
import {
  SESSION_COOKIE_NAME,
  STATE_COOKIE_NAME,
  type SocialOAuthPlatform,
  consumeOAuthState,
  createOAuthState,
  getRedirectUri,
  getSocialSessionTokens,
  isAllowedRequestOrigin,
  parseCookies,
  removeSocialPlatformFromSession,
  renderOAuthCallbackHtml,
  saveSocialSessionToken,
} from './server/oauthHelpers.ts';
import { buildZipBuffer, collectDirectoryZipEntries } from './server/zipBuilder.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface FirebaseClientConfig {
  projectId: string;
  firestoreDatabaseId?: string;
}

const firebaseConfigPath = path.resolve(__dirname, 'firebase-applet-config.json');
const firebaseConfig = JSON.parse(
  fs.readFileSync(firebaseConfigPath, 'utf8')
) as FirebaseClientConfig;

const adminApp = getApps().length
  ? getApp()
  : initializeApp({ projectId: firebaseConfig.projectId });
const adminAuth = getAuth(adminApp);

const SUPER_ADMIN_EMAILS = new Set([
  'bushrakhantalentagency@gmail.com',
]);
const ACTIVE_STAFF_ROLES = new Set([
  'owner',
  'agency_manager',
  'receptionist',
  'registration_officer',
  'talent_manager',
  'social_media',
  'casting_manager',
  'accounts_manager',
  'ad_coordinator',
  'content_editor',
]);

const PAYMENT_TOKEN_TTL_MS = 15 * 60 * 1000;
const issuedNonces = new Map<string, number>();
const consumedNonces = new Map<string, number>();

function pruneNonces(nowMs: number): void {
  for (const [jti, exp] of issuedNonces.entries()) {
    if (exp < nowMs) issuedNonces.delete(jti);
  }
  for (const [jti, exp] of consumedNonces.entries()) {
    if (exp < nowMs) consumedNonces.delete(jti);
  }
}

const parsedPort = Number(process.env.PORT);
const PORT = Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 3000;

const distPath = path.resolve(__dirname, 'dist');
const distIndexPath = path.join(distPath, 'index.html');
const hasDistBuild = fs.existsSync(distIndexPath);

const isDevLifecycle = process.env.npm_lifecycle_event === 'dev';
const isAiStudioDev = Boolean(process.env.K_SERVICE && process.env.K_SERVICE.startsWith('ais-dev-'));
const IS_PROD =
  process.env.NODE_ENV === 'production' ||
  process.env.npm_lifecycle_event === 'start' ||
  (Boolean(process.env.K_SERVICE) && !isAiStudioDev) ||
  (!isDevLifecycle && hasDistBuild && process.env.NODE_ENV !== 'development');

// Ephemeral fallback when PAYMENT_SESSION_SECRET env is unset
const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

interface InitiateBody {
  channel?: unknown;
  amountPkr?: unknown;
  mobile?: unknown;
  itemType?: unknown;
  artistName?: unknown;
  artistCode?: unknown;
}

interface VerifyBody {
  txRef?: unknown;
  channel?: unknown;
  amountPkr?: unknown;
  mobile?: unknown;
  itemType?: unknown;
  verificationToken?: unknown;
  merchantTxnRef?: unknown;
}

interface SignedPaymentSession {
  jti: string;
  uid: string;
  txRef: string;
  channel: 'JazzCash' | 'Easypaisa' | 'Cash';
  amountPkr: number;
  mobile: string;
  itemType: 'registration_fee' | 'certificate_fee';
  issuedAtMs: number;
  expiresAtMs: number;
}

interface FirestoreDocResponse {
  fields?: Record<
    string,
    {
      stringValue?: string;
      booleanValue?: boolean;
    }
  >;
}

function getSessionSecret(): string {
  return (
    process.env.PAYMENT_SESSION_SECRET ||
    process.env.JAZZCASH_INTEGRITY_SALT ||
    EPHEMERAL_SECRET
  );
}

function getRegistrationPricing(): {
  registrationFeePkr: number;
  standardFeePkr: number;
  promoFeePkr: number;
  promoEndDate: string;
  isNewYearOffer: boolean;
  certificateFeePkr: number;
} {
  const dateKey = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Karachi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  const isNewYearOffer = dateKey <= '2027-01-15';
  return {
    registrationFeePkr: isNewYearOffer ? 1250 : 2500,
    standardFeePkr: 2500,
    promoFeePkr: 1250,
    promoEndDate: '2027-01-15',
    isNewYearOffer,
    certificateFeePkr: 300,
  };
}

function isGatewayConfigured(channel: 'JazzCash' | 'Easypaisa'): boolean {
  if (channel === 'JazzCash') {
    return Boolean(
      process.env.JAZZCASH_MERCHANT_ID &&
        process.env.JAZZCASH_PASSWORD &&
        process.env.JAZZCASH_INTEGRITY_SALT
    );
  }
  return Boolean(process.env.EASYPAISA_STORE_ID && process.env.EASYPAISA_HASH_KEY);
}

function signPaymentSession(session: SignedPaymentSession): string {
  const payloadB64 = Buffer.from(JSON.stringify(session), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payloadB64)
    .digest('hex');
  return `${payloadB64}.${sig}`;
}

function verifyPaymentSignature(token: string): SignedPaymentSession | null {
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;
  const payloadB64 = token.slice(0, dotIdx);
  const providedSig = token.slice(dotIdx + 1);
  if (!payloadB64 || !providedSig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payloadB64)
    .digest('hex');
  if (providedSig.length !== expectedSig.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(providedSig), Buffer.from(expectedSig))) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as Partial<SignedPaymentSession>;
    if (
      !parsed ||
      typeof parsed.jti !== 'string' ||
      typeof parsed.uid !== 'string' ||
      typeof parsed.txRef !== 'string' ||
      (parsed.channel !== 'JazzCash' &&
        parsed.channel !== 'Easypaisa' &&
        parsed.channel !== 'Cash') ||
      typeof parsed.amountPkr !== 'number' ||
      typeof parsed.mobile !== 'string' ||
      (parsed.itemType !== 'registration_fee' && parsed.itemType !== 'certificate_fee') ||
      typeof parsed.issuedAtMs !== 'number' ||
      typeof parsed.expiresAtMs !== 'number'
    ) {
      return null;
    }
    return parsed as SignedPaymentSession;
  } catch {
    return null;
  }
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : null;
}

async function verifyCaller(
  req: Request
): Promise<{ uid: string; email: string; emailVerified: boolean; idToken: string } | null> {
  const idToken = extractBearerToken(req);
  if (!idToken) return null;
  try {
    const decoded: DecodedIdToken = await adminAuth.verifyIdToken(idToken);
    if (!decoded.uid) return null;
    return {
      uid: decoded.uid,
      email: (decoded.email || '').toLowerCase(),
      emailVerified: Boolean(decoded.email_verified),
      idToken,
    };
  } catch {
    return null;
  }
}

async function fetchSelfFirestoreDoc(
  collectionName: 'admins' | 'staff_roles',
  uid: string,
  idToken: string
): Promise<FirestoreDocResponse | null> {
  const dbId = encodeURIComponent(firebaseConfig.firestoreDatabaseId || '(default)');
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    firebaseConfig.projectId
  )}/databases/${dbId}/documents/${collectionName}/${encodeURIComponent(uid)}`;
  try {
    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    if (!resp.ok) return null;
    return (await resp.json()) as FirestoreDocResponse;
  } catch {
    return null;
  }
}

async function isVerifiedSuperAdmin(caller: {
  uid: string;
  email: string;
  emailVerified: boolean;
  idToken: string;
}): Promise<boolean> {
  if (caller.emailVerified && SUPER_ADMIN_EMAILS.has(caller.email)) {
    return true;
  }
  const adminDoc = await fetchSelfFirestoreDoc('admins', caller.uid, caller.idToken);
  return adminDoc?.fields?.role?.stringValue === 'super_admin';
}

async function isVerifiedAgencyStaff(caller: {
  uid: string;
  email: string;
  emailVerified: boolean;
  idToken: string;
}): Promise<boolean> {
  if (caller.emailVerified && SUPER_ADMIN_EMAILS.has(caller.email)) {
    return true;
  }

  const [adminDoc, staffDoc] = await Promise.all([
    fetchSelfFirestoreDoc('admins', caller.uid, caller.idToken),
    fetchSelfFirestoreDoc('staff_roles', caller.uid, caller.idToken),
  ]);

  if (adminDoc?.fields) {
    const adminRole = adminDoc.fields.role?.stringValue || 'owner';
    if (adminRole === 'owner' || adminRole === 'super_admin') {
      return true;
    }
  }

  if (staffDoc?.fields) {
    const active = staffDoc.fields.active?.booleanValue === true;
    const role = staffDoc.fields.role?.stringValue || '';
    if (active && ACTIVE_STAFF_ROLES.has(role)) {
      return true;
    }
  }

  return false;
}

function normalizePkMobile(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.startsWith('92') && digits.length === 12) {
    return '0' + digits.slice(2);
  }
  return digits;
}

function isValidPkMobile(raw: string): boolean {
  const normalized = normalizePkMobile(raw);
  return /^03[0-9]{9}$/.test(normalized);
}

function sanitizeText(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

const DISCLAIMERS = {
  en: 'Official Notice: This registration or service fee covers digital database listing, screening and profile management at Bushra Khan Talent Agency (BKTA). It does not guarantee casting, selection or paid roles.',
  ur: 'اہم اعلان: یہ فیس بشریٰ خان ٹیلنٹ ایجنسی (BKTA) کے ڈیجیٹل ڈیٹا بیس اندراج، اسکریننگ اور پروفائل مینجمنٹ کے لیے ہے۔ یہ فیس کسی ڈرامے، فلم یا اشتہار میں کام یا سلیکشن کی ضمانت نہیں دیتی۔',
};

function mountProductionStatic(app: Express): void {
  app.use(
    '/assets',
    express.static(path.join(distPath, 'assets'), {
      maxAge: '7d',
      immutable: true,
    })
  );
  app.use(
    express.static(distPath, {
      index: false,
      maxAge: '1h',
      dotfiles: 'allow',
    })
  );
  app.get('*', (_req: Request, res: Response) => {
    if (!fs.existsSync(distIndexPath)) {
      res.status(503).send('Production bundle not found. Run npm run build.');
      return;
    }
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.sendFile(distIndexPath);
  });
}

const SERVER_BOOT_BUILD_ID = new Date().toISOString();

const FALLBACK_PUBLIC_APP_URL =
  'https://ais-pre-5oq7xwzy3amyz5ilecvtx6-994822453042.asia-southeast1.run.app';

function resolvePublicAppUrl(req?: Request): string {
  const configuredAppUrl = (process.env['APP_URL'] || '').trim().replace(/\/+$/, '');
  const proto = req
    ? (req.headers['x-forwarded-proto'] as string | undefined)?.split(',')[0]?.trim() ||
      req.protocol ||
      'https'
    : 'https';
  const hostHeader = req?.get('host');
  const requestOrigin = hostHeader ? `${proto}://${hostHeader}` : '';

  const candidate =
    requestOrigin.startsWith('http') &&
    !requestOrigin.startsWith('http://127.0.0.1') &&
    !requestOrigin.startsWith('http://localhost')
      ? requestOrigin
      : configuredAppUrl && !configuredAppUrl.includes('MY_APP_URL')
        ? configuredAppUrl
        : FALLBACK_PUBLIC_APP_URL;

  if (candidate.startsWith('http://127.0.0.1') || candidate.startsWith('http://localhost')) {
    return FALLBACK_PUBLIC_APP_URL;
  }
  return candidate;
}

function getAppVersionInfo(req?: Request) {
  let buildId = SERVER_BOOT_BUILD_ID;
  try {
    if (fs.existsSync(distIndexPath)) {
      const stat = fs.statSync(distIndexPath);
      buildId = stat.mtime.toISOString();
    }
  } catch {
    // Keep SERVER_BOOT_BUILD_ID fallback
  }
  const publicAppUrl = resolvePublicAppUrl(req);
  return {
    version: '1.0.0',
    buildId,
    packageName: 'com.aistudio.bkta.kqzmrt',
    mode: IS_PROD ? 'production' : 'development',
    liveSync: 'firestore-realtime',
    autoUpdate: true,
    publicAppUrl,
    publicRegisterUrl: `${publicAppUrl}/#register`,
    androidProjectDownloadUrl: '/api/android/project.zip',
    assetLinksUrl: '/.well-known/assetlinks.json',
  };
}

export async function createBktaServer(): Promise<{ app: Express; httpServer: http.Server }> {
  const app = express();
  const httpServer = http.createServer(app);
  // Required behind Nginx TLS termination so Secure + SameSite=None cookies persist inside the iframe
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, service: 'bkta-web-portal', mode: IS_PROD ? 'production' : 'development' });
  });

  app.get('/api/app-version', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.json(getAppVersionInfo(req));
  });

  app.get('/.well-known/assetlinks.json', (_req: Request, res: Response) => {
    const assetLinksPath = path.resolve(__dirname, 'public', '.well-known', 'assetlinks.json');
    if (!fs.existsSync(assetLinksPath)) {
      res.status(404).json({ error: 'assetlinks.json not found' });
      return;
    }
    try {
      const raw = JSON.parse(fs.readFileSync(assetLinksPath, 'utf8')) as Array<{
        relation: string[];
        target: {
          namespace: string;
          package_name: string;
          sha256_cert_fingerprints: string[];
        };
      }>;
      const envFingerprints = (process.env['ANDROID_SHA256_FINGERPRINTS'] || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (envFingerprints.length > 0 && raw[0]?.target) {
        raw[0].target.sha256_cert_fingerprints = envFingerprints;
      }
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.send(JSON.stringify(raw, null, 2));
    } catch {
      res.status(500).json({ error: 'Unable to parse assetlinks.json' });
    }
  });

  app.get('/api/android/project.zip', (req: Request, res: Response) => {
    const androidDir = path.resolve(__dirname, 'android');
    if (!fs.existsSync(androidDir)) {
      res.status(404).json({ error: 'Android Studio project directory not found.' });
      return;
    }
    const entries = collectDirectoryZipEntries(androidDir, 'BKTA-Android');
    if (entries.length === 0) {
      res.status(404).json({ error: 'No Android project files available.' });
      return;
    }

    const liveBaseUrl = resolvePublicAppUrl(req);

    let liveHost = '';
    try {
      liveHost = new URL(liveBaseUrl).host;
    } catch {
      liveHost = '';
    }

    const patchedEntries = entries.map((entry) => {
      if (entry.archivePath === 'BKTA-Android/app/build.gradle.kts') {
        const text = entry.content.toString('utf8').replace(
          /buildConfigField\(\s*"String",\s*"BKTA_BASE_URL",\s*"\\"[^"]+\\""\s*\)/,
          `buildConfigField(\n            "String",\n            "BKTA_BASE_URL",\n            "\\"${liveBaseUrl}\\""\n        )`
        );
        return { ...entry, content: Buffer.from(text, 'utf8') };
      }
      if (entry.archivePath === 'BKTA-Android/app/src/main/AndroidManifest.xml' && liveHost) {
        let text = entry.content.toString('utf8');
        if (!text.includes(`android:host="${liveHost}"`)) {
          text = text.replace(
            '<data android:scheme="https" android:host="www.bktalentagency.com" />',
            `<data android:scheme="https" android:host="www.bktalentagency.com" />\n                <data android:scheme="https" android:host="${liveHost}" />`
          );
        }
        return { ...entry, content: Buffer.from(text, 'utf8') };
      }
      return entry;
    });

    const zipBuffer = buildZipBuffer(patchedEntries);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="BKTA-Android-Studio-Project.zip"');
    res.setHeader('Content-Length', String(zipBuffer.length));
    res.send(zipBuffer);
  });

  app.get('/api/payments/config', (_req: Request, res: Response) => {
    const jazzcashConfigured = isGatewayConfigured('JazzCash');
    const easypaisaConfigured = isGatewayConfigured('Easypaisa');
    const pricing = getRegistrationPricing();
    res.json({
      jazzcashConfigured,
      easypaisaConfigured,
      mode: jazzcashConfigured || easypaisaConfigured ? 'live_merchant' : 'accounts_verification',
      ...pricing,
      disclaimers: DISCLAIMERS,
    });
  });

  app.post('/api/payments/initiate', async (req: Request, res: Response) => {
    const caller = await verifyCaller(req);
    if (!caller) {
      res.status(401).json({ error: 'Please sign in before initiating payment.' });
      return;
    }

    const body = (req.body || {}) as InitiateBody;
    const channel =
      body.channel === 'JazzCash' || body.channel === 'Easypaisa' || body.channel === 'Cash'
        ? body.channel
        : null;
    const itemType =
      body.itemType === 'registration_fee' || body.itemType === 'certificate_fee' ? body.itemType : null;
    const mobile = sanitizeText(body.mobile, 24);
    const artistName = sanitizeText(body.artistName, 120) || 'BKTA Artist';
    const artistCode = sanitizeText(body.artistCode, 32) || 'PENDING';

    if (!channel) {
      res.status(400).json({ error: 'Select JazzCash, Easypaisa or Cash payment channel.' });
      return;
    }
    if (!itemType) {
      res.status(400).json({ error: 'Invalid payment item type.' });
      return;
    }
    if (!isValidPkMobile(mobile)) {
      res.status(400).json({ error: 'Enter a valid Pakistani mobile number (03XXXXXXXXX).' });
      return;
    }

    // Server authoritatively computes fee; only Super Admin may pass a custom discount fee
    const pricing = getRegistrationPricing();
    let authoritativeAmountPkr =
      itemType === 'certificate_fee' ? pricing.certificateFeePkr : pricing.registrationFeePkr;

    if (itemType === 'registration_fee' && body.amountPkr !== undefined) {
      const requestedAmount =
        typeof body.amountPkr === 'number' ? Math.round(body.amountPkr) : Number(body.amountPkr);
      if (
        Number.isFinite(requestedAmount) &&
        requestedAmount >= 0 &&
        requestedAmount <= pricing.standardFeePkr &&
        requestedAmount !== authoritativeAmountPkr
      ) {
        const superAdmin = await isVerifiedSuperAdmin(caller);
        if (superAdmin) {
          authoritativeAmountPkr = requestedAmount;
        }
      }
    }

    const normalizedMobile = normalizePkMobile(mobile);
    const prefix =
      channel === 'JazzCash' ? 'BKTA-JC' : channel === 'Easypaisa' ? 'BKTA-EP' : 'BKTA-CASH';
    const stamp = Date.now().toString(36).toUpperCase();
    const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
    const txRef = `${prefix}-${stamp}-${rand}`;
    const issuedAtMs = Date.now();
    const expiresAtMs = issuedAtMs + PAYMENT_TOKEN_TTL_MS;
    const issuedAt = new Date(issuedAtMs).toISOString();
    const expiresAt = new Date(expiresAtMs).toISOString();
    const jti = crypto.randomBytes(16).toString('hex');

    pruneNonces(issuedAtMs);
    issuedNonces.set(jti, expiresAtMs);

    const gatewayLive = channel !== 'Cash' && isGatewayConfigured(channel);
    let merchantSignature: string | null = null;
    if (gatewayLive && channel === 'JazzCash' && process.env.JAZZCASH_INTEGRITY_SALT) {
      const ppAmount = String(authoritativeAmountPkr * 100);
      const rawHash = `${process.env.JAZZCASH_INTEGRITY_SALT}&${ppAmount}&PKR&${process.env.JAZZCASH_MERCHANT_ID}&${txRef}`;
      merchantSignature = crypto
        .createHmac('sha256', process.env.JAZZCASH_INTEGRITY_SALT)
        .update(rawHash)
        .digest('hex')
        .toUpperCase();
    } else if (gatewayLive && channel === 'Easypaisa' && process.env.EASYPAISA_HASH_KEY) {
      const rawHash = `amount=${authoritativeAmountPkr.toFixed(1)}&orderRefNum=${txRef}&storeId=${process.env.EASYPAISA_STORE_ID}`;
      merchantSignature = crypto
        .createHmac('sha256', process.env.EASYPAISA_HASH_KEY)
        .update(rawHash)
        .digest('hex')
        .toUpperCase();
    }

    const verificationToken = signPaymentSession({
      jti,
      uid: caller.uid,
      txRef,
      channel,
      amountPkr: authoritativeAmountPkr,
      mobile: normalizedMobile,
      itemType,
      issuedAtMs,
      expiresAtMs,
    });

    res.json({
      txRef,
      channel,
      amountPkr: authoritativeAmountPkr,
      mobile: normalizedMobile,
      itemType,
      artistName,
      artistCode,
      issuedAt,
      expiresAt,
      gatewayMode: gatewayLive ? 'live_merchant' : 'accounts_verification',
      merchantSignature,
      verificationToken,
      instructions:
        channel === 'JazzCash'
          ? `Send ${authoritativeAmountPkr.toLocaleString()} PKR to BKTA JazzCash (+92-311-2937869) from ${normalizedMobile}, then enter your JazzCash Transaction ID (TID) below for Accounts Desk verification (Ref: ${txRef}).`
          : channel === 'Easypaisa'
            ? `Send ${authoritativeAmountPkr.toLocaleString()} PKR to BKTA Easypaisa (+92-311-2937869) from ${normalizedMobile}, then enter your Easypaisa Transaction ID (TID) below for Accounts Desk verification (Ref: ${txRef}).`
            : `Present PKR ${authoritativeAmountPkr.toLocaleString()} cash at BKTA Head Office (SI-07, 6th Floor, Mateen Shopping Galaxy, Block 10-A, Gulshan-e-Iqbal, Karachi) and quote Slip Ref: ${txRef} (Contact: ${normalizedMobile}).`,
      disclaimers: DISCLAIMERS,
    });
  });

  app.post('/api/payments/verify', async (req: Request, res: Response) => {
    const caller = await verifyCaller(req);
    if (!caller) {
      res.status(401).json({ error: 'Authentication required to submit payment verification.' });
      return;
    }

    const body = (req.body || {}) as VerifyBody;
    const txRef = sanitizeText(body.txRef, 80);
    const channel =
      body.channel === 'JazzCash' || body.channel === 'Easypaisa' || body.channel === 'Cash'
        ? body.channel
        : null;
    const itemType =
      body.itemType === 'registration_fee' || body.itemType === 'certificate_fee' ? body.itemType : null;
    const mobile = sanitizeText(body.mobile, 24);
    const verificationToken = sanitizeText(body.verificationToken, 600);
    const merchantTxnRef = sanitizeText(body.merchantTxnRef, 64);

    if (!txRef || !channel || !itemType || !isValidPkMobile(mobile) || !verificationToken) {
      res.status(400).json({ error: 'Incomplete payment submission payload.' });
      return;
    }

    if (
      (channel === 'JazzCash' || channel === 'Easypaisa') &&
      !/^[a-zA-Z0-9_-]{4,64}$/.test(merchantTxnRef)
    ) {
      res.status(400).json({
        error: `Enter a valid ${channel} Transaction ID (TID, 4–64 alphanumeric characters).`,
      });
      return;
    }

    const normalizedMobile = normalizePkMobile(mobile);
    const session = verifyPaymentSignature(verificationToken);

    if (!session) {
      res.status(403).json({ error: 'Invalid payment session signature.' });
      return;
    }

    const nowMs = Date.now();
    pruneNonces(nowMs);

    if (nowMs > session.expiresAtMs) {
      issuedNonces.delete(session.jti);
      res.status(403).json({
        error: 'Payment session expired (15-minute window). Please start a fresh payment session.',
      });
      return;
    }

    if (
      session.uid !== caller.uid ||
      session.txRef !== txRef ||
      session.channel !== channel ||
      session.itemType !== itemType ||
      session.mobile !== normalizedMobile
    ) {
      res.status(403).json({ error: 'Payment session mismatch. Please re-initiate checkout.' });
      return;
    }

    if (consumedNonces.has(session.jti) || !issuedNonces.has(session.jti)) {
      res.status(409).json({
        error: 'This payment verification token has already been used. Initiate a new session if needed.',
      });
      return;
    }

    // Consume single-use token before responding
    issuedNonces.delete(session.jti);
    consumedNonces.set(session.jti, session.expiresAtMs);

    res.json({
      verified: true,
      txRef: session.txRef,
      merchantTxnRef: channel === 'Cash' ? session.txRef : merchantTxnRef,
      channel: session.channel,
      accountName:
        session.channel === 'JazzCash'
          ? 'JazzCash Merchant'
          : session.channel === 'Easypaisa'
            ? 'Easypaisa Merchant'
            : 'Petty Cash',
      amountPkr: session.amountPkr,
      mobile: session.mobile,
      itemType: session.itemType,
      status: 'pending',
      verifiedAt: new Date(nowMs).toISOString(),
      disclaimers: DISCLAIMERS,
    });
  });

  app.get('/api/notifications/config', (_req: Request, res: Response) => {
    const whatsappConfigured = Boolean(
      process.env.WHATSAPP_CLOUD_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID
    );
    const smsConfigured = Boolean(
      process.env.TWILIO_ACCOUNT_SID &&
        process.env.TWILIO_AUTH_TOKEN &&
        process.env.TWILIO_FROM_NUMBER
    );
    res.json({
      whatsappConfigured,
      smsConfigured,
      mode: whatsappConfigured || smsConfigured ? 'live_gateway' : 'managed_queue',
    });
  });

  app.post('/api/notifications/bulk-audition', async (req: Request, res: Response) => {
    const caller = await verifyCaller(req);
    if (!caller) {
      res.status(401).json({ error: 'Authentication required for bulk audition notifications.' });
      return;
    }
    const staffAuthorized = await isVerifiedAgencyStaff(caller);
    if (!staffAuthorized) {
      res.status(403).json({
        error: 'Forbidden: Only active BKTA agency staff can dispatch bulk audition notifications.',
      });
      return;
    }

    const body = (req.body || {}) as {
      channel?: unknown;
      auditionDate?: unknown;
      auditionTime?: unknown;
      venue?: unknown;
      messageTemplate?: unknown;
      recipients?: unknown;
    };

    const channel = body.channel === 'WhatsApp' || body.channel === 'SMS' ? body.channel : null;
    const auditionDate = sanitizeText(body.auditionDate, 40);
    const auditionTime = sanitizeText(body.auditionTime, 40) || '11:00 AM';
    const venue =
      sanitizeText(body.venue, 160) ||
      'SI-07, 6th Floor, Mateen Shopping Galaxy, Block 10-A, Gulshan-e-Iqbal, Karachi';
    const template = sanitizeText(body.messageTemplate, 900);
    const rawRecipients = Array.isArray(body.recipients) ? body.recipients.slice(0, 100) : [];

    if (!channel) {
      res.status(400).json({ error: 'Select WhatsApp or SMS notification channel.' });
      return;
    }
    if (!template) {
      res.status(400).json({ error: 'Notification message template cannot be empty.' });
      return;
    }
    if (rawRecipients.length === 0) {
      res.status(400).json({ error: 'Select at least one artist recipient.' });
      return;
    }

    const batchId = `BKTA-MSG-${Date.now().toString(36).toUpperCase()}`;
    const whatsappConfigured = Boolean(
      process.env.WHATSAPP_CLOUD_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID
    );
    const smsConfigured = Boolean(
      process.env.TWILIO_ACCOUNT_SID &&
        process.env.TWILIO_AUTH_TOKEN &&
        process.env.TWILIO_FROM_NUMBER
    );

    const results: {
      artistId: string;
      artistCode: string;
      fullName: string;
      mobile: string;
      personalizedMessage: string;
      deliveryStatus: 'sent' | 'queued' | 'failed';
      deepLink: string;
      reason?: string;
    }[] = [];

    for (const item of rawRecipients) {
      const rec = (item || {}) as Record<string, unknown>;
      const artistId = sanitizeText(rec.artistId, 128);
      const artistCode = sanitizeText(rec.artistCode, 32);
      const fullName = sanitizeText(rec.fullName, 120) || 'Artist';
      const rawMobile = sanitizeText(rec.mobile, 24);
      const normalized = normalizePkMobile(rawMobile);
      const validMobile = isValidPkMobile(normalized);
      const intlNumber = validMobile ? `92${normalized.slice(1)}` : '';

      const personalizedMessage = template
        .replace(/\{name\}/gi, fullName)
        .replace(/\{code\}/gi, artistCode || 'BKTA')
        .replace(/\{date\}/gi, auditionDate || 'Upcoming Audition')
        .replace(/\{time\}/gi, auditionTime)
        .replace(/\{venue\}/gi, venue)
        .slice(0, 1000);

      const deepLink = !validMobile
        ? ''
        : channel === 'WhatsApp'
          ? `https://wa.me/${intlNumber}?text=${encodeURIComponent(personalizedMessage)}`
          : `sms:${normalized}?body=${encodeURIComponent(personalizedMessage)}`;

      if (!validMobile) {
        results.push({
          artistId,
          artistCode,
          fullName,
          mobile: rawMobile || 'Not provided',
          personalizedMessage,
          deliveryStatus: 'failed',
          deepLink: '',
          reason: 'Missing or invalid mobile number',
        });
        continue;
      }

      let deliveryStatus: 'sent' | 'queued' | 'failed' = 'queued';
      let reason: string | undefined;

      if (channel === 'WhatsApp' && whatsappConfigured) {
        try {
          const waResp = await fetch(
            `https://graph.facebook.com/v20.0/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`,
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${process.env.WHATSAPP_CLOUD_TOKEN}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                messaging_product: 'whatsapp',
                to: intlNumber,
                type: 'text',
                text: { body: personalizedMessage },
              }),
            }
          );
          deliveryStatus = waResp.ok ? 'sent' : 'failed';
          if (!waResp.ok) reason = `WhatsApp API HTTP ${waResp.status}`;
        } catch {
          deliveryStatus = 'failed';
          reason = 'WhatsApp gateway request error';
        }
      } else if (channel === 'SMS' && smsConfigured) {
        try {
          const sid = process.env.TWILIO_ACCOUNT_SID!;
          const authHeader = Buffer.from(`${sid}:${process.env.TWILIO_AUTH_TOKEN!}`).toString('base64');
          const form = new URLSearchParams({
            To: `+${intlNumber}`,
            From: process.env.TWILIO_FROM_NUMBER!,
            Body: personalizedMessage,
          });
          const smsResp = await fetch(
            `https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`,
            {
              method: 'POST',
              headers: {
                Authorization: `Basic ${authHeader}`,
                'Content-Type': 'application/x-www-form-urlencoded',
              },
              body: form.toString(),
            }
          );
          deliveryStatus = smsResp.ok ? 'sent' : 'failed';
          if (!smsResp.ok) reason = `SMS API HTTP ${smsResp.status}`;
        } catch {
          deliveryStatus = 'failed';
          reason = 'SMS gateway request error';
        }
      }

      results.push({
        artistId,
        artistCode,
        fullName,
        mobile: normalized,
        personalizedMessage,
        deliveryStatus,
        deepLink,
        reason,
      });
    }

    res.json({
      batchId,
      channel,
      gatewayMode:
        (channel === 'WhatsApp' && whatsappConfigured) || (channel === 'SMS' && smsConfigured)
          ? 'live_gateway'
          : 'managed_queue',
      results,
    });
  });

  app.post('/api/casting/ai-match', async (req: Request, res: Response) => {
    const caller = await verifyCaller(req);
    if (!caller) {
      res.status(401).json({ error: 'Authentication required for AI casting evaluation.' });
      return;
    }

    const staffAuthorized = await isVerifiedAgencyStaff(caller);
    if (!staffAuthorized) {
      res.status(403).json({
        error: 'Forbidden: Only verified BKTA agency staff can run AI casting match.',
      });
      return;
    }

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is not configured on the server for AI casting ranking.',
      });
      return;
    }

    const body = (req.body || {}) as {
      project?: {
        title?: unknown;
        productionHouse?: unknown;
        city?: unknown;
        requiredCount?: unknown;
        shootDate?: unknown;
        roleNotes?: unknown;
      };
      candidates?: unknown;
    };

    const project = body.project || {};
    const projectTitle = sanitizeText(project.title, 160) || 'Untitled BKTA Project';
    const productionHouse = sanitizeText(project.productionHouse, 120) || 'Partner Production';
    const targetCity = sanitizeText(project.city, 80) || 'Karachi';
    const shootDate = sanitizeText(project.shootDate, 40) || 'Upcoming';
    const requiredCount = Number(project.requiredCount) || 1;
    const roleNotes = sanitizeText(project.roleNotes, 1000) || 'Standard drama/commercial shoot';

    const rawCandidates = Array.isArray(body.candidates) ? body.candidates.slice(0, 20) : [];
    if (rawCandidates.length === 0) {
      res.status(400).json({ error: 'Provide at least one verified candidate profile to rank.' });
      return;
    }

    const normalizedCandidates = rawCandidates
      .map((item) => {
        const rec = (item || {}) as Record<string, unknown>;
        const id = sanitizeText(rec.id, 128);
        if (!id) return null;
        return {
          id,
          artistCode: sanitizeText(rec.artistCode, 32),
          fullName: sanitizeText(rec.fullName, 120) || 'Artist',
          city: sanitizeText(rec.city, 80) || 'Karachi',
          age: Number(rec.age) || 22,
          gender: sanitizeText(rec.gender, 20) || 'Male',
          dialogueType: sanitizeText(rec.dialogueType, 20) || 'Both',
          experienceTier: sanitizeText(rec.experienceTier, 20) || 'Fresh',
          categories: Array.isArray(rec.categories) ? rec.categories.slice(0, 5).map((c) => sanitizeText(c, 60)).filter(Boolean) : [],
          skills: Array.isArray(rec.skills) ? rec.skills.slice(0, 8).map((s) => sanitizeText(s, 60)).filter(Boolean) : [],
          languages: Array.isArray(rec.languages) ? rec.languages.slice(0, 6).map((l) => sanitizeText(l, 40)).filter(Boolean) : [],
          rating: Number(rec.rating) || 4,
          shootsCompleted: Number(rec.shootsCompleted) || 0,
        };
      })
      .filter((c): c is NonNullable<typeof c> => Boolean(c));

    if (normalizedCandidates.length === 0) {
      res.status(400).json({ error: 'No valid candidate records found in request.' });
      return;
    }

    const criteria = [
      'Poor fit: major mismatch in city, role style, dialogue capability, or brief requirements.',
      'Fair fit: partial match but missing key requested skills, category, or city alignment.',
      'Good fit: solid baseline alignment with minor tradeoffs in experience or location.',
      'Strong fit: aligns closely with city, category, dialogue type, skills and shoot readiness.',
      'Ideal fit: top match meeting all brief needs with strong verified rating and set reliability.',
    ];

    const inputContext = [
      'BKTA Casting Brief Evaluation Context:',
      `Project Title: ${projectTitle}`,
      `Production House: ${productionHouse}`,
      `Target Shoot City: ${targetCity}`,
      `Shoot Date: ${shootDate}`,
      `Required Cast Count: ${requiredCount}`,
      `Role & Casting Brief Notes: ${roleNotes}`,
      '',
      'Verified Candidate Roster:',
      ...normalizedCandidates.map(
        (c, idx) =>
          `${idx + 1}. [ID:${c.id}] ${c.fullName} (${c.artistCode}) | City: ${c.city} | Age: ${c.age} | Gender: ${c.gender} | Dialogue: ${c.dialogueType} | Tier: ${c.experienceTier} | Categories: ${c.categories.join(', ') || 'General'} | Skills: ${c.skills.join(', ') || 'General'} | Languages: ${c.languages.join(', ') || 'Urdu'} | Rating: ${c.rating}/5 | Completed Shoots: ${c.shootsCompleted}`
      ),
    ].join('\n');

    const questions: Record<
      string,
      { type: 'score'; criteria: string[]; instructions: string }
    > = {};

    for (const candidate of normalizedCandidates) {
      questions[candidate.id] = {
        type: 'score',
        criteria,
        instructions: `Evaluate candidate "${candidate.fullName}" (ID: ${candidate.id}) for suitability in "${projectTitle}" (${productionHouse}, target city: ${targetCity}, notes: ${roleNotes}). Consider dialogue type, skills, categories, city proximity and proven set rating.`,
      };
    }

    try {
      const decisionsAi = new GoogleGenAI({
        apiKey,
        apiVersion: 'v1beta',
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const response = await decisionsAi.decisions.create({
        model: 'gemini-decision-1',
        input: inputContext,
        questions,
      });

      const answers = response.answers || {};
      const rankings = normalizedCandidates
        .map((c) => {
          const ans = answers[c.id];
          const rawScore = ans && ans.type === 'score' ? Number(ans.score) : 0;
          const confidence = ans && 'confidence' in ans ? Number(ans.confidence) : 0;
          const matchScorePct = Math.min(100, Math.max(0, Math.round((rawScore / 4) * 100)));
          const confidencePct = Math.min(100, Math.max(0, Math.round(confidence * 100)));
          let rubricSummary = 'Evaluated against project brief';
          if (ans && ans.type === 'score' && ans.probabilities && ans.legend) {
            let bestKey = '0';
            let bestProb = -1;
            for (const [k, prob] of Object.entries(ans.probabilities)) {
              if (Number(prob) > bestProb) {
                bestProb = Number(prob);
                bestKey = k;
              }
            }
            rubricSummary = ans.legend[bestKey] || rubricSummary;
          }
          return {
            artistId: c.id,
            artistCode: c.artistCode,
            fullName: c.fullName,
            matchScorePct,
            confidencePct,
            rubricSummary,
          };
        })
        .sort((a, b) => b.matchScorePct - a.matchScorePct);

      res.json({
        model: 'gemini-decision-1',
        projectTitle,
        rankings,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'AI decision service error';
      res.status(502).json({ error: `AI casting match failed: ${message}` });
    }
  });

  // --- Social Media OAuth 2.0 & Insights Sync (Meta Instagram/Facebook + TikTok) ---
  const SOCIAL_SESSION_COOKIE_OPTS = {
    httpOnly: true,
    secure: true,
    sameSite: 'none' as const,
    path: '/',
  };
  const SOCIAL_STATE_COOKIE_OPTS = {
    httpOnly: true,
    secure: true,
    sameSite: 'none' as const,
    path: '/auth/social',
  };

  function parseSocialPlatform(raw: unknown): SocialOAuthPlatform | null {
    if (raw === 'instagram' || raw === 'facebook' || raw === 'tiktok') return raw;
    return null;
  }

  app.get('/api/social/config', async (req: Request, res: Response) => {
    const caller = await verifyCaller(req);
    if (!caller) {
      res.status(401).json({ error: 'Authentication required for social configuration.' });
      return;
    }
    const staffAuthorized = await isVerifiedAgencyStaff(caller);
    if (!staffAuthorized) {
      res.status(403).json({ error: 'Forbidden: Agency staff access required.' });
      return;
    }

    const metaConfigured = Boolean(process.env['META_APP_ID'] && process.env['META_APP_SECRET']);
    const tiktokConfigured = Boolean(
      process.env['TIKTOK_CLIENT_KEY'] && process.env['TIKTOK_CLIENT_SECRET']
    );
    const cookies = parseCookies(req.headers.cookie);
    const sessionTokens = getSocialSessionTokens(cookies[SESSION_COOKIE_NAME]);

    const connectedSessions: Record<
      SocialOAuthPlatform,
      { connected: boolean; handle?: string; displayName?: string; permissionsScope?: string }
    > = {
      instagram: sessionTokens.instagram
        ? {
            connected: true,
            handle: sessionTokens.instagram.handle,
            displayName: sessionTokens.instagram.displayName,
            permissionsScope: sessionTokens.instagram.permissionsScope,
          }
        : { connected: false },
      facebook: sessionTokens.facebook
        ? {
            connected: true,
            handle: sessionTokens.facebook.handle,
            displayName: sessionTokens.facebook.displayName,
            permissionsScope: sessionTokens.facebook.permissionsScope,
          }
        : { connected: false },
      tiktok: sessionTokens.tiktok
        ? {
            connected: true,
            handle: sessionTokens.tiktok.handle,
            displayName: sessionTokens.tiktok.displayName,
            permissionsScope: sessionTokens.tiktok.permissionsScope,
          }
        : { connected: false },
    };

    res.json({
      metaConfigured,
      tiktokConfigured,
      redirectUri: getRedirectUri('/auth/social/callback'),
      connectedSessions,
    });
  });

  app.get('/api/social/oauth/:platform/url', async (req: Request, res: Response) => {
    const caller = await verifyCaller(req);
    if (!caller) {
      res.status(401).json({ error: 'Authentication required to initiate OAuth.' });
      return;
    }
    const staffAuthorized = await isVerifiedAgencyStaff(caller);
    if (!staffAuthorized) {
      res.status(403).json({ error: 'Forbidden: Only active BKTA staff can connect social channels.' });
      return;
    }

    const platform = parseSocialPlatform(req.params.platform);
    if (!platform) {
      res.status(400).json({ error: 'Unsupported social platform.' });
      return;
    }

    const redirectUri = getRedirectUri('/auth/social/callback');
    if (platform === 'instagram' || platform === 'facebook') {
      const clientId = process.env['META_APP_ID']?.trim();
      const clientSecret = process.env['META_APP_SECRET']?.trim();
      if (!clientId || !clientSecret) {
        res.json({
          configured: false,
          platform,
          redirectUri,
          message:
            'META_APP_ID and META_APP_SECRET are not configured in Settings > Secrets yet. You can save the official Page link as Pending OAuth and enter Business Suite metrics manually until App Review secrets are added.',
        });
        return;
      }

      const { state, nonce } = createOAuthState(platform);
      res.cookie(STATE_COOKIE_NAME, nonce, {
        ...SOCIAL_STATE_COOKIE_OPTS,
        maxAge: 10 * 60 * 1000,
      });

      const scope =
        platform === 'instagram'
          ? 'instagram_basic,instagram_manage_insights,pages_show_list,pages_read_engagement'
          : 'pages_show_list,pages_read_engagement,read_insights';

      const params = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        state,
        response_type: 'code',
        scope,
      });
      res.json({
        configured: true,
        platform,
        redirectUri,
        url: `https://www.facebook.com/v20.0/dialog/oauth?${params.toString()}`,
      });
      return;
    }

    const clientKey = process.env['TIKTOK_CLIENT_KEY']?.trim();
    const clientSecret = process.env['TIKTOK_CLIENT_SECRET']?.trim();
    if (!clientKey || !clientSecret) {
      res.json({
        configured: false,
        platform,
        redirectUri,
        message:
          'TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET are not configured in Settings > Secrets yet. You can save the official TikTok Business handle as Pending OAuth and record TikTok Studio analytics manually.',
      });
      return;
    }

    const { state, nonce } = createOAuthState('tiktok');
    res.cookie(STATE_COOKIE_NAME, nonce, {
      ...SOCIAL_STATE_COOKIE_OPTS,
      maxAge: 10 * 60 * 1000,
    });

    const params = new URLSearchParams({
      client_key: clientKey,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'user.info.basic,video.list',
      state,
    });
    res.json({
      configured: true,
      platform: 'tiktok',
      redirectUri,
      url: `https://www.tiktok.com/v2/auth/authorize/?${params.toString()}`,
    });
  });

  app.get(['/auth/social/callback', '/auth/social/callback/'], async (req: Request, res: Response) => {
    const errorParam = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
    const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
    const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
    const cookies = parseCookies(req.headers.cookie);
    const stateNonce = cookies[STATE_COOKIE_NAME];

    res.clearCookie(STATE_COOKIE_NAME, SOCIAL_STATE_COOKIE_OPTS);

    const stateCheck = consumeOAuthState(state, stateNonce);
    if (errorParam || !code || !stateCheck.valid || !stateCheck.platform) {
      res
        .status(400)
        .type('html')
        .send(
          renderOAuthCallbackHtml(false, {
            error: errorParam || 'Invalid or expired OAuth state nonce.',
          })
        );
      return;
    }

    const platform = stateCheck.platform;
    const redirectUri = getRedirectUri('/auth/social/callback');

    try {
      if (platform === 'instagram' || platform === 'facebook') {
        const clientId = process.env['META_APP_ID']?.trim() || '';
        const clientSecret = process.env['META_APP_SECRET']?.trim() || '';
        const tokenUrl = new URL('https://graph.facebook.com/v20.0/oauth/access_token');
        tokenUrl.searchParams.set('client_id', clientId);
        tokenUrl.searchParams.set('client_secret', clientSecret);
        tokenUrl.searchParams.set('redirect_uri', redirectUri);
        tokenUrl.searchParams.set('code', code);

        const tokenResp = await fetch(tokenUrl.toString());
        const tokenData = (await tokenResp.json()) as {
          access_token?: string;
          expires_in?: number;
          error?: { message?: string };
        };
        if (!tokenResp.ok || !tokenData.access_token) {
          throw new Error(tokenData.error?.message || 'Meta OAuth token exchange failed');
        }

        const profileResp = await fetch(
          `https://graph.facebook.com/v20.0/me/accounts?fields=id,name,instagram_business_account{id,username,followers_count}&access_token=${encodeURIComponent(tokenData.access_token)}`
        );
        const profileJson = (await profileResp.json()) as {
          data?: Array<{
            id?: string;
            name?: string;
            instagram_business_account?: { id?: string; username?: string };
          }>;
        };
        const firstPage = profileJson.data?.[0];
        const handle =
          platform === 'instagram'
            ? `@${firstPage?.instagram_business_account?.username || 'bkta_instagram'}`
            : firstPage?.name || 'BKTA Facebook Page';
        const displayName = firstPage?.name || `BKTA ${platform}`;
        const expiresInSec = Number(tokenData.expires_in) || 5184000;
        const expiresAtMs = Date.now() + expiresInSec * 1000;
        const expiresAtLabel = new Date(expiresAtMs).toISOString().slice(0, 10);

        const existingSid = cookies[SESSION_COOKIE_NAME];
        const sessionId = existingSid || crypto.randomBytes(32).toString('hex');
        saveSocialSessionToken(sessionId, {
          platform,
          accessToken: tokenData.access_token,
          handle,
          displayName,
          permissionsScope:
            platform === 'instagram'
              ? 'instagram_basic, instagram_manage_insights'
              : 'pages_read_engagement, read_insights',
          expiresAtMs,
          connectedAtIso: new Date().toISOString(),
        });
        res.cookie(SESSION_COOKIE_NAME, sessionId, {
          ...SOCIAL_SESSION_COOKIE_OPTS,
          maxAge: 7 * 24 * 60 * 60 * 1000,
        });
        res.type('html').send(
          renderOAuthCallbackHtml(true, {
            platform,
            handle,
            displayName,
            permissionsScope:
              platform === 'instagram'
                ? 'instagram_basic, instagram_manage_insights'
                : 'pages_read_engagement, read_insights',
            expiresAtLabel,
          })
        );
        return;
      }

      // TikTok OAuth v2 exchange
      const clientKey = process.env['TIKTOK_CLIENT_KEY']?.trim() || '';
      const clientSecret = process.env['TIKTOK_CLIENT_SECRET']?.trim() || '';
      const tokenResp = await fetch('https://open.tiktokapis.com/v2/oauth/token/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_key: clientKey,
          client_secret: clientSecret,
          code,
          grant_type: 'authorization_code',
          redirect_uri: redirectUri,
        }),
      });
      const tokenData = (await tokenResp.json()) as {
        access_token?: string;
        expires_in?: number;
        error_description?: string;
      };
      if (!tokenResp.ok || !tokenData.access_token) {
        throw new Error(tokenData.error_description || 'TikTok token exchange failed');
      }

      let displayName = 'BKTA TikTok Business';
      let handle = '@bkta_tiktok';
      try {
        const userResp = await fetch(
          'https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name,username',
          { headers: { Authorization: `Bearer ${tokenData.access_token}` } }
        );
        const userJson = (await userResp.json()) as {
          data?: { user?: { display_name?: string; username?: string } };
        };
        if (userJson.data?.user?.display_name) displayName = userJson.data.user.display_name;
        if (userJson.data?.user?.username) handle = `@${userJson.data.user.username}`;
      } catch {
        // Basic metadata fallback if profile fields limited
      }

      const expiresInSec = Number(tokenData.expires_in) || 86400;
      const expiresAtMs = Date.now() + expiresInSec * 1000;
      const expiresAtLabel = new Date(expiresAtMs).toISOString().slice(0, 10);
      const existingSid = cookies[SESSION_COOKIE_NAME];
      const sessionId = existingSid || crypto.randomBytes(32).toString('hex');
      saveSocialSessionToken(sessionId, {
        platform: 'tiktok',
        accessToken: tokenData.access_token,
        handle,
        displayName,
        permissionsScope: 'user.info.basic, video.list',
        expiresAtMs,
        connectedAtIso: new Date().toISOString(),
      });
      res.cookie(SESSION_COOKIE_NAME, sessionId, {
        ...SOCIAL_SESSION_COOKIE_OPTS,
        maxAge: 7 * 24 * 60 * 60 * 1000,
      });
      res.type('html').send(
        renderOAuthCallbackHtml(true, {
          platform: 'tiktok',
          handle,
          displayName,
          permissionsScope: 'user.info.basic, video.list',
          expiresAtLabel,
        })
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'OAuth token exchange failed';
      // Avoid 502/503/504 in OAuth callback (intercepted by AI Studio reverse proxy)
      res.status(500).type('html').send(renderOAuthCallbackHtml(false, { error: msg }));
    }
  });

  app.post('/api/social/sync', async (req: Request, res: Response) => {
    if (req.headers.origin && !isAllowedRequestOrigin(req.headers.origin)) {
      res.status(403).json({ error: 'Forbidden origin' });
      return;
    }
    const caller = await verifyCaller(req);
    if (!caller) {
      res.status(401).json({ error: 'Authentication required to trigger social sync.' });
      return;
    }
    const staffAuthorized = await isVerifiedAgencyStaff(caller);
    if (!staffAuthorized) {
      res.status(403).json({ error: 'Forbidden: Active BKTA staff access required.' });
      return;
    }

    const body = (req.body || {}) as { platform?: unknown };
    const platform = parseSocialPlatform(body.platform);
    if (!platform) {
      res.status(400).json({ error: 'Select instagram, facebook, or tiktok to sync.' });
      return;
    }

    const cookies = parseCookies(req.headers.cookie);
    const sessionTokens = getSocialSessionTokens(cookies[SESSION_COOKIE_NAME]);
    const tokenRecord = sessionTokens[platform];

    if (!tokenRecord || tokenRecord.expiresAtMs <= Date.now()) {
      res.json({
        synced: false,
        status: 'pending_oauth',
        platform,
        message: `No active OAuth access token for ${platform}. Complete official OAuth sign-in or record verified Business Suite analytics manually.`,
      });
      return;
    }

    try {
      if (platform === 'facebook' || platform === 'instagram') {
        const resp = await fetch(
          `https://graph.facebook.com/v20.0/me/accounts?fields=id,name,fan_count,followers_count,instagram_business_account{id,username,followers_count,media_count}&access_token=${encodeURIComponent(tokenRecord.accessToken)}`
        );
        const json = (await resp.json()) as {
          data?: Array<{
            name?: string;
            followers_count?: number;
            fan_count?: number;
            instagram_business_account?: { username?: string; followers_count?: number };
          }>;
          error?: { message?: string };
        };
        if (!resp.ok) {
          throw new Error(json.error?.message || `Meta Graph API returned HTTP ${resp.status}`);
        }
        const page = json.data?.[0];
        const followers =
          platform === 'instagram'
            ? page?.instagram_business_account?.followers_count
            : page?.followers_count ?? page?.fan_count;
        res.json({
          synced: true,
          status: 'success',
          platform,
          followersCount: typeof followers === 'number' ? followers : undefined,
          handle:
            platform === 'instagram' && page?.instagram_business_account?.username
              ? `@${page.instagram_business_account.username}`
              : tokenRecord.handle,
          message: `Synced ${platform} account metadata cleanly.`,
        });
        return;
      }

      const resp = await fetch(
        'https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name,follower_count,likes_count,video_count',
        { headers: { Authorization: `Bearer ${tokenRecord.accessToken}` } }
      );
      const json = (await resp.json()) as {
        data?: { user?: { display_name?: string; follower_count?: number } };
        error?: { message?: string };
      };
      if (!resp.ok) {
        throw new Error(json.error?.message || `TikTok API returned HTTP ${resp.status}`);
      }
      res.json({
        synced: true,
        status: 'success',
        platform: 'tiktok',
        followersCount: json.data?.user?.follower_count,
        message: 'Synced TikTok Business profile metrics cleanly.',
      });
    } catch (err) {
      res.status(500).json({
        synced: false,
        status: 'error',
        platform,
        error: err instanceof Error ? err.message : 'Social API sync failed.',
      });
    }
  });

  app.post('/api/social/disconnect', async (req: Request, res: Response) => {
    if (req.headers.origin && !isAllowedRequestOrigin(req.headers.origin)) {
      res.status(403).json({ error: 'Forbidden origin' });
      return;
    }
    const caller = await verifyCaller(req);
    if (!caller) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const staffAuthorized = await isVerifiedAgencyStaff(caller);
    if (!staffAuthorized) {
      res.status(403).json({ error: 'Forbidden: Agency staff required.' });
      return;
    }
    const body = (req.body || {}) as { platform?: unknown };
    const platform = parseSocialPlatform(body.platform);
    const cookies = parseCookies(req.headers.cookie);
    removeSocialPlatformFromSession(cookies[SESSION_COOKIE_NAME], platform || undefined);
    res.json({ ok: true });
  });

  // --- AI Growth Advisor & Content Copy Generator (Gemini 4 Hydrogen) ---
  app.post('/api/growth/ai-advisor', async (req: Request, res: Response) => {
    const caller = await verifyCaller(req);
    if (!caller) {
      res.status(401).json({ error: 'Authentication required for AI Growth Advisor.' });
      return;
    }
    const staffAuthorized = await isVerifiedAgencyStaff(caller);
    if (!staffAuthorized) {
      res.status(403).json({ error: 'Forbidden: Only BKTA staff can run AI Growth Advisor.' });
      return;
    }

    const apiKey = process.env['GEMINI_API_KEY']?.trim();
    if (!apiKey) {
      res.status(503).json({
        error:
          'GEMINI_API_KEY is not configured in Settings > Secrets. Add your key to generate live AI Growth recommendations.',
      });
      return;
    }

    const body = (req.body || {}) as {
      horizon?: unknown;
      dateRange?: unknown;
      metricsSummary?: unknown;
    };
    const horizon =
      body.horizon === 'daily' || body.horizon === 'weekly' || body.horizon === 'monthly'
        ? body.horizon
        : 'weekly';
    const dateRange = sanitizeText(body.dateRange, 80) || 'Last 30 Days';
    const metricsJson = JSON.stringify(body.metricsSummary || {}).slice(0, 6000);

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: [
          `Generate ${horizon} executive growth & marketing recommendations for Bushra Khan Talent Agency (BKTA) in Karachi, Pakistan for period: ${dateRange}.`,
          `Strictly base advice ONLY on these observed metrics (if metrics show 0 or N/A, propose realistic starter actions to capture tracking & leads in Karachi neighborhoods like Gulshan-e-Iqbal, Clifton, DHA, North Nazimabad, PECHS, Malir without inventing fake history):`,
          metricsJson,
        ].join('\n\n'),
        config: {
          systemInstruction:
            'You are BKTA Growth Strategist in Karachi. Provide concise, actionable, realistic recommendations (3-4 items max) referencing exact channels (Instagram, Facebook, TikTok, WhatsApp) and Karachi zones. Never claim auto-execution of ad budgets and never exaggerate results.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              executiveSummary: { type: Type.STRING },
              recommendations: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    summary: { type: Type.STRING },
                    evidenceMetrics: { type: Type.STRING },
                    confidence: { type: Type.STRING, enum: ['high', 'medium', 'low'] },
                    expectedOutcome: { type: Type.STRING },
                  },
                },
              },
            },
          },
        },
      });

      const parsed = JSON.parse((response.text || '{}').trim()) as {
        executiveSummary?: string;
        recommendations?: Array<{
          title?: string;
          summary?: string;
          evidenceMetrics?: string;
          confidence?: string;
          expectedOutcome?: string;
        }>;
      };

      res.json({
        model: 'gemini-4-hydrogen',
        horizon,
        dateRange,
        executiveSummary: parsed.executiveSummary || '',
        recommendations: Array.isArray(parsed.recommendations) ? parsed.recommendations.slice(0, 5) : [],
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'AI Growth Advisor service request failed.',
      });
    }
  });

  app.post('/api/growth/ai-content', async (req: Request, res: Response) => {
    const caller = await verifyCaller(req);
    if (!caller) {
      res.status(401).json({ error: 'Authentication required for AI Content Studio.' });
      return;
    }
    const staffAuthorized = await isVerifiedAgencyStaff(caller);
    if (!staffAuthorized) {
      res.status(403).json({ error: 'Forbidden: Only BKTA staff can generate social copy.' });
      return;
    }

    const apiKey = process.env['GEMINI_API_KEY']?.trim();
    if (!apiKey) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is not configured in Settings > Secrets.',
      });
      return;
    }

    const body = (req.body || {}) as {
      platform?: unknown;
      topic?: unknown;
      targetZone?: unknown;
      tone?: unknown;
    };
    const platform = sanitizeText(body.platform, 40) || 'Instagram Reels';
    const topic = sanitizeText(body.topic, 240) || 'Karachi TV Drama & Commercial Audition Call';
    const targetZone = sanitizeText(body.targetZone, 80) || 'Karachi (All Zones)';
    const tone = sanitizeText(body.tone, 60) || 'Professional & Welcoming';

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Write social casting post assets for BKTA (Bushra Khan Talent Agency, Office SI-07 Mateen Shopping Galaxy Gulshan-e-Iqbal Karachi). Platform: ${platform}. Topic: ${topic}. Target Area: ${targetZone}. Tone: ${tone}. Include explicit non-guarantee casting clarity if registration fee is mentioned.`,
        config: {
          systemInstruction:
            'You are BKTA Social Media Copywriter. Return crisp English + Roman Urdu friendly copy suitable for Pakistani TV/drama/commercial talent. Keep hashtags high-signal for Karachi casting.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              hook: { type: Type.STRING },
              caption: { type: Type.STRING },
              hashtags: { type: Type.STRING },
              adCopyVariantA: { type: Type.STRING },
              adCopyVariantB: { type: Type.STRING },
              suggestedAudience: { type: Type.STRING },
            },
          },
        },
      });

      const parsed = JSON.parse((response.text || '{}').trim()) as Record<string, string>;
      res.json({
        model: 'gemini-4-hydrogen',
        ...parsed,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'AI Content generation failed.',
      });
    }
  });

  if (IS_PROD) {
    if (!fs.existsSync(distIndexPath)) {
      console.log('dist/index.html missing in production mode; running Vite build...');
      const { build } = await import('vite');
      await build();
    }
    mountProductionStatic(app);
  } else {
    try {
      const disableHmr = process.env.DISABLE_HMR === 'true' || isAiStudioDev;
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: {
          middlewareMode: true,
          hmr: disableHmr ? false : true,
          ws: { server: httpServer },
          watch: disableHmr ? null : {},
        },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } catch (viteErr) {
      if (hasDistBuild) {
        console.warn('Vite middleware unavailable, falling back to dist static server:', viteErr);
        mountProductionStatic(app);
      } else {
        throw viteErr;
      }
    }
  }

  return { app, httpServer };
}

async function startServer(): Promise<void> {
  const { httpServer } = await createBktaServer();
  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`BKTA portal server listening on http://0.0.0.0:${PORT} (${IS_PROD ? 'prod' : 'dev'})`);
  });
}

if (process.env.BKTA_NO_AUTOSTART !== 'true' && process.env.NODE_ENV !== 'test') {
  startServer().catch((err) => {
    console.error('Failed to start BKTA server:', err);
    process.exit(1);
  });
}
