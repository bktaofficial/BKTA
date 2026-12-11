import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  BadgeCheck,
  CheckCircle2,
  Gift,
  LogIn,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  signInWithEmail,
  signInWithGoogle,
  signUpWithEmail,
} from '../../firebase';
import { useCompanySettings } from '../../context/CompanySettingsContext';
import { BILINGUAL_COPY, type AppLang } from '../../data/bilingualCopy';
import {
  ARTIST_CATEGORIES,
  BKTA_AGENCY_INFO,
  KARACHI_AREA_OPTIONS,
  MAX_LENGTHS,
  PAKISTAN_CITIES,
  VALIDATION_PATTERNS,
  formatCnicInput,
  formatPkr,
  generateArtistCode,
  getActiveCategories,
  getActiveRegistrationPricing,
  hashCnicSha256,
  maskCnic,
  normalizePkMobile,
  safeTruncate,
  type GenderType,
  type PublicVerificationRecord,
} from '../../types/bkta';
import {
  captureAttributionFromWindow,
  trackTrafficEvent,
} from '../../utils/growthTracking';
import {
  PaymentCheckoutModal,
  type VerifiedPaymentResult,
} from '../payments/PaymentCheckoutModal';

interface ArtistRegistrationProps {
  lang: AppLang;
  isSuperAdmin?: boolean;
  onRegistered: () => void;
}

interface VerifiedCarouselItem {
  artistCode: string;
  fullName: string;
  category: string;
  city: string;
  photoUrl?: string;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'BK';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function extractRefFromUrl(): string {
  try {
    const searchParams = new URLSearchParams(window.location.search);
    const fromSearch = searchParams.get('ref');
    if (fromSearch) return fromSearch.trim().toUpperCase();
    const hash = window.location.hash || '';
    const qIdx = hash.indexOf('?');
    if (qIdx !== -1) {
      const hashParams = new URLSearchParams(hash.slice(qIdx + 1));
      const fromHash = hashParams.get('ref');
      if (fromHash) return fromHash.trim().toUpperCase();
    }
  } catch {
    // Ignore malformed query
  }
  return '';
}

function formatReadableError(err: unknown, fallback: string): string {
  if (!(err instanceof Error)) return fallback;
  const raw = err.message || '';
  if (raw.includes('auth/operation-not-allowed')) {
    return 'Email/Password sign-in is disabled in Firebase Console. Enable Email/Password in Authentication -> Sign-in method or click Continue with Google below.';
  }
  if (raw.includes('auth/wrong-password') || raw.includes('auth/invalid-credential')) {
    return 'This email already has an account with a different password. Enter your existing password, reset it from Login, or use Google Sign-In.';
  }
  if (raw.includes('auth/weak-password')) {
    return 'Password must be at least 6 characters long.';
  }
  if (raw.includes('auth/invalid-email')) {
    return 'Enter a valid email address.';
  }
  try {
    const parsed = JSON.parse(raw) as { error?: string };
    if (parsed?.error) return parsed.error;
  } catch {
    // Plain error string
  }
  return raw || fallback;
}

const DEFAULT_CATEGORY_SHARES: { label: string; pct: number }[] = [
  { label: 'Artist / Actor', pct: 38 },
  { label: 'Model', pct: 22 },
  { label: 'Character Artist', pct: 18 },
  { label: 'Voice Artist', pct: 12 },
  { label: 'Child Artist', pct: 10 },
];

export function ArtistRegistration({
  lang,
  isSuperAdmin = false,
  onRegistered,
}: ArtistRegistrationProps) {
  const t = BILINGUAL_COPY[lang];
  const { settings } = useCompanySettings();
  const pricing = useMemo(() => getActiveRegistrationPricing(), []);
  const activeCategories = useMemo(() => getActiveCategories(settings), [settings]);

  // Super Admin custom discount override
  const [useCustomDiscount, setUseCustomDiscount] = useState(false);
  const [customFeeInput, setCustomFeeInput] = useState(String(pricing.activeFeePkr));
  const [discountReason, setDiscountReason] = useState('');

  const parsedCustomFee = Math.max(0, Math.min(pricing.standardFeePkr, Number(customFeeInput) || 0));
  const selectedFeePkr =
    isSuperAdmin && useCustomDiscount ? parsedCustomFee : pricing.activeFeePkr;
  const discountAppliedPkr = Math.max(0, pricing.standardFeePkr - selectedFeePkr);

  // Verified Artists Carousel + Relative Mix Bars
  const [verifiedArtists, setVerifiedArtists] = useState<VerifiedCarouselItem[]>([]);
  const [categoryShares, setCategoryShares] = useState(DEFAULT_CATEGORY_SHARES);

  // Referral code state
  const [referralCode, setReferralCode] = useState(() => extractRefFromUrl());
  const [referrerStatus, setReferrerStatus] = useState<{
    state: 'idle' | 'checking' | 'valid' | 'invalid';
    uid?: string;
    name?: string;
    message?: string;
  }>({ state: 'idle' });

  // Streamlined registration fields
  const [fullName, setFullName] = useState('');
  const [fatherOrHusbandName, setFatherOrHusbandName] = useState('');
  const [gender, setGender] = useState<GenderType>('Male');
  const [cnic, setCnic] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>(
    activeCategories[0] || ARTIST_CATEGORIES[0]
  );
  const [city, setCity] = useState('Karachi');
  const [area, setArea] = useState('Gulshan-e-Iqbal');
  const [mobile1, setMobile1] = useState('');
  const [mobile1Whatsapp, setMobile1Whatsapp] = useState(true);
  const [email, setEmail] = useState(auth.currentUser?.email || '');
  const [portalPassword, setPortalPassword] = useState('');

  const [formError, setFormError] = useState<string | null>(null);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [pendingArtistCode, setPendingArtistCode] = useState(() => generateArtistCode());
  const [completedArtistCode, setCompletedArtistCode] = useState<string | null>(null);
  const [completedPaymentMethod, setCompletedPaymentMethod] = useState<
    'JazzCash' | 'Easypaisa' | 'Cash'
  >('Easypaisa');
  const [completedFeeStatus, setCompletedFeeStatus] = useState<'paid' | 'pending_confirmation'>(
    'pending_confirmation'
  );
  const [saving, setSaving] = useState(false);

  // Keep selected category synced with Super Admin's dynamic category list
  useEffect(() => {
    if (activeCategories.length > 0 && !activeCategories.includes(selectedCategory)) {
      setSelectedCategory(activeCategories[0]);
    }
  }, [activeCategories, selectedCategory]);

  // Keep email synced if user signs in externally
  useEffect(() => {
    if (!email && auth.currentUser?.email) {
      setEmail(auth.currentUser.email);
    }
  }, [email]);

  useEffect(() => {
    let active = true;
    async function loadVerifiedShowcaseCarousel() {
      try {
        const verifSnap = await getDocs(
          query(
            collection(db, 'public_verifications'),
            where('verificationStatus', '==', 'verified'),
            limit(30)
          )
        );

        if (!active) return;

        const merged: VerifiedCarouselItem[] = [];
        const categoryCounts = new Map<string, number>();
        let totalWeight = 0;

        verifSnap.docs.forEach((d) => {
          const v = d.data() as PublicVerificationRecord;
          if (v.verificationStatus !== 'verified') return;
          const primaryCategory = v.categories?.[0] || 'Artist / Actor';
          merged.push({
            artistCode: v.artistCode,
            fullName: v.fullName,
            category: primaryCategory,
            city: v.city || 'Karachi',
            photoUrl: v.photoUrl,
          });
          const cats = v.categories && v.categories.length > 0 ? v.categories : [primaryCategory];
          cats.forEach((cat) => {
            categoryCounts.set(cat, (categoryCounts.get(cat) || 0) + 1);
            totalWeight += 1;
          });
        });

        setVerifiedArtists(merged);

        if (totalWeight >= 4 && categoryCounts.size > 0) {
          const sorted = Array.from(categoryCounts.entries())
            .sort((a, b) => b[1] - a[1])
            .slice(0, 5)
            .map(([label, count]) => ({
              label,
              pct: Math.max(8, Math.round((count / totalWeight) * 100)),
            }));
          setCategoryShares(sorted);
        }
      } catch {
        // Fallback smoothly to curated visual percentages if offline
      }
    }
    void loadVerifiedShowcaseCarousel();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const clean = referralCode.trim().toUpperCase();
    if (!clean) {
      setReferrerStatus({ state: 'idle' });
      return;
    }
    if (!VALIDATION_PATTERNS.artistCode.test(clean)) {
      setReferrerStatus({
        state: 'invalid',
        message: 'Referral code must match BKTA-YYYY-NNNNN (e.g. BKTA-2026-10421).',
      });
      return;
    }
    let active = true;
    setReferrerStatus({ state: 'checking', message: 'Verifying referrer ID...' });
    getDoc(doc(db, 'public_verifications', clean))
      .then((snap) => {
        if (!active) return;
        if (!snap.exists()) {
          setReferrerStatus({
            state: 'invalid',
            message: 'No registered BKTA artist found with this Referral ID.',
          });
          return;
        }
        const data = snap.data() as PublicVerificationRecord;
        const currentUid = auth.currentUser?.uid;
        if (currentUid && data.uid === currentUid) {
          setReferrerStatus({
            state: 'invalid',
            message: 'Self-referral is not permitted. Use another artist’s BKTA ID.',
          });
          return;
        }
        setReferrerStatus({
          state: 'valid',
          uid: data.uid,
          name: data.fullName,
          message: `Verified Referrer: ${data.fullName} · Eligible for ${formatPkr(BKTA_AGENCY_INFO.referralCommissionPkr)} commission once Accounts confirms your fee.`,
        });
      })
      .catch(() => {
        if (active) {
          setReferrerStatus({
            state: 'invalid',
            message: 'Unable to validate referral code right now.',
          });
        }
      });
    return () => {
      active = false;
    };
  }, [referralCode]);

  async function ensureAuthenticatedForCheckout(): Promise<boolean> {
    let user = auth.currentUser;
    if (user) {
      if (!email.trim() && user.email) {
        setEmail(user.email);
      }
      if (referrerStatus.uid && referrerStatus.uid === user.uid) {
        setFormError('Self-referral is blocked. Clear your own BKTA ID before continuing.');
        return false;
      }
      return true;
    }

    const cleanEmail = email.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setFormError('Please enter a valid Email Address.');
      return false;
    }
    if (portalPassword.length < 6) {
      setFormError('Please enter a Portal Password (at least 6 characters).');
      return false;
    }

    try {
      user = await signUpWithEmail(cleanEmail, portalPassword, fullName.trim());
    } catch (signUpErr) {
      const msg = signUpErr instanceof Error ? signUpErr.message : '';
      if (msg.includes('email-already-in-use')) {
        user = await signInWithEmail(cleanEmail, portalPassword);
      } else {
        throw signUpErr;
      }
    }

    if (referrerStatus.uid && referrerStatus.uid === user.uid) {
      setFormError('Self-referral is blocked. Clear your own BKTA ID before continuing.');
      return false;
    }
    return true;
  }

  function validateCoreFields(): string | null {
    if (fullName.trim().length < 2 || fatherOrHusbandName.trim().length < 2) {
      return 'Full name and Father/Husband name are required.';
    }
    const formattedCnic = formatCnicInput(cnic);
    if (!VALIDATION_PATTERNS.cnic.test(formattedCnic)) {
      return 'CNIC must contain 13 digits (XXXXX-XXXXXXX-X).';
    }
    const normalizedMobile = normalizePkMobile(mobile1);
    if (!VALIDATION_PATTERNS.pkMobile.test(normalizedMobile)) {
      return 'Contact / Mobile number must follow format 03XXXXXXXXX.';
    }
    if (!auth.currentUser) {
      const cleanEmail = email.trim();
      if (!cleanEmail || !cleanEmail.includes('@') || !cleanEmail.includes('.')) {
        return 'Please enter a valid Email Address.';
      }
      if (portalPassword.length < 6) {
        return 'Password must be at least 6 characters.';
      }
    }
    const cleanRef = referralCode.trim().toUpperCase();
    if (cleanRef && referrerStatus.state === 'invalid') {
      return referrerStatus.message || 'Please enter a valid BKTA Referral Code or clear it.';
    }
    return null;
  }

  async function checkDuplicateCnic(
    formattedCnic: string,
    currentUid?: string
  ): Promise<{ duplicate: boolean; hash: string }> {
    const hash = await hashCnicSha256(formattedCnic);
    try {
      const idxSnap = await getDoc(doc(db, 'cnic_index', hash));
      if (idxSnap.exists()) {
        const existingUid = (idxSnap.data() as { uid?: string }).uid;
        if (!currentUid || existingUid !== currentUid) {
          return { duplicate: true, hash };
        }
      }
    } catch {
      // Do not falsely block if offline read fails; rules & write checks still guard uniqueness
    }
    return { duplicate: false, hash };
  }

  async function handleProceedToCheckout(e: FormEvent) {
    e.preventDefault();
    setFormError(null);

    const validationError = validateCoreFields();
    if (validationError) {
      setFormError(validationError);
      return;
    }

    const formattedCnic = formatCnicInput(cnic);
    const normalizedMobile = normalizePkMobile(mobile1);
    setCnic(formattedCnic);
    setMobile1(normalizedMobile);

    try {
      const preCheck = await checkDuplicateCnic(formattedCnic, auth.currentUser?.uid);
      if (preCheck.duplicate) {
        setFormError(
          'This CNIC is already registered with BKTA. Duplicate entry is not allowed. Sign in to your existing account or contact Super Admin.'
        );
        return;
      }

      const authed = await ensureAuthenticatedForCheckout();
      if (!authed) return;

      const postCheck = await checkDuplicateCnic(formattedCnic, auth.currentUser?.uid);
      if (postCheck.duplicate) {
        setFormError(
          'This CNIC belongs to another BKTA registered artist. Duplicate CNIC registration is blocked.'
        );
        return;
      }

      setPendingArtistCode(generateArtistCode());
      void trackTrafficEvent('registration_started', {
        city,
        area: city === 'Karachi' ? area : area.trim(),
      });
      setCheckoutOpen(true);
    } catch (err) {
      setFormError(formatReadableError(err, 'Account authentication required before payment.'));
    }
  }

  async function handleQuickGoogleAuthThenCheckout() {
    setFormError(null);
    if (fullName.trim().length < 2 || fatherOrHusbandName.trim().length < 2) {
      setFormError('Enter your Full Name and Father/Husband Name before continuing.');
      return;
    }
    const formattedCnic = formatCnicInput(cnic);
    if (!VALIDATION_PATTERNS.cnic.test(formattedCnic)) {
      setFormError('CNIC must contain 13 digits (XXXXX-XXXXXXX-X).');
      return;
    }
    const normalizedMobile = normalizePkMobile(mobile1);
    if (!VALIDATION_PATTERNS.pkMobile.test(normalizedMobile)) {
      setFormError('Contact / Mobile number must follow format 03XXXXXXXXX.');
      return;
    }
    try {
      const preCheck = await checkDuplicateCnic(formattedCnic, auth.currentUser?.uid);
      if (preCheck.duplicate) {
        setFormError(
          'This CNIC is already registered with BKTA. Duplicate entry is not allowed. Sign in to your existing account or contact Super Admin.'
        );
        return;
      }

      const user = await signInWithGoogle();
      if (!email.trim() && user.email) {
        setEmail(user.email);
      }
      if (referrerStatus.uid && referrerStatus.uid === user.uid) {
        setFormError('Self-referral is blocked. Clear your own BKTA ID before continuing.');
        return;
      }

      const postCheck = await checkDuplicateCnic(formattedCnic, user.uid);
      if (postCheck.duplicate) {
        setFormError(
          'This CNIC belongs to another BKTA registered artist. Duplicate CNIC registration is blocked.'
        );
        return;
      }

      setCnic(formattedCnic);
      setMobile1(normalizedMobile);
      setPendingArtistCode(generateArtistCode());
      void trackTrafficEvent('registration_started', {
        city,
        area: city === 'Karachi' ? area : area.trim(),
      });
      setCheckoutOpen(true);
    } catch (err) {
      setFormError(formatReadableError(err, 'Google Sign-In was cancelled or blocked.'));
    }
  }

  async function persistVerifiedRegistration(payment: VerifiedPaymentResult) {
    const user = auth.currentUser;
    if (!user) throw new Error('Authentication session expired. Please sign in again.');

    setSaving(true);
    const artistId = user.uid;
    const artistEmail = (email.trim() || user.email || 'artist@bkta.local').slice(0, 180);
    const txDate = new Date().toISOString().slice(0, 10);
    let effectiveArtistCode = pendingArtistCode;
    const formattedCnic = formatCnicInput(cnic);
    const normalizedMobile = normalizePkMobile(mobile1) || payment.mobile;

    const nextFeeStatus: 'paid' | 'pending_confirmation' = 'pending_confirmation';
    const nextTxStatus: 'completed' | 'pending' = 'pending';

    const cleanRefCode =
      referrerStatus.state === 'valid' &&
      referrerStatus.uid &&
      referrerStatus.uid !== user.uid
        ? referralCode.trim().toUpperCase()
        : '';
    const validReferrerUid = cleanRefCode ? referrerStatus.uid || '' : '';

    try {
      try {
        const userRef = doc(db, 'users', user.uid);
        const userSnap = await getDoc(userRef);
        if (!userSnap.exists()) {
          await setDoc(userRef, {
            uid: user.uid,
            displayName: safeTruncate(fullName, MAX_LENGTHS.fullName),
            email: artistEmail,
            portalRole: 'artist',
            artistId,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          const existingUser = userSnap.data() as Record<string, unknown>;
          if (existingUser.artistId !== artistId) {
            await updateDoc(userRef, {
              displayName: safeTruncate(fullName, MAX_LENGTHS.fullName),
              artistId,
              updatedAt: serverTimestamp(),
            });
          }
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `users/${user.uid}`);
      }

      const artistRef = doc(db, 'artists', artistId);
      const selectedCats = [selectedCategory || activeCategories[0] || ARTIST_CATEGORIES[0]];
      const attribution = captureAttributionFromWindow();
      const safeArea = safeTruncate(city === 'Karachi' ? area || 'Gulshan-e-Iqbal' : area, 80);
      const safeUtmSource = safeTruncate(attribution.source || 'direct', 80);
      const safeUtmCampaign = safeTruncate(attribution.campaign || '', 120);
      try {
        const existingArtistSnap = await getDoc(artistRef);
        if (!existingArtistSnap.exists()) {
          await setDoc(artistRef, {
            uid: user.uid,
            artistCode: effectiveArtistCode,
            fullName: safeTruncate(fullName, MAX_LENGTHS.fullName),
            city: safeTruncate(city, MAX_LENGTHS.city),
            ...(safeArea ? { area: safeArea } : {}),
            ...(safeUtmSource ? { utmSource: safeUtmSource } : {}),
            ...(safeUtmCampaign ? { utmCampaign: safeUtmCampaign } : {}),
            age: 20,
            gender,
            categories: selectedCats,
            dialogueType: 'Both',
            experienceTier: 'Fresh',
            growthTier: 'Rising',
            experienceYears: 0,
            skills: ['Drama Acting'],
            performanceTags: [],
            languages: ['Urdu'],
            rating: 0,
            ratingCount: 0,
            shootsCompleted: 0,
            offersReceived: 0,
            offersAccepted: 0,
            verificationStatus: 'pending_office_verification',
            registrationFeeStatus: nextFeeStatus,
            registrationFeeAmount: payment.amountPkr,
            paymentMethod: payment.channel,
            ...(discountAppliedPkr > 0
              ? {
                  discountAppliedPkr,
                  discountApprovedBy:
                    isSuperAdmin && useCustomDiscount
                      ? `${BKTA_AGENCY_INFO.superAdminName} (Super Admin)`
                      : 'BKTA New Year Offer (Until Jan 15, 2027)',
                  discountReason:
                    isSuperAdmin && useCustomDiscount
                      ? safeTruncate(discountReason || 'Super Admin Discretionary Discount', 200)
                      : 'New Year Special 50% Registration Offer',
                }
              : {}),
            ...(cleanRefCode
              ? {
                  referredByCode: cleanRefCode,
                  referredByUid: validReferrerUid,
                  referralRewardPaid: false,
                }
              : {}),
            referralEarningsPkr: 0,
            referredCount: 0,
            isMinor: false,
            available: true,
            totalEarned: 0,
            totalPaid: 0,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          const existingArtist = existingArtistSnap.data() as Record<string, unknown>;
          if (typeof existingArtist.artistCode === 'string' && existingArtist.artistCode) {
            effectiveArtistCode = existingArtist.artistCode;
          }
          const nextVerificationStatus =
            existingArtist.verificationStatus === 'pending_payment'
              ? 'pending_office_verification'
              : (existingArtist.verificationStatus as string) || 'pending_office_verification';
          const alreadyPaid = existingArtist.registrationFeeStatus === 'paid';
          const resolvedFeeStatus = alreadyPaid ? 'paid' : nextFeeStatus;

          await updateDoc(artistRef, {
            fullName: safeTruncate(fullName, MAX_LENGTHS.fullName),
            gender,
            city: safeTruncate(city, MAX_LENGTHS.city),
            ...(safeArea ? { area: safeArea } : {}),
            ...(safeUtmSource ? { utmSource: safeUtmSource } : {}),
            ...(safeUtmCampaign ? { utmCampaign: safeUtmCampaign } : {}),
            categories: selectedCats,
            available: true,
            registrationFeeStatus: resolvedFeeStatus,
            ...(!alreadyPaid
              ? {
                  registrationFeeAmount: payment.amountPkr,
                  paymentMethod: payment.channel,
                }
              : {}),
            verificationStatus: nextVerificationStatus,
            updatedAt: serverTimestamp(),
          });
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `artists/${artistId}`);
      }

      const safeCnic = safeTruncate(formattedCnic, 20);
      const cnicHash = await hashCnicSha256(safeCnic);
      const piiRef = doc(db, 'artists', artistId, 'private', 'pii');
      try {
        const existingPiiSnap = await getDoc(piiRef);
        if (!existingPiiSnap.exists()) {
          await setDoc(piiRef, {
            uid: user.uid,
            fatherOrHusbandName: safeTruncate(fatherOrHusbandName, MAX_LENGTHS.fullName),
            cnic: safeCnic,
            maskedCnic: maskCnic(safeCnic),
            email: artistEmail,
            mobile1: safeTruncate(normalizedMobile, 24),
            mobile1Whatsapp,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          await updateDoc(piiRef, {
            fatherOrHusbandName: safeTruncate(fatherOrHusbandName, MAX_LENGTHS.fullName),
            mobile1: safeTruncate(normalizedMobile, 24),
            mobile1Whatsapp,
            updatedAt: serverTimestamp(),
          });
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `artists/${artistId}/private/pii`);
      }

      try {
        const idxRef = doc(db, 'cnic_index', cnicHash);
        const idxSnap = await getDoc(idxRef);
        if (!idxSnap.exists()) {
          await setDoc(idxRef, {
            uid: user.uid,
            artistId,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } catch {
        // Non-blocking if index was already claimed by the same UID
      }

      const pubRef = doc(db, 'public_verifications', effectiveArtistCode);
      try {
        const existingPubSnap = await getDoc(pubRef);
        if (!existingPubSnap.exists()) {
          await setDoc(pubRef, {
            uid: user.uid,
            artistId,
            artistCode: effectiveArtistCode,
            fullName: safeTruncate(fullName, MAX_LENGTHS.fullName),
            city: safeTruncate(city, MAX_LENGTHS.city),
            categories: selectedCats,
            performanceTags: [],
            experienceTier: 'Fresh',
            growthTier: 'Rising',
            rating: 0,
            shootsCompleted: 0,
            verificationStatus: 'pending_office_verification',
            certificateIssued: false,
            updatedAt: serverTimestamp(),
          });
        } else {
          await updateDoc(pubRef, {
            fullName: safeTruncate(fullName, MAX_LENGTHS.fullName),
            city: safeTruncate(city, MAX_LENGTHS.city),
            categories: selectedCats,
            updatedAt: serverTimestamp(),
          });
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `public_verifications/${effectiveArtistCode}`);
      }

      const tidNote =
        payment.merchantTxnRef && payment.channel !== 'Cash'
          ? ` · TID: ${payment.merchantTxnRef}`
          : '';
      try {
        await setDoc(doc(collection(db, 'transactions'), payment.txRef), {
          txRef: payment.txRef,
          direction: 'inflow',
          category: 'registration_fee',
          account: payment.accountName,
          amountPkr: payment.amountPkr,
          status: nextTxStatus,
          artistId,
          artistUid: user.uid,
          partyName: safeTruncate(fullName, 160),
          mobileAccount: payment.mobile || normalizedMobile,
          notes: safeTruncate(
            payment.channel === 'Cash'
              ? `Office Cash Slip Issued (${effectiveArtistCode})`
              : `Talent Registration (${effectiveArtistCode}) via ${payment.channel}${tidNote}${cleanRefCode ? ` · Ref: ${cleanRefCode}` : ''}`,
            500
          ),
          txDate,
          recordedBy: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `transactions/${payment.txRef}`);
      }

      try {
        await setDoc(doc(db, 'notifications', `REG-${user.uid}-${Date.now().toString(36)}`), {
          recipientUid: user.uid,
          title: 'BKTA Registration Submitted',
          body: `Your Artist ID ${effectiveArtistCode} is logged. Once Accounts Desk confirms your fee, visit our Karachi office with your original CNIC/B-Form for screening.`,
          type: 'verification',
          read: false,
          linkHash: '#artist',
          createdBy: user.uid,
          createdAt: serverTimestamp(),
        });
      } catch {
        // Non-blocking welcome notification
      }

      try {
        await setDoc(doc(db, 'social_leads', `LEAD-REG-${user.uid}`), {
          fullName: safeTruncate(fullName, MAX_LENGTHS.fullName),
          phone: safeTruncate(normalizedMobile, 24),
          whatsappOptIn: mobile1Whatsapp,
          platform: safeTruncate(attribution.source || 'website', 40),
          utmSource: safeUtmSource,
          utmCampaign: safeUtmCampaign,
          city: safeTruncate(city, MAX_LENGTHS.city),
          area: safeArea,
          category: safeTruncate(selectedCats[0] || 'Artist', 80),
          status: 'Registered',
          linkedArtistUid: user.uid,
          linkedArtistCode: effectiveArtistCode,
          paymentStatus: nextFeeStatus,
          createdBy: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Non-blocking CRM sync if lead record already exists
      }

      void trackTrafficEvent('registration_completed', {
        city,
        area: safeArea,
      });

      setCompletedPaymentMethod(payment.channel);
      setCompletedFeeStatus(nextFeeStatus);
      setCompletedArtistCode(effectiveArtistCode);
    } finally {
      setSaving(false);
    }
  }

  const sliderDisplayList: VerifiedCarouselItem[] =
    verifiedArtists.length > 0
      ? verifiedArtists
      : [
          { artistCode: 'BKTA-VERIFIED', fullName: 'Ahsan Tariq', category: 'Artist / Actor', city: 'Karachi' },
          { artistCode: 'BKTA-VERIFIED', fullName: 'Mahira Siddiqui', category: 'Commercial Model', city: 'Karachi' },
          { artistCode: 'BKTA-VERIFIED', fullName: 'Hamza Qureshi', category: 'Character Artist', city: 'Lahore' },
          { artistCode: 'BKTA-VERIFIED', fullName: 'Sana Javed Khan', category: 'Voice Artist', city: 'Islamabad' },
          { artistCode: 'BKTA-VERIFIED', fullName: 'Bilal Rajput', category: 'Lead Performer', city: 'Karachi' },
        ];

  const marqueeItems =
    sliderDisplayList.length < 4
      ? [...sliderDisplayList, ...sliderDisplayList, ...sliderDisplayList]
      : [...sliderDisplayList, ...sliderDisplayList];

  return (
    <section className="max-w-6xl mx-auto px-4 sm:px-5 py-8 sm:py-12 space-y-10" dir={t.dir}>
      <div className="space-y-3">
        <p className="text-xs uppercase tracking-[0.22em] text-[#D4AF37] font-semibold">
          Digital Onboarding &amp; Verified Talent Ledger
        </p>
        <h2 className="font-display text-3xl sm:text-5xl font-bold text-[#F3E5AB]">
          Artist Registration
        </h2>
        <p className="text-sm sm:text-base text-[#A8A6B3] max-w-2xl leading-relaxed">
          Complete your artist profile, submit headshot &amp; CNIC number (original CNIC verified at
          our Karachi office), apply a valid BKTA Referral Code if referred and submit Easypaisa /
          JazzCash TID or Cash slip to unlock your BKTA Artist Portal across Web &amp; Mobile App.
        </p>
      </div>

      {/* Verified Artists Animated Slider */}
      <div className="bkta-glass border border-[#D4AF37]/30 p-5 sm:p-6 space-y-6 overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <p className="text-[11px] uppercase tracking-[0.2em] text-[#D4AF37] font-semibold inline-flex items-center gap-1.5">
              <BadgeCheck className="w-4 h-4 text-emerald-400" /> Verified &amp; Payment-Cleared Roster
            </p>
            <h3 className="font-display text-2xl sm:text-3xl font-bold text-[#F7F3E8]">
              Recently Verified BKTA Talent
            </h3>
          </div>
          <span className="text-xs text-[#A8A6B3]">
            Payment-verified profiles eligible for active drama &amp; TVC casting
          </span>
        </div>

        <div className="relative overflow-hidden py-1">
          <div className="bkta-slider-track flex gap-4 w-max">
            {marqueeItems.map((item, idx) => (
              <article
                key={`${item.artistCode}-${idx}`}
                className="w-56 shrink-0 bg-[#070709]/90 border border-[#D4AF37]/30 hover:border-[#D4AF37] transition-colors p-3.5 flex items-center gap-3"
              >
                <div className="w-14 h-16 shrink-0 border border-[#D4AF37]/60 bg-[#111116] overflow-hidden flex items-center justify-center">
                  {item.photoUrl ? (
                    <img
                      src={item.photoUrl}
                      alt={item.fullName}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="font-display text-lg font-bold text-[#F3E5AB]">
                      {getInitials(item.fullName)}
                    </span>
                  )}
                </div>
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center gap-1">
                    <span className="font-semibold text-xs text-[#F7F3E8] truncate">
                      {item.fullName}
                    </span>
                    <BadgeCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-label="BKTA Verified" />
                  </div>
                  <div className="text-[11px] text-[#D4AF37] truncate">{item.category}</div>
                  <div className="text-[10px] text-[#A8A6B3] truncate">{item.city} · Verified</div>
                </div>
              </article>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-4 border-t border-[#D4AF37]/20">
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#F7F3E8] inline-flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[#D4AF37]" /> Verified Talent Category Mix
              </span>
              <span className="font-mono text-[11px] text-[#D4AF37]">Relative Share %</span>
            </div>
            <div className="space-y-2.5">
              {categoryShares.map((row) => (
                <div key={row.label} className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-[#F7F3E8]">{row.label}</span>
                    <span className="font-mono text-[#F3E5AB] tabular-nums">{row.pct}%</span>
                  </div>
                  <div className="h-2 w-full bg-[#070709] border border-[#D4AF37]/20 overflow-hidden">
                    <div
                      className="h-full bkta-gold-gradient transition-all duration-500"
                      style={{ width: `${Math.min(100, Math.max(8, row.pct))}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#F7F3E8] inline-flex items-center gap-1.5">
                <TrendingUp className="w-3.5 h-3.5 text-emerald-400" /> Agency Casting Momentum &amp; Readiness
              </span>
              <span className="font-mono text-[11px] text-emerald-400">Live Trajectory</span>
            </div>
            <div className="space-y-2.5">
              {[
                { label: 'Commercial & TVC Placements', pct: 88 },
                { label: 'Television Drama Continuity Roster', pct: 92 },
                { label: 'On-Time Call-Sheet Reporting Rate', pct: 95 },
                { label: 'Digital Verification Completion', pct: 84 },
                { label: 'Karachi & Multi-City Production Reach', pct: 79 },
              ].map((bar) => (
                <div key={bar.label} className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-[#A8A6B3]">{bar.label}</span>
                    <span className="font-mono text-emerald-400 tabular-nums">{bar.pct}%</span>
                  </div>
                  <div className="h-2 w-full bg-[#070709] border border-[#D4AF37]/20 overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-[#D4AF37] to-emerald-400 transition-all duration-500"
                      style={{ width: `${bar.pct}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Fee Banner */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-8 bkta-glass border border-[#D4AF37] border-t-2 border-t-[#D4AF37] p-5 sm:p-6 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] uppercase tracking-[0.2em] font-semibold text-[#D4AF37]">
              {pricing.isNewYearOffer
                ? 'New Year Special Discount Active (50% Off)'
                : 'Standard Agency Registration Fee'}
            </span>
            <span className="font-mono text-[11px] px-2.5 py-0.5 bg-[#E11D48]/15 border border-[#E11D48]/50 text-[#F7F3E8]">
              {pricing.isNewYearOffer
                ? 'Valid Through Jan 15, 2027'
                : 'Standard Tariff Active Since Jan 16, 2027'}
            </span>
          </div>
          <div className="flex flex-wrap items-baseline gap-3">
            <span className="font-display text-3xl sm:text-4xl font-bold text-[#F3E5AB] tabular-nums">
              {formatPkr(selectedFeePkr)}
            </span>
            {selectedFeePkr < pricing.standardFeePkr && (
              <span className="font-mono text-sm line-through text-[#A8A6B3] tabular-nums">
                {formatPkr(pricing.standardFeePkr)}
              </span>
            )}
            <span className="text-xs text-[#A8A6B3]">per head · One-time Registration &amp; Audition</span>
          </div>
          <p className="text-xs text-[#A8A6B3] leading-relaxed">
            {pricing.isNewYearOffer
              ? `Register now at the New Year Special fee of PKR 1,250 per head (50% off the standard PKR 2,500 fee). From January 16, 2027, the registration fee automatically switches to PKR 2,500 per head.`
              : `Standard registration fee is PKR 2,500 per head, covering Digital Artist ID, portfolio listing and Karachi office audition verification.`}
          </p>
        </div>

        <div className="lg:col-span-4 bkta-glass border border-[#D4AF37]/25 p-5 flex flex-col justify-between space-y-3">
          <div>
            <div className="text-[11px] uppercase tracking-[0.18em] text-[#D4AF37] font-semibold flex items-center gap-1.5">
              <Gift className="w-3.5 h-3.5" /> Refer &amp; Earn PKR 100
            </div>
            <p className="text-xs text-[#A8A6B3] mt-1 leading-relaxed">
              Every verified artist receives a unique BKTA ID that also works as their Referral Code.
              Share it to earn <strong className="text-[#F3E5AB]">PKR 100</strong> once Accounts Desk
              confirms your referral&apos;s payment.
            </p>
          </div>
          {isSuperAdmin && (
            <div className="pt-2 border-t border-[#D4AF37]/20 space-y-2">
              <label className="flex items-center gap-2 text-xs text-[#F3E5AB] cursor-pointer">
                <input
                  type="checkbox"
                  checked={useCustomDiscount}
                  onChange={(e) => setUseCustomDiscount(e.target.checked)}
                  className="accent-[#D4AF37]"
                />
                Super Admin Custom Fee Override
              </label>
              {useCustomDiscount && (
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <input
                    type="number"
                    min={0}
                    max={pricing.standardFeePkr}
                    value={customFeeInput}
                    onChange={(e) => setCustomFeeInput(e.target.value)}
                    placeholder="Fee PKR"
                    className="bg-[#070709] border border-[#D4AF37]/40 px-2.5 py-1.5 font-mono text-[#F7F3E8]"
                  />
                  <input
                    value={discountReason}
                    onChange={(e) => setDiscountReason(e.target.value)}
                    placeholder="Discount note"
                    className="bg-[#070709] border border-[#D4AF37]/40 px-2.5 py-1.5 text-[#F7F3E8]"
                  />
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {completedArtistCode ? (
        <div className="bkta-glass border border-[#D4AF37] border-t-2 border-t-[#D4AF37] p-8 space-y-5">
          <div className="flex items-center gap-3 text-emerald-400">
            <CheckCircle2 className="w-8 h-8 shrink-0" />
            <div>
              <div className="font-mono text-xs text-[#F3E5AB]">{completedArtistCode}</div>
              <h3 className="font-display text-3xl font-bold text-[#F7F3E8]">
                Registration Submitted &amp; Artist Portal Unlocked
              </h3>
            </div>
          </div>
          <p className="text-sm text-[#A8A6B3] leading-relaxed">
            Your Artist Profile and Virtual ID Card (
            <span className="font-mono text-[#F7F3E8]">{completedArtistCode}</span>) are saved in
            the live BKTA database and synced across Web &amp; Mobile App.
            {completedPaymentMethod === 'Cash'
              ? ` Your portal access is now active with Pending Staff Cash Confirmation status. Please visit ${settings.headOfficeAddress} with your cash slip so Accounts Desk can confirm receipt.`
              : completedFeeStatus === 'pending_confirmation'
                ? ' Your Wallet TID has been submitted for Accounts Desk confirmation and your portal access is now unlocked. Complete your headshot and portfolio details inside your Artist Portal.'
                : ' Visit our Karachi office for physical audition verification to unlock printable Digital ID & Certificate downloads.'}
          </p>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={onRegistered}
              className="bkta-gold-gradient text-[#070709] font-bold px-6 py-3 text-sm cursor-pointer hover:brightness-110"
            >
              Open My Artist Portal &amp; Virtual ID
            </button>
          </div>
        </div>
      ) : (
        <form
          onSubmit={handleProceedToCheckout}
          className="bkta-glass border border-[#D4AF37]/25 p-6 sm:p-8 space-y-8"
        >
          {formError && (
            <div className="border border-[#E11D48]/60 bg-[#E11D48]/10 p-4 text-xs text-rose-200 flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0 text-[#E11D48]" />
              <span>{formError}</span>
            </div>
          )}

          {/* Referral Code Section */}
          <div className="bg-[#070709]/80 border border-[#D4AF37]/30 p-4 sm:p-5 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-[#F3E5AB] inline-flex items-center gap-1.5">
                  <Gift className="w-4 h-4 text-[#D4AF37]" /> Have a BKTA Referral Code?
                </div>
                <p className="text-[11px] text-[#A8A6B3] mt-0.5">
                  Enter the referring artist&apos;s BKTA ID (e.g. BKTA-2026-10421). Once Accounts
                  Desk confirms your fee, PKR 100 referral payout is approved for their ledger.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
              <input
                value={referralCode}
                onChange={(e) => setReferralCode(e.target.value.toUpperCase())}
                placeholder="BKTA-2026-XXXXX"
                maxLength={32}
                className="sm:col-span-5 bg-[#111116] border border-[#D4AF37]/35 px-3 py-2.5 text-sm font-mono text-[#F7F3E8] uppercase"
              />
              <div className="sm:col-span-7 text-xs">
                {referrerStatus.state === 'checking' && (
                  <span className="text-[#F3E5AB]">{referrerStatus.message}</span>
                )}
                {referrerStatus.state === 'valid' && (
                  <span className="text-emerald-400 inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    {referrerStatus.message}
                  </span>
                )}
                {referrerStatus.state === 'invalid' && (
                  <span className="text-rose-300 inline-flex items-center gap-1.5">
                    <ShieldAlert className="w-4 h-4 shrink-0" />
                    {referrerStatus.message}
                  </span>
                )}
                {referrerStatus.state === 'idle' && (
                  <span className="text-[#A8A6B3]">
                    Leave blank if registering directly without an artist referral.
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#D4AF37]/20 pb-2">
              <h3 className="font-display text-2xl font-bold text-[#F7F3E8]">
                Artist Quick Registration
              </h3>
              <span className="text-[11px] font-mono text-[#D4AF37]">
                Core Identity Fields · Complete Full Portfolio After Login
              </span>
            </div>

            <div className="bg-[#070709] border border-[#D4AF37]/30 p-3.5 text-xs text-[#F3E5AB] flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-[#D4AF37] shrink-0 mt-0.5" />
              <span>
                Register in under a minute using your core identity fields below. After payment and
                logging into your BKTA Artist Portal / Mobile App, you can complete your headshot
                photo, DOB, physical measurements, skills and bio to unlock casting offers and your
                downloadable ID card.
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <label className="block text-xs text-[#A8A6B3]">
                1. Full Name (as per CNIC) *
                <input
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  maxLength={MAX_LENGTHS.fullName}
                  placeholder="Enter full name"
                  className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm text-[#F7F3E8]"
                />
              </label>

              <label className="block text-xs text-[#A8A6B3]">
                2. Father / Husband Name *
                <input
                  required
                  value={fatherOrHusbandName}
                  onChange={(e) => setFatherOrHusbandName(e.target.value)}
                  maxLength={MAX_LENGTHS.fullName}
                  placeholder="Enter father or husband name"
                  className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm text-[#F7F3E8]"
                />
              </label>

              <label className="block text-xs text-[#A8A6B3]">
                3. Gender *
                <select
                  value={gender}
                  onChange={(e) => setGender(e.target.value as GenderType)}
                  className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm text-[#F7F3E8]"
                >
                  <option value="Male">Male</option>
                  <option value="Female">Female</option>
                  <option value="Other">Other</option>
                </select>
              </label>

              <label className="block text-xs text-[#A8A6B3]">
                4. CNIC No. (XXXXX-XXXXXXX-X) *
                <input
                  required
                  inputMode="numeric"
                  value={cnic}
                  onChange={(e) => setCnic(formatCnicInput(e.target.value))}
                  placeholder="42101-1234567-1"
                  maxLength={15}
                  className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm font-mono text-[#F7F3E8]"
                />
              </label>

              <label className="block text-xs text-[#A8A6B3]">
                5. Category *
                <select
                  value={selectedCategory}
                  onChange={(e) => setSelectedCategory(e.target.value)}
                  className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm text-[#F7F3E8]"
                >
                  {activeCategories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block text-xs text-[#A8A6B3]">
                6. City *
                <select
                  value={city}
                  onChange={(e) => {
                    const nextCity = e.target.value;
                    setCity(nextCity);
                    if (nextCity === 'Karachi' && !area) {
                      setArea('Gulshan-e-Iqbal');
                    } else if (nextCity !== 'Karachi') {
                      setArea('');
                    }
                  }}
                  className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm text-[#F7F3E8]"
                >
                  {PAKISTAN_CITIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>

              {city === 'Karachi' ? (
                <label className="block text-xs text-[#A8A6B3]">
                  Karachi Neighborhood / Area
                  <select
                    value={area}
                    onChange={(e) => setArea(e.target.value)}
                    className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm text-[#F7F3E8]"
                  >
                    {KARACHI_AREA_OPTIONS.map((a) => (
                      <option key={a} value={a}>
                        {a}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <label className="block text-xs text-[#A8A6B3]">
                  Locality / Area
                  <input
                    value={area}
                    onChange={(e) => setArea(e.target.value)}
                    placeholder="Neighborhood or sector"
                    maxLength={80}
                    className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm text-[#F7F3E8]"
                  />
                </label>
              )}

              <label className="block text-xs text-[#A8A6B3]">
                7. Contact / Mobile No. (WhatsApp) *
                <input
                  required
                  type="tel"
                  value={mobile1}
                  onChange={(e) => setMobile1(e.target.value)}
                  onBlur={() => {
                    if (mobile1.trim()) setMobile1(normalizePkMobile(mobile1));
                  }}
                  placeholder="03XXXXXXXXX"
                  maxLength={24}
                  className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm font-mono text-[#F7F3E8]"
                />
              </label>

              <label className="block text-xs text-[#A8A6B3]">
                8. Email Address *
                <input
                  required
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="yourname@email.com"
                  maxLength={180}
                  className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm text-[#F7F3E8]"
                />
              </label>

              {!auth.currentUser && (
                <label className="block text-xs text-[#A8A6B3]">
                  9. Password *
                  <input
                    required
                    type="password"
                    value={portalPassword}
                    onChange={(e) => setPortalPassword(e.target.value)}
                    placeholder="Minimum 6 characters"
                    minLength={6}
                    className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm text-[#F7F3E8]"
                  />
                </label>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1 sm:col-span-2 lg:col-span-3">
                <label className="inline-flex items-center gap-2 text-xs text-[#F7F3E8] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={mobile1Whatsapp}
                    onChange={(e) => setMobile1Whatsapp(e.target.checked)}
                    className="accent-[#D4AF37]"
                  />
                  Mobile No. is active on WhatsApp for casting alerts
                </label>

                {!auth.currentUser && (
                  <button
                    type="button"
                    onClick={() => void handleQuickGoogleAuthThenCheckout()}
                    className="inline-flex items-center gap-1.5 text-xs text-[#F3E5AB] underline hover:text-[#D4AF37] cursor-pointer"
                  >
                    <LogIn className="w-3.5 h-3.5" /> Or sign in with Google
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="border border-dashed border-[#D4AF37]/60 p-4 text-xs text-[#F7F3E8]/90 space-y-2">
            <p>{BILINGUAL_COPY.en.disclaimer}</p>
            <p dir="rtl" className="text-right leading-relaxed font-urdu">
              {BILINGUAL_COPY.ur.disclaimer}
            </p>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2">
            <div className="text-xs text-[#A8A6B3]">
              Payable Now:{' '}
              <span className="font-mono text-base font-bold text-[#F3E5AB] tabular-nums">
                {formatPkr(selectedFeePkr)}
              </span>{' '}
              via Easypaisa / JazzCash / Cash (At Office)
            </div>
            <button
              type="submit"
              disabled={saving}
              className="w-full sm:w-auto min-h-[48px] bkta-gold-gradient text-[#070709] font-bold px-7 py-3.5 text-sm cursor-pointer hover:brightness-110 transition-all disabled:opacity-60"
            >
              {saving ? 'Activating Artist ID...' : 'Next: Select Payment (Wallet / Cash)'}
            </button>
          </div>
        </form>
      )}

      <PaymentCheckoutModal
        open={checkoutOpen}
        title="Artist Registration Payment"
        subtitle={`Activates Virtual ID ${pendingArtistCode} and schedules office audition verification.`}
        amountPkr={selectedFeePkr}
        itemType="registration_fee"
        artistName={fullName || 'BKTA Artist'}
        artistCode={pendingArtistCode}
        defaultMobile={normalizePkMobile(mobile1) || mobile1}
        allowCashOption={true}
        onClose={() => setCheckoutOpen(false)}
        onVerified={persistVerifiedRegistration}
      />
    </section>
  );
}
