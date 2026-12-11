import crypto from 'node:crypto';

export type SocialOAuthPlatform = 'instagram' | 'facebook' | 'tiktok';

const STATE_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING_STATES = 1000;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_SESSIONS = 5000;

interface PendingStateEntry {
  nonceHash: string;
  platform: SocialOAuthPlatform;
  expiresAt: number;
}

export interface StoredSocialTokenRecord {
  platform: SocialOAuthPlatform;
  accessToken: string;
  handle: string;
  displayName: string;
  permissionsScope: string;
  expiresAtMs: number;
  connectedAtIso: string;
}

interface SocialSessionEntry {
  tokens: Partial<Record<SocialOAuthPlatform, StoredSocialTokenRecord>>;
  expiresAt: number;
}

const globalStore = globalThis as typeof globalThis & {
  __bktaOauthPendingStates?: Map<string, PendingStateEntry>;
  __bktaSocialSessions?: Map<string, SocialSessionEntry>;
};

const pendingStates = (globalStore.__bktaOauthPendingStates ??= new Map());
const sessions = (globalStore.__bktaSocialSessions ??= new Map());

export const STATE_COOKIE_NAME = 'oauth_state_nonce';
export const SESSION_COOKIE_NAME = 'oauth_session';

export function getAppUrl(): string {
  const raw = process.env['APP_URL'] || 'http://localhost:3000';
  return raw.replace(/\/+$/, '');
}

export function getExpectedOrigin(): string {
  return new URL(getAppUrl()).origin;
}

export function isAllowedRequestOrigin(originHeader: string | undefined): boolean {
  if (!originHeader) return false;
  try {
    return originHeader === getExpectedOrigin();
  } catch {
    return false;
  }
}

export function getRedirectUri(callbackPath = '/auth/social/callback'): string {
  return `${getAppUrl()}${callbackPath}`;
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function createOAuthState(platform: SocialOAuthPlatform): {
  state: string;
  nonce: string;
} {
  const now = Date.now();
  for (const [key, entry] of pendingStates.entries()) {
    if (entry.expiresAt <= now) pendingStates.delete(key);
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldestKey = pendingStates.keys().next().value;
    if (!oldestKey) break;
    pendingStates.delete(oldestKey);
  }
  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  pendingStates.set(state, {
    nonceHash: sha256Hex(nonce),
    platform,
    expiresAt: now + STATE_TTL_MS,
  });
  return { state, nonce };
}

export function consumeOAuthState(
  incomingState: string | undefined,
  cookieNonce: string | undefined
): { valid: boolean; platform?: SocialOAuthPlatform } {
  if (!incomingState || !cookieNonce) return { valid: false };
  const entry = pendingStates.get(incomingState);
  if (!entry) return { valid: false };
  pendingStates.delete(incomingState);
  if (entry.expiresAt <= Date.now()) return { valid: false };

  const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  if (
    expectedBuf.length !== actualBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, actualBuf)
  ) {
    return { valid: false };
  }
  return { valid: true, platform: entry.platform };
}

export function saveSocialSessionToken(
  sessionId: string,
  record: StoredSocialTokenRecord
): void {
  const now = Date.now();
  for (const [key, entry] of sessions.entries()) {
    if (entry.expiresAt <= now) sessions.delete(key);
  }
  while (sessions.size >= MAX_SESSIONS) {
    const oldestKey = sessions.keys().next().value;
    if (!oldestKey) break;
    sessions.delete(oldestKey);
  }
  const existing = sessions.get(sessionId);
  sessions.set(sessionId, {
    tokens: {
      ...(existing?.tokens || {}),
      [record.platform]: record,
    },
    expiresAt: now + SESSION_TTL_MS,
  });
}

export function getSocialSessionTokens(
  sessionId: string | undefined
): Partial<Record<SocialOAuthPlatform, StoredSocialTokenRecord>> {
  if (!sessionId) return {};
  const entry = sessions.get(sessionId);
  if (!entry) return {};
  if (entry.expiresAt <= Date.now()) {
    sessions.delete(sessionId);
    return {};
  }
  return entry.tokens;
}

export function removeSocialPlatformFromSession(
  sessionId: string | undefined,
  platform?: SocialOAuthPlatform
): void {
  if (!sessionId) return;
  if (!platform) {
    sessions.delete(sessionId);
    return;
  }
  const entry = sessions.get(sessionId);
  if (!entry) return;
  delete entry.tokens[platform];
}

export function renderOAuthCallbackHtml(
  success: boolean,
  details?: {
    platform?: SocialOAuthPlatform;
    handle?: string;
    displayName?: string;
    permissionsScope?: string;
    expiresAtLabel?: string;
    error?: string;
  }
): string {
  const payload = success
    ? {
        type: 'OAUTH_AUTH_SUCCESS',
        platform: details?.platform || 'instagram',
        handle: details?.handle || '',
        displayName: details?.displayName || '',
        permissionsScope: details?.permissionsScope || '',
        expiresAtLabel: details?.expiresAtLabel || '',
      }
    : {
        type: 'OAUTH_AUTH_ERROR',
        error: details?.error || 'Social OAuth authentication failed',
      };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const statusText = success
    ? 'Social channel connected securely. This window will close automatically.'
    : 'Connection could not be completed. You can close this window and try again.';

  return `<!doctype html>
<html>
  <head><meta charset="utf-8" /><title>BKTA Social OAuth</title></head>
  <body style="background:#070709;color:#F7F3E8;font-family:system-ui,sans-serif;padding:24px;">
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(msg, window.location.origin);
          window.close();
        } else {
          window.location.href = '/#portal/admin';
        }
      })();
    </script>
    <p>${statusText}</p>
  </body>
</html>`;
}
