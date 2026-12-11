import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { type User } from 'firebase/auth';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { QRCodeSVG } from 'qrcode.react';
import {
  Award,
  Bell,
  CalendarCheck,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Gift,
  Lock,
  MessageSquare,
  Printer,
  Save,
  Send,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Star,
  Tag,
  Upload,
  UserCheck,
  Video,
  Wallet,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../firebase';
import { useCompanySettings } from '../../context/CompanySettingsContext';
import {
  APP_RATING_BONUS_POINTS,
  ARTIST_CATEGORIES,
  BKTA_AGENCY_INFO,
  COMMON_LANGUAGES,
  KARACHI_AREA_OPTIONS,
  MAX_LENGTHS,
  PAKISTAN_CITIES,
  VALIDATION_PATTERNS,
  cmToFeetDisplay,
  formatCnicInput,
  formatHeightDisplay,
  formatPkr,
  getActiveCategories,
  getActiveSkills,
  getMissingProfileFields,
  parseHeightFeetInput,
  safeTruncate,
  type AppNotificationRecord,
  type AppRatingRecord,
  type ArtistCommunicationRecord,
  type ArtistPIIRecord,
  type ArtistProfile,
  type DialogueType,
  type GenderType,
  type ProjectAssignmentRecord,
  type ProjectMessageRecord,
  type PublicVerificationRecord,
  type TransactionRecord,
  type VideoTestimonialRecord,
} from '../../types/bkta';
import { calculateProfileStrength } from '../../utils/castingRatioEngine';
import { compressImageFileToDataUrl } from '../../utils/imageCompress';
import { BktaIdCard } from '../common/BktaIdCard';
import {
  PaymentCheckoutModal,
  type VerifiedPaymentResult,
} from '../payments/PaymentCheckoutModal';
import { DigitalIdCardModal } from './DigitalIdCardModal';
import { ArtistShowcaseEditor } from './ArtistShowcaseEditor';
import { AndroidAppCompanionPanel } from '../common/AndroidAppCompanionPanel';
import { getPublicShareOrigin } from '../../utils/publicAppUrl';

interface ArtistPortalProps {
  user: User;
  initialProfile: ArtistProfile | null;
  isAdmin?: boolean;
  onNavigateRegister: () => void;
  onNavigatePortal?: (hash: string) => void;
  onAppRated?: () => void;
}

function deriveAgeFromDob(dobString: string, fallbackAge: number): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dobString.trim());
  if (!m) return fallbackAge;
  const birth = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (Number.isNaN(birth.getTime())) return fallbackAge;
  const now = new Date();
  let age = now.getFullYear() - birth.getFullYear();
  const monthDiff = now.getMonth() - birth.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && now.getDate() < birth.getDate())) {
    age -= 1;
  }
  return Math.min(100, Math.max(1, age));
}

export function ArtistPortal({
  user,
  initialProfile,
  isAdmin = false,
  onNavigateRegister,
  onNavigatePortal,
  onAppRated,
}: ArtistPortalProps) {
  const { settings } = useCompanySettings();
  const activeCategories = useMemo(() => getActiveCategories(settings), [settings]);
  const activeSkills = useMemo(() => getActiveSkills(settings), [settings]);
  const [artist, setArtist] = useState<ArtistProfile | null>(initialProfile);
  const [loadingArtistDoc, setLoadingArtistDoc] = useState(!initialProfile);
  const [pii, setPii] = useState<ArtistPIIRecord | null>(null);
  const [publicVerif, setPublicVerif] = useState<PublicVerificationRecord | null>(null);
  const [assignments, setAssignments] = useState<ProjectAssignmentRecord[]>([]);
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [communications, setCommunications] = useState<ArtistCommunicationRecord[]>([]);
  const [notifications, setNotifications] = useState<AppNotificationRecord[]>([]);
  const [myTestimonials, setMyTestimonials] = useState<VideoTestimonialRecord[]>([]);
  const [myAppRating, setMyAppRating] = useState<AppRatingRecord | null>(null);
  const [activeRoomProjectId, setActiveRoomProjectId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ProjectMessageRecord[]>([]);
  const [chatText, setChatText] = useState('');
  const [certCheckoutOpen, setCertCheckoutOpen] = useState(false);
  const [certNotice, setCertNotice] = useState<string | null>(null);
  const [showCertificateModal, setShowCertificateModal] = useState(false);
  const [showIdCardModal, setShowIdCardModal] = useState(false);
  const [showVerifiedPopup, setShowVerifiedPopup] = useState(false);
  const [showAndroidAppPanel, setShowAndroidAppPanel] = useState(false);
  const prevVerifStatusRef = useRef<string | null>(initialProfile?.verificationStatus || null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedRefState, setCopiedRefState] = useState<'idle' | 'code' | 'link'>('idle');
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Video Testimonial submission state
  const [testRoleTitle, setTestRoleTitle] = useState('');
  const [testQuote, setTestQuote] = useState('');
  const [testVideoUrl, setTestVideoUrl] = useState('');
  const [testBusy, setTestBusy] = useState(false);
  const [testNotice, setTestNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // App Rating & +25 Points widget state
  const [rateStars, setRateStars] = useState<number>(initialProfile?.appRatingScore || 5);
  const [rateFeedback, setRateFeedback] = useState('');
  const [rateBusy, setRateBusy] = useState(false);
  const [rateNotice, setRateNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Post-registration Complete Your Profile state
  const [profileEditorOpen, setProfileEditorOpen] = useState(false);
  const [profileDirty, setProfileDirty] = useState(false);
  const piiHydratedUidRef = useRef<string | null>(null);
  const [editFullName, setEditFullName] = useState(initialProfile?.fullName || '');
  const [editFatherName, setEditFatherName] = useState('');
  const [editGender, setEditGender] = useState<GenderType>(initialProfile?.gender || 'Male');
  const [editPhotoUrl, setEditPhotoUrl] = useState(initialProfile?.photoUrl || '');
  const [busyPhotoUpload, setBusyPhotoUpload] = useState(false);
  const [editCity, setEditCity] = useState(initialProfile?.city || 'Karachi');
  const [editArea, setEditArea] = useState(initialProfile?.area || '');
  const [editDob, setEditDob] = useState('');
  const [editNationality, setEditNationality] = useState('Pakistani');
  const [editHeightFeet, setEditHeightFeet] = useState<string>(
    initialProfile?.heightFeet || cmToFeetDisplay(initialProfile?.heightCm) || ''
  );
  const [editWeightKg, setEditWeightKg] = useState<number | ''>(initialProfile?.weightKg || '');
  const [editComplexion, setEditComplexion] = useState(initialProfile?.complexion || '');
  const [editEyeColor, setEditEyeColor] = useState(initialProfile?.eyeColor || '');
  const [editBuild, setEditBuild] = useState(initialProfile?.build || '');
  const [editHair, setEditHair] = useState(initialProfile?.hair || '');
  const [editDialogueType, setEditDialogueType] = useState<DialogueType>(
    initialProfile?.dialogueType || 'Talky'
  );
  const [editExperienceYears, setEditExperienceYears] = useState<number>(
    initialProfile?.experienceYears || 0
  );
  const [editCategories, setEditCategories] = useState<string[]>(
    initialProfile?.categories || [ARTIST_CATEGORIES[0]]
  );
  const [editSkills, setEditSkills] = useState<string[]>(initialProfile?.skills || []);
  const [editLanguages, setEditLanguages] = useState<string[]>(
    initialProfile?.languages || ['Urdu']
  );
  const [editResidentialAddress, setEditResidentialAddress] = useState('');
  const [editPostalCode, setEditPostalCode] = useState('');
  const [editMobile2, setEditMobile2] = useState('');
  const [editGuardianName, setEditGuardianName] = useState('');
  const [editGuardianCnic, setEditGuardianCnic] = useState('');
  const [editChildBForm, setEditChildBForm] = useState('');
  const [editGuardianConsent, setEditGuardianConsent] = useState(false);
  const [editInstagram, setEditInstagram] = useState(initialProfile?.socialInstagram || '');
  const [editTiktok, setEditTiktok] = useState(initialProfile?.socialTiktok || '');
  const [editFacebook, setEditFacebook] = useState(initialProfile?.socialFacebook || '');
  const [editYoutube, setEditYoutube] = useState(initialProfile?.socialYoutube || '');
  const [editBio, setEditBio] = useState(initialProfile?.bio || '');
  const [profileSaveBusy, setProfileSaveBusy] = useState(false);
  const [profileSaveError, setProfileSaveError] = useState<string | null>(null);
  const [profileSaveMsg, setProfileSaveMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!artist || profileDirty) return;
    setEditFullName(artist.fullName || '');
    setEditGender(artist.gender || 'Male');
    setEditPhotoUrl(artist.photoUrl || '');
    setEditCity(artist.city || 'Karachi');
    setEditArea(artist.area || '');
    setEditHeightFeet(artist.heightFeet || cmToFeetDisplay(artist.heightCm) || '');
    setEditWeightKg(artist.weightKg || '');
    setEditComplexion(artist.complexion || '');
    setEditEyeColor(artist.eyeColor || '');
    setEditBuild(artist.build || '');
    setEditHair(artist.hair || '');
    setEditDialogueType(artist.dialogueType || 'Talky');
    setEditExperienceYears(artist.experienceYears || 0);
    setEditCategories(
      artist.categories.length > 0 ? artist.categories : [ARTIST_CATEGORIES[0]]
    );
    setEditSkills(artist.skills || []);
    setEditLanguages(artist.languages.length > 0 ? artist.languages : ['Urdu']);
    setEditInstagram(artist.socialInstagram || '');
    setEditTiktok(artist.socialTiktok || '');
    setEditFacebook(artist.socialFacebook || '');
    setEditYoutube(artist.socialYoutube || '');
    setEditBio(artist.bio || '');
  }, [artist, profileDirty]);

  useEffect(() => {
    if (!pii) return;
    if (piiHydratedUidRef.current === user.uid && profileDirty) return;
    piiHydratedUidRef.current = user.uid;
    setEditFatherName(pii.fatherOrHusbandName || '');
    setEditDob(pii.dob || '');
    setEditNationality(pii.nationality || 'Pakistani');
    setEditResidentialAddress(pii.residentialAddress || '');
    setEditPostalCode(pii.postalCode || '');
    setEditMobile2(pii.mobile2 || '');
    setEditGuardianName(pii.guardianName || '');
    setEditGuardianCnic(pii.guardianCnic || '');
    setEditChildBForm(pii.childBForm || '');
    setEditGuardianConsent(Boolean(pii.guardianConsent));
  }, [pii, profileDirty, user.uid]);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  // Live Verification Trigger: detects real-time transition to 'verified' OR unread 'verification' notification
  useEffect(() => {
    if (!artist) return;
    const prev = prevVerifStatusRef.current;
    const current = artist.verificationStatus;
    const hasUnreadVerifNotif = notifications.some((n) => n.type === 'verification' && !n.read);

    if ((prev && prev !== 'verified' && current === 'verified') || hasUnreadVerifNotif) {
      setShowVerifiedPopup(true);
    } else if (current === 'verified') {
      try {
        const seenKey = `bkta_verified_popup_seen_${artist.artistCode}`;
        if (!localStorage.getItem(seenKey)) {
          setShowVerifiedPopup(true);
        }
      } catch {
        // Ignore storage restrictions
      }
    }
    prevVerifStatusRef.current = current;
  }, [artist, notifications]);

  // Real-time listeners synced across Web, Office Desk & Android App
  useEffect(() => {
    const artistRef = doc(db, 'artists', user.uid);
    const unsubArtist = onSnapshot(
      artistRef,
      (snap) => {
        if (snap.exists()) {
          setArtist({ id: snap.id, ...(snap.data() as ArtistProfile) });
        } else {
          setArtist(null);
        }
        setLoadingArtistDoc(false);
      },
      (error) => {
        setLoadingArtistDoc(false);
        handleFirestoreError(error, OperationType.GET, `artists/${user.uid}`);
      }
    );

    const piiRef = doc(db, 'artists', user.uid, 'private', 'pii');
    const unsubPii = onSnapshot(
      piiRef,
      (snap) => {
        if (snap.exists()) setPii(snap.data() as ArtistPIIRecord);
      },
      () => {}
    );

    const assignQuery = query(
      collection(db, 'assignments'),
      where('artistUid', '==', user.uid),
      limit(60)
    );
    const unsubAssign = onSnapshot(
      assignQuery,
      (snap) => {
        const rows = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as ProjectAssignmentRecord),
        }));
        rows.sort((a, b) => (b.shootDate || '').localeCompare(a.shootDate || ''));
        setAssignments(rows);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'assignments')
    );

    const txQuery = query(
      collection(db, 'transactions'),
      where('artistUid', '==', user.uid),
      limit(60)
    );
    const unsubTx = onSnapshot(
      txQuery,
      (snap) => {
        const rows = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as TransactionRecord),
        }));
        rows.sort((a, b) => (b.txDate || '').localeCompare(a.txDate || ''));
        setTransactions(rows);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'transactions')
    );

    const commQuery = query(
      collection(db, 'artist_communications'),
      where('artistUid', '==', user.uid),
      limit(20)
    );
    const unsubComm = onSnapshot(
      commQuery,
      (snap) => {
        const rows = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as ArtistCommunicationRecord),
        }));
        rows.sort((a, b) => (b.sentAtLabel || '').localeCompare(a.sentAtLabel || ''));
        setCommunications(rows);
      },
      () => {}
    );

    const notifQuery = query(
      collection(db, 'notifications'),
      where('recipientUid', '==', user.uid),
      limit(20)
    );
    const unsubNotif = onSnapshot(
      notifQuery,
      (snap) => {
        const rows = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as AppNotificationRecord),
        }));
        setNotifications(rows);
      },
      () => {}
    );

    const testQuery = query(
      collection(db, 'video_testimonials'),
      where('artistUid', '==', user.uid),
      limit(15)
    );
    const unsubTestimonials = onSnapshot(
      testQuery,
      (snap) => {
        setMyTestimonials(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as VideoTestimonialRecord),
          }))
        );
      },
      () => {}
    );

    getDoc(doc(db, 'app_ratings', user.uid))
      .then((snap) => {
        if (snap.exists()) {
          const ratingData = snap.data() as AppRatingRecord;
          setMyAppRating(ratingData);
          setRateStars(ratingData.stars || 5);
          setRateFeedback(ratingData.feedback || '');
        }
      })
      .catch(() => {});

    return () => {
      unsubArtist();
      unsubPii();
      unsubAssign();
      unsubTx();
      unsubComm();
      unsubNotif();
      unsubTestimonials();
    };
  }, [user.uid]);

  useEffect(() => {
    if (!artist?.artistCode) return;
    let active = true;
    getDoc(doc(db, 'public_verifications', artist.artistCode))
      .then((snap) => {
        if (active && snap.exists()) {
          setPublicVerif(snap.data() as PublicVerificationRecord);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [artist?.artistCode, artist?.verificationStatus]);

  useEffect(() => {
    if (!activeRoomProjectId) {
      setMessages([]);
      return;
    }
    const q = query(
      collection(db, 'project_messages'),
      where('projectId', '==', activeRoomProjectId),
      limit(60)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const rows = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as ProjectMessageRecord),
        }));
        setMessages(rows);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'project_messages')
    );
    return () => unsub();
  }, [activeRoomProjectId]);

  if (loadingArtistDoc && !artist) {
    return (
      <section className="max-w-4xl mx-auto px-5 py-16 text-center text-sm text-[#A8A6B3]">
        Syncing your BKTA Artist Portal...
      </section>
    );
  }

  if (!artist) {
    if (isAdmin) {
      return (
        <section className="max-w-4xl mx-auto px-5 py-12 space-y-6">
          <div className="bkta-glass border border-[#D4AF37]/45 border-t-2 border-t-[#D4AF37] p-6 sm:p-8 space-y-4">
            <p className="text-[11px] uppercase tracking-[0.2em] text-[#D4AF37] font-semibold">
              Super Admin Multi-Portal Access
            </p>
            <h2 className="font-display text-3xl sm:text-4xl font-bold text-[#F3E5AB]">
              Artist Portal Overview ({user.email})
            </h2>
            <p className="text-xs sm:text-sm text-[#A8A6B3] leading-relaxed">
              You are signed in as Super Admin. To inspect individual Artist IDs, manage fees, or
              review portfolios across the full roster, switch to Admin or Staff Portal, or register
              a personal Artist Profile below.
            </p>
            <div className="flex flex-wrap gap-3 pt-2">
              {onNavigatePortal && (
                <>
                  <button
                    type="button"
                    onClick={() => onNavigatePortal('#portal/admin')}
                    className="min-h-[42px] bkta-gold-gradient font-bold px-5 py-2 text-xs cursor-pointer hover:brightness-110"
                  >
                    Open Admin Portal
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigatePortal('#portal/staff')}
                    className="min-h-[42px] border border-[#D4AF37]/40 px-4 py-2 text-xs text-[#F3E5AB] hover:border-[#D4AF37] cursor-pointer"
                  >
                    Open Staff Portal
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigatePortal('#portal/production')}
                    className="min-h-[42px] border border-[#D4AF37]/40 px-4 py-2 text-xs text-[#F3E5AB] hover:border-[#D4AF37] cursor-pointer"
                  >
                    Open Production Portal
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={onNavigateRegister}
                className="min-h-[42px] border border-[#D4AF37]/30 px-4 py-2 text-xs text-[#A8A6B3] hover:text-[#F7F3E8] cursor-pointer"
              >
                Create Test Artist Profile
              </button>
              <button
                type="button"
                onClick={() => setShowAndroidAppPanel((prev) => !prev)}
                className={`min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold border cursor-pointer ${
                  showAndroidAppPanel
                    ? 'bkta-gold-gradient text-[#070709] border-[#D4AF37]'
                    : 'border-[#D4AF37]/45 text-[#F3E5AB] hover:border-[#D4AF37]'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" />
                {showAndroidAppPanel ? 'Hide Android App Studio' : 'My Android App & Sync'}
              </button>
            </div>
          </div>
          {showAndroidAppPanel && (
            <AndroidAppCompanionPanel
              defaultPreviewHash="#portal/artist"
              portalLabel="Artist Mobile App"
              isAdminOrStaff={isAdmin}
            />
          )}
        </section>
      );
    }

    return (
      <section className="max-w-4xl mx-auto px-5 py-16 text-center space-y-5">
        <h2 className="font-display text-4xl font-bold text-[#F3E5AB]">
          No Artist Profile Linked to {user.email}
        </h2>
        <p className="text-sm text-[#A8A6B3] max-w-xl mx-auto">
          Complete your BKTA Artist Registration (via Easypaisa, JazzCash or Cash at Office) to
          activate your Virtual Artist ID card, casting calls and referral wallet.
        </p>
        <button
          type="button"
          onClick={onNavigateRegister}
          className="bkta-gold-gradient text-[#070709] font-bold px-6 py-3 text-sm cursor-pointer hover:brightness-110"
        >
          Complete Artist Registration
        </button>
      </section>
    );
  }

  const isVerified = artist.verificationStatus === 'verified';
  const missingProfileFields = getMissingProfileFields(artist, pii);
  const profileComplete = missingProfileFields.length === 0;
  const showProfileForm = !profileComplete || profileEditorOpen;
  const computedEditAge = deriveAgeFromDob(editDob, artist.age || 22);
  const editIsMinor = computedEditAge < 18;
  const profileStrength = calculateProfileStrength(artist);
  const balanceDue = Math.max(0, artist.totalEarned - artist.totalPaid);
  const pendingOffers = assignments.filter((a) => a.offerStatus === 'sent');
  const confirmedOrPast = assignments.filter((a) => a.offerStatus === 'accepted');
  const publicOrigin = getPublicShareOrigin();
  const verifyUrl = `${publicOrigin}/#verify/${encodeURIComponent(artist.artistCode)}`;
  const referralShareUrl = `${publicOrigin}/#register?ref=${encodeURIComponent(artist.artistCode)}`;
  const hasPrintModalOpen = showIdCardModal || showCertificateModal;
  const hasPendingCertTx = transactions.some(
    (t) => t.category === 'certificate_fee' && t.status === 'pending'
  );

  // Encouraging public-safe standing label: never expose discouraging low internal ratings
  const positiveStandingLabel =
    artist.rating >= 4
      ? `${artist.rating.toFixed(1)} / 5.0`
      : isVerified
        ? 'Verified Roster'
        : 'Rising Talent';

  const auditionCountdown = (() => {
    const parseLocalDate = (raw: string, hour = 10): Date | null => {
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
      if (m) {
        return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), hour, 0, 0);
      }
      const parsed = Date.parse(raw);
      return Number.isNaN(parsed) ? null : new Date(parsed);
    };

    const formatCountdown = (diffMs: number): string => {
      const totalMinutes = Math.max(0, Math.floor(diffMs / 60_000));
      const days = Math.floor(totalMinutes / (60 * 24));
      const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
      const mins = totalMinutes % 60;
      if (days > 0) return `${days}d ${String(hours).padStart(2, '0')}h ${String(mins).padStart(2, '0')}m`;
      if (hours > 0) return `${hours}h ${String(mins).padStart(2, '0')}m`;
      return `${mins}m left`;
    };

    if (artist.auditionDate) {
      const target = parseLocalDate(artist.auditionDate, 10);
      if (target) {
        const diff = target.getTime() - nowMs;
        if (diff > 0) {
          return {
            label: 'Next Audition',
            headline: formatCountdown(diff),
            subline: `Scheduled · ${artist.auditionDate}`,
            tone: 'gold' as const,
          };
        }
        const sameDay = new Date(nowMs).toDateString() === target.toDateString();
        if (sameDay) {
          return {
            label: 'Audition Day',
            headline: 'Today · 10:00 AM',
            subline: `Karachi Office · ${artist.auditionDate}`,
            tone: 'green' as const,
          };
        }
      }
    }

    const upcomingShoot = [...confirmedOrPast]
      .filter((a) => a.shootDate)
      .sort((a, b) => a.shootDate.localeCompare(b.shootDate))
      .find((a) => {
        const dt = parseLocalDate(a.shootDate, 9);
        return dt && dt.getTime() >= nowMs - 86_400_000;
      });

    if (upcomingShoot) {
      const shootDt = parseLocalDate(upcomingShoot.shootDate, 9);
      const diff = shootDt ? shootDt.getTime() - nowMs : 0;
      return {
        label: 'Next Confirmed Shoot',
        headline: diff > 0 ? formatCountdown(diff) : 'Shoot Today',
        subline: `${upcomingShoot.projectTitle} · ${upcomingShoot.shootDate}`,
        tone: 'green' as const,
      };
    }

    if (!isVerified) {
      return {
        label: 'Office Audition',
        headline: 'Awaiting Slot',
        subline: 'Slot details sent via WhatsApp / Phone',
        tone: 'gold' as const,
      };
    }

    return {
      label: 'Audition & Shoot Status',
      headline: 'Cleared · Ready',
      subline: 'Verified for active drama & TVC casting',
      tone: 'green' as const,
    };
  })();

  const verificationProgress = (() => {
    const feePaid = artist.registrationFeeStatus === 'paid';
    const feePendingConfirm = artist.registrationFeeStatus === 'pending_confirmation';
    const auditionScheduledOrDone = Boolean(artist.auditionDate) || isVerified;

    let pct = 25;
    let statusText = 'Fee Payment Pending';
    let tone: 'green' | 'gold' | 'rose' = 'rose';

    if (artist.verificationStatus === 'rejected') {
      pct = 50;
      statusText = 'Verification Needs Review';
      tone = 'rose';
    } else if (isVerified) {
      pct = 100;
      statusText = 'Verified & Approved';
      tone = 'green';
    } else if (feePaid && artist.auditionDate) {
      pct = 75;
      statusText = 'Audition Slot Assigned';
      tone = 'gold';
    } else if (feePaid) {
      pct = 50;
      statusText = 'Pending Office Audition';
      tone = 'gold';
    } else if (feePendingConfirm) {
      pct = 35;
      statusText = 'Payment Verification Pending';
      tone = 'gold';
    }

    const steps = [
      { label: 'Profile', done: true },
      { label: 'Fee', done: feePaid },
      { label: 'Audition', done: auditionScheduledOrDone },
      { label: 'ID Active', done: isVerified },
    ];

    return { pct, statusText, tone, steps };
  })();

  async function respondToOffer(
    assignment: ProjectAssignmentRecord,
    decision: 'accepted' | 'declined'
  ) {
    if (!assignment.id) return;
    setBusyId(assignment.id);
    try {
      await updateDoc(doc(db, 'assignments', assignment.id), {
        offerStatus: decision,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `assignments/${assignment.id}`);
    } finally {
      setBusyId(null);
    }
  }

  async function toggleAvailability() {
    try {
      await updateDoc(doc(db, 'artists', user.uid), {
        available: !artist?.available,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `artists/${user.uid}`);
    }
  }

  async function markNotificationRead(notifId?: string) {
    if (!notifId) return;
    try {
      await updateDoc(doc(db, 'notifications', notifId), {
        read: true,
      });
    } catch {
      // Ignore transient
    }
  }

  async function handleCopyReferral(mode: 'code' | 'link') {
    if (!artist) return;
    const text = mode === 'code' ? artist.artistCode : referralShareUrl;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedRefState(mode);
      window.setTimeout(() => setCopiedRefState('idle'), 2400);
    } catch {
      // Ignore clipboard restriction
    }
  }

  async function handleSendMessage(e: FormEvent) {
    e.preventDefault();
    if (!activeRoomProjectId || !chatText.trim() || !artist) return;
    try {
      await addDoc(collection(db, 'project_messages'), {
        projectId: activeRoomProjectId,
        senderUid: user.uid,
        senderName: artist.fullName,
        senderRole: 'Artist',
        body: safeTruncate(chatText, 1000),
        createdAt: serverTimestamp(),
      });
      setChatText('');
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'project_messages');
    }
  }

  async function handleCertificatePaid(payment: VerifiedPaymentResult) {
    if (!artist) return;
    const txDate = new Date().toISOString().slice(0, 10);
    const tidNote =
      payment.merchantTxnRef && payment.channel !== 'Cash'
        ? ` · TID: ${payment.merchantTxnRef}`
        : '';
    try {
      await setDoc(doc(collection(db, 'transactions'), payment.txRef), {
        txRef: payment.txRef,
        direction: 'inflow',
        category: 'certificate_fee',
        account: payment.accountName,
        amountPkr: payment.amountPkr,
        status: 'pending',
        artistId: user.uid,
        artistUid: user.uid,
        partyName: safeTruncate(artist.fullName, 160),
        mobileAccount: payment.mobile,
        notes: safeTruncate(`Experience Certificate Fee (${artist.artistCode})${tidNote}`, 500),
        txDate,
        recordedBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      setCertNotice(
        `Certificate payment (${payment.txRef}) submitted for Accounts Desk confirmation. Your Experience Certificate will unlock automatically once confirmed.`
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'transactions');
    }
  }

  async function handleProfilePhotoChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setProfileSaveError(null);
    setBusyPhotoUpload(true);
    setProfileDirty(true);
    try {
      const compressed = await compressImageFileToDataUrl(file, MAX_LENGTHS.photoUrl, 360);
      setEditPhotoUrl(compressed);
    } catch (err) {
      setProfileSaveError(
        err instanceof Error ? err.message : 'Unable to process headshot image.'
      );
    } finally {
      setBusyPhotoUpload(false);
      e.target.value = '';
    }
  }

  function toggleListSelection(
    list: string[],
    setter: (next: string[]) => void,
    value: string
  ) {
    setProfileDirty(true);
    if (list.includes(value)) {
      setter(list.filter((item) => item !== value));
    } else {
      setter([...list, value]);
    }
  }

  async function handleSaveFullProfile(e: FormEvent) {
    e.preventDefault();
    if (!artist) return;
    setProfileSaveError(null);
    setProfileSaveMsg(null);

    if (editFullName.trim().length < 2) {
      setProfileSaveError('Full Name must be at least 2 characters.');
      return;
    }
    if (editFatherName.trim().length < 2) {
      setProfileSaveError('Father / Husband Name must be at least 2 characters.');
      return;
    }
    if (!editPhotoUrl || editPhotoUrl.trim().length < 20) {
      setProfileSaveError('Please upload your clear portrait headshot photo.');
      return;
    }
    if (!editDob || editDob.trim().length < 4) {
      setProfileSaveError('Date of Birth is required.');
      return;
    }
    const parsedHeight = parseHeightFeetInput(editHeightFeet);
    const weightNum = Number(editWeightKg);
    if (!parsedHeight.valid) {
      setProfileSaveError(parsedHeight.error || 'Enter your height in feet (e.g. 5.7).');
      return;
    }
    if (!Number.isFinite(weightNum) || weightNum < 5 || weightNum > 250) {
      setProfileSaveError('Weight (kg) must be between 5 and 250.');
      return;
    }
    if (editResidentialAddress.trim().length < 4) {
      setProfileSaveError('Please enter your complete residential address.');
      return;
    }
    if (editBio.trim().length < 5) {
      setProfileSaveError('Please add a short bio / experience summary (at least 5 characters).');
      return;
    }
    if (editCategories.length === 0) {
      setProfileSaveError('Select at least one Talent Category.');
      return;
    }
    if (editIsMinor) {
      if (editGuardianName.trim().length < 2) {
        setProfileSaveError('Guardian Full Name is required for artists under 18.');
        return;
      }
      if (!VALIDATION_PATTERNS.cnic.test(editGuardianCnic.trim())) {
        setProfileSaveError('Enter Guardian CNIC in XXXXX-XXXXXXX-X format.');
        return;
      }
      if (!editGuardianConsent) {
        setProfileSaveError('Guardian consent must be confirmed for artists under 18.');
        return;
      }
    }

    setProfileSaveBusy(true);
    const cleanFullName = safeTruncate(editFullName, MAX_LENGTHS.fullName);
    const cleanFatherName = safeTruncate(editFatherName, MAX_LENGTHS.fullName);
    const cleanCategories = editCategories.slice(0, 10);
    const cleanSkills = editSkills.slice(0, 20);
    const cleanLanguages = (editLanguages.length > 0 ? editLanguages : ['Urdu']).slice(0, 15);
    const safePhoto = editPhotoUrl.slice(0, MAX_LENGTHS.photoUrl);
    const rawCity =
      editCity.trim().length >= 2
        ? editCity
        : artist.city && artist.city.trim().length >= 2
          ? artist.city
          : 'Karachi';
    const cleanCity = safeTruncate(rawCity, MAX_LENGTHS.city);
    const cleanArea = safeTruncate(editArea, 80);
    const safeAge = Math.min(100, Math.max(1, Number.isFinite(computedEditAge) ? computedEditAge : 22));
    const cleanComplexion = safeTruncate(editComplexion, MAX_LENGTHS.complexion);
    const cleanEyeColor = safeTruncate(editEyeColor, MAX_LENGTHS.eyeColor);
    const cleanBuild = safeTruncate(editBuild, MAX_LENGTHS.build);
    const cleanHair = safeTruncate(editHair, MAX_LENGTHS.hair);
    const cleanExpYears = Math.min(80, Math.max(0, Number(editExperienceYears) || 0));
    const cleanInstagram = safeTruncate(editInstagram, MAX_LENGTHS.socialUrl);
    const cleanTiktok = safeTruncate(editTiktok, MAX_LENGTHS.socialUrl);
    const cleanFacebook = safeTruncate(editFacebook, MAX_LENGTHS.socialUrl);
    const cleanYoutube = safeTruncate(editYoutube, MAX_LENGTHS.socialUrl);
    const cleanBio = safeTruncate(editBio, MAX_LENGTHS.bio);
    const cleanDob = safeTruncate(editDob, 30);
    const cleanNationality = safeTruncate(editNationality || 'Pakistani', 60);
    const cleanAddress = safeTruncate(editResidentialAddress, MAX_LENGTHS.residentialAddress);
    const cleanPostal = safeTruncate(editPostalCode, 20);
    const cleanMobile2 = safeTruncate(editMobile2, 24);

    try {
      try {
        await updateDoc(doc(db, 'artists', user.uid), {
          fullName: cleanFullName,
          gender: editGender,
          city: cleanCity,
          area: cleanArea,
          age: safeAge,
          isMinor: editIsMinor,
          heightCm: parsedHeight.heightCm,
          heightFeet: parsedHeight.heightFeet,
          weightKg: Math.round(weightNum),
          complexion: cleanComplexion,
          eyeColor: cleanEyeColor,
          build: cleanBuild,
          hair: cleanHair,
          categories: cleanCategories,
          dialogueType: editDialogueType,
          experienceYears: cleanExpYears,
          skills: cleanSkills,
          languages: cleanLanguages,
          photoUrl: safePhoto,
          socialInstagram: cleanInstagram,
          socialTiktok: cleanTiktok,
          socialFacebook: cleanFacebook,
          socialYoutube: cleanYoutube,
          bio: cleanBio,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `artists/${user.uid}`);
      }

      const piiRef = doc(db, 'artists', user.uid, 'private', 'pii');
      let resolvedPiiPatch: Partial<ArtistPIIRecord> = {
        fatherOrHusbandName: cleanFatherName,
        dob: cleanDob,
        nationality: cleanNationality,
        residentialAddress: cleanAddress,
        postalCode: cleanPostal,
        mobile2: cleanMobile2,
        ...(editIsMinor
          ? {
              guardianName: safeTruncate(editGuardianName, 120),
              guardianCnic: safeTruncate(editGuardianCnic, 20),
              childBForm: safeTruncate(editChildBForm, 30),
              guardianConsent: editGuardianConsent,
            }
          : {}),
      };
      try {
        const piiSnap = await getDoc(piiRef);
        const existingPiiData = piiSnap.exists()
          ? (piiSnap.data() as Partial<ArtistPIIRecord>)
          : null;
        const candidateMobile = (existingPiiData?.mobile1 || pii?.mobile1 || editMobile2 || '').trim();
        const safeMobile1 =
          candidateMobile.length >= 7 ? safeTruncate(candidateMobile, 24) : '03000000000';
        const safeEmail =
          existingPiiData?.email && existingPiiData.email.trim().length >= 3
            ? safeTruncate(existingPiiData.email, 180)
            : user.email && user.email.trim().length >= 3
              ? safeTruncate(user.email, 180)
              : 'artist@bkta.local';

        if (piiSnap.exists()) {
          await updateDoc(piiRef, {
            fatherOrHusbandName: cleanFatherName,
            dob: cleanDob,
            nationality: cleanNationality,
            residentialAddress: cleanAddress,
            postalCode: cleanPostal,
            mobile2: cleanMobile2,
            ...(!existingPiiData?.mobile1 || existingPiiData.mobile1.trim().length < 7
              ? { mobile1: safeMobile1 }
              : {}),
            ...(typeof existingPiiData?.mobile1Whatsapp !== 'boolean'
              ? { mobile1Whatsapp: true }
              : {}),
            ...(editIsMinor
              ? {
                  guardianName: safeTruncate(editGuardianName, 120),
                  guardianCnic: safeTruncate(editGuardianCnic, 20),
                  childBForm: safeTruncate(editChildBForm, 30),
                  guardianConsent: editGuardianConsent,
                }
              : {}),
            updatedAt: serverTimestamp(),
          });
        } else {
          resolvedPiiPatch = {
            ...resolvedPiiPatch,
            uid: user.uid,
            email: safeEmail,
            mobile1: safeMobile1,
            mobile1Whatsapp: Boolean(pii?.mobile1Whatsapp ?? true),
          };
          await setDoc(piiRef, {
            uid: user.uid,
            fatherOrHusbandName: cleanFatherName,
            dob: cleanDob,
            nationality: cleanNationality,
            residentialAddress: cleanAddress,
            postalCode: cleanPostal,
            email: safeEmail,
            mobile1: safeMobile1,
            mobile1Whatsapp: Boolean(pii?.mobile1Whatsapp ?? true),
            ...(cleanMobile2 ? { mobile2: cleanMobile2 } : {}),
            ...(editIsMinor
              ? {
                  guardianName: safeTruncate(editGuardianName, 120),
                  guardianCnic: safeTruncate(editGuardianCnic, 20),
                  childBForm: safeTruncate(editChildBForm, 30),
                  guardianConsent: editGuardianConsent,
                }
              : {}),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `artists/${user.uid}/private/pii`);
      }

      try {
        await updateDoc(doc(db, 'users', user.uid), {
          displayName: cleanFullName,
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Users profile displayName sync optional
      }

      if (artist.artistCode) {
        try {
          const pubRef = doc(db, 'public_verifications', artist.artistCode);
          const pubSnap = await getDoc(pubRef);
          if (pubSnap.exists() && (pubSnap.data()?.uid === user.uid || isAdmin)) {
            await updateDoc(pubRef, {
              fullName: cleanFullName,
              city: cleanCity,
              categories: cleanCategories,
              photoUrl: safePhoto,
              updatedAt: serverTimestamp(),
            });
          }
        } catch {
          // Public verification mirror update is best-effort
        }
      }

      if (isVerified) {
        try {
          const showcaseRef = doc(db, 'artist_showcases', user.uid);
          const showcaseSnap = await getDoc(showcaseRef);
          if (showcaseSnap.exists()) {
            await updateDoc(showcaseRef, {
              fullName: cleanFullName,
              gender: editGender,
              city: cleanCity,
              heightCm: parsedHeight.heightCm,
              heightFeet: parsedHeight.heightFeet,
              categories: cleanCategories,
              skills: cleanSkills,
              updatedAt: serverTimestamp(),
            });
          }
        } catch {
          // Showcase sync best-effort
        }
      }

      // Apply saved changes optimistically before releasing dirty guard so UI never flickers blank
      setArtist((prev) =>
        prev
          ? {
              ...prev,
              fullName: cleanFullName,
              gender: editGender,
              city: cleanCity,
              area: cleanArea,
              age: safeAge,
              isMinor: editIsMinor,
              heightCm: parsedHeight.heightCm,
              heightFeet: parsedHeight.heightFeet,
              weightKg: Math.round(weightNum),
              complexion: cleanComplexion,
              eyeColor: cleanEyeColor,
              build: cleanBuild,
              hair: cleanHair,
              categories: cleanCategories,
              dialogueType: editDialogueType,
              experienceYears: cleanExpYears,
              skills: cleanSkills,
              languages: cleanLanguages,
              photoUrl: safePhoto,
              socialInstagram: cleanInstagram,
              socialTiktok: cleanTiktok,
              socialFacebook: cleanFacebook,
              socialYoutube: cleanYoutube,
              bio: cleanBio,
            }
          : prev
      );
      setPii((prev) =>
        prev
          ? { ...prev, ...resolvedPiiPatch }
          : {
              uid: user.uid,
              fatherOrHusbandName: cleanFatherName,
              email: user.email || 'artist@bkta.local',
              mobile1: cleanMobile2 || '03000000000',
              mobile1Whatsapp: true,
              ...resolvedPiiPatch,
            }
      );

      setProfileDirty(false);
      setProfileEditorOpen(false);
      setProfileSaveMsg(
        'Full Artist Profile, headshot photo and measurements saved & synced successfully.'
      );
    } catch (error) {
      let friendly = 'Unable to save profile right now. Please check your entries and try again.';
      if (error instanceof Error) {
        try {
          const parsed = JSON.parse(error.message) as { error?: string };
          friendly = parsed.error || error.message;
        } catch {
          friendly = error.message;
        }
      }
      setProfileSaveError(friendly);
    } finally {
      setProfileSaveBusy(false);
    }
  }

  function handleTestimonialVideoFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setTestNotice(null);
    if (file.size > 310 * 1024) {
      setTestNotice({
        type: 'err',
        text: 'Direct video upload must be under 300 KB. For longer clips, paste a YouTube, Vimeo, Google Drive or MP4 video URL instead.',
      });
      e.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string' && reader.result.length <= 448000) {
        setTestVideoUrl(reader.result);
        setTestNotice({ type: 'ok', text: `Loaded video clip (${Math.round(file.size / 1024)} KB).` });
      } else {
        setTestNotice({
          type: 'err',
          text: 'Encoded video exceeds limit. Paste a shareable video link (YouTube / Drive / MP4 URL).',
        });
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  }

  async function handleSubmitTestimonial(e: FormEvent) {
    e.preventDefault();
    if (!artist) return;
    setTestNotice(null);
    if (testQuote.trim().length < 4) {
      setTestNotice({ type: 'err', text: 'Please enter a testimonial quote (minimum 4 characters).' });
      return;
    }
    if (testVideoUrl.trim().length < 5) {
      setTestNotice({
        type: 'err',
        text: 'Please paste your testimonial video URL or upload a short clip (< 300 KB).',
      });
      return;
    }
    setTestBusy(true);
    try {
      await addDoc(collection(db, 'video_testimonials'), {
        artistId: user.uid,
        artistUid: user.uid,
        artistCode: artist.artistCode,
        artistName: safeTruncate(artist.fullName, 120),
        city: safeTruncate(artist.city || 'Karachi', 80),
        roleTitle: safeTruncate(testRoleTitle.trim() || artist.categories[0] || 'Verified BKTA Artist', 100),
        quote: safeTruncate(testQuote.trim(), 500),
        videoUrl: testVideoUrl.trim().slice(0, 449000),
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setTestRoleTitle('');
      setTestQuote('');
      setTestVideoUrl('');
      setTestNotice({
        type: 'ok',
        text: 'Thank you! Your video testimonial has been submitted for Admin approval before appearing on the home page.',
      });
    } catch (err) {
      setTestNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to submit testimonial.',
      });
    } finally {
      setTestBusy(false);
    }
  }

  async function handleSubmitAppRating(e: FormEvent) {
    e.preventDefault();
    if (!artist) return;
    setRateNotice(null);
    setRateBusy(true);
    try {
      const ratingRef = doc(db, 'app_ratings', user.uid);
      const existingSnap = await getDoc(ratingRef);
      const isStandalone =
        typeof window !== 'undefined' &&
        (window.matchMedia('(display-mode: standalone)').matches ||
          (window.navigator as Navigator & { standalone?: boolean }).standalone === true);
      const platform: 'web' | 'pwa' = isStandalone ? 'pwa' : 'web';

      const payloadBase = {
        artistId: user.uid,
        artistCode: artist.artistCode,
        reviewerName: safeTruncate(artist.fullName, 120),
        stars: Math.min(5, Math.max(1, Number(rateStars) || 5)),
        feedback: safeTruncate(rateFeedback.trim(), 600),
        pointsAwarded: APP_RATING_BONUS_POINTS,
        platform,
        updatedAt: serverTimestamp(),
      };

      if (existingSnap.exists()) {
        await updateDoc(ratingRef, payloadBase);
      } else {
        await setDoc(ratingRef, {
          uid: user.uid,
          ...payloadBase,
          createdAt: serverTimestamp(),
        });
      }

      await updateDoc(doc(db, 'artists', user.uid), {
        appRated: true,
        appRatingScore: payloadBase.stars,
        appRatingPoints: APP_RATING_BONUS_POINTS,
        updatedAt: serverTimestamp(),
      });

      try {
        localStorage.setItem(`bkta_app_rated_${user.uid}`, '1');
      } catch {
        // Ignore storage restrictions
      }

      setArtist((prev) =>
        prev
          ? {
              ...prev,
              appRated: true,
              appRatingScore: payloadBase.stars,
              appRatingPoints: APP_RATING_BONUS_POINTS,
            }
          : prev
      );
      setMyAppRating({
        uid: user.uid,
        artistId: user.uid,
        artistCode: artist.artistCode,
        reviewerName: artist.fullName,
        stars: payloadBase.stars,
        feedback: payloadBase.feedback,
        pointsAwarded: APP_RATING_BONUS_POINTS,
        platform,
      });
      onAppRated?.();
      setRateNotice({
        type: 'ok',
        text: `Thank you for rating the BKTA App! +${APP_RATING_BONUS_POINTS} Bonus Profile Points are credited to your profile.`,
      });
    } catch (err) {
      setRateNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save app rating.',
      });
    } finally {
      setRateBusy(false);
    }
  }

  const unreadNotifCount = notifications.filter((n) => !n.read).length;

  return (
    <section className="max-w-6xl mx-auto px-4 sm:px-5 py-8 sm:py-10 space-y-6 sm:space-y-8">
      {/* Header Bar */}
      <div className="no-print flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#D4AF37]/20 pb-5">
        <div>
          <p className="text-xs uppercase tracking-[0.2em] text-[#D4AF37] font-semibold">
            Artist Portal · Real-Time Sync with Android App
          </p>
          <h2 className="font-display text-3xl sm:text-4xl font-bold text-[#F3E5AB] break-words">
            {artist.fullName}
          </h2>
          <p className="text-xs font-mono text-[#A8A6B3] mt-1">
            {artist.artistCode} · {artist.experienceTier} · {artist.growthTier} · Profile Strength{' '}
            {profileStrength}%
          </p>
        </div>
        <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-3">
          <button
            type="button"
            onClick={toggleAvailability}
            className={`min-h-[44px] px-4 py-2 text-xs font-semibold border cursor-pointer ${
              artist.available
                ? 'border-emerald-500/60 bg-emerald-950/40 text-emerald-300'
                : 'border-[#E11D48]/60 bg-[#E11D48]/15 text-rose-200'
            }`}
          >
            {artist.available ? 'Status: Available for Shoots' : 'Status: Marked Busy'}
          </button>
          <button
            type="button"
            disabled={!isVerified || !profileComplete || (!publicVerif?.certificateIssued && hasPendingCertTx)}
            onClick={() => {
              if (publicVerif?.certificateIssued) {
                setShowCertificateModal(true);
              } else {
                setCertCheckoutOpen(true);
              }
            }}
            className="min-h-[44px] inline-flex items-center justify-center gap-2 bkta-gold-gradient text-[#070709] font-bold px-4 py-2 text-xs cursor-pointer hover:brightness-110 disabled:opacity-45 disabled:cursor-not-allowed"
          >
            {isVerified && profileComplete ? <Award className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
            {!profileComplete
              ? 'Complete Profile to Unlock Certificate'
              : publicVerif?.certificateIssued
                ? 'View Experience Certificate'
                : hasPendingCertTx
                  ? 'Certificate Payment Pending'
                  : 'Get Experience Certificate (PKR 300)'}
          </button>
          <button
            type="button"
            onClick={() => setShowAndroidAppPanel((prev) => !prev)}
            className={`min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold border cursor-pointer ${
              showAndroidAppPanel
                ? 'bkta-gold-gradient text-[#070709] border-[#D4AF37] font-bold'
                : 'border-[#D4AF37]/45 bg-[#111116] text-[#F3E5AB] hover:border-[#D4AF37]'
            }`}
          >
            <Smartphone className="w-4 h-4" />
            {showAndroidAppPanel ? 'Hide Android App' : 'My Android App'}
          </button>
        </div>
      </div>

      {showAndroidAppPanel && (
        <div className="no-print">
          <AndroidAppCompanionPanel
            defaultPreviewHash="#portal/artist"
            portalLabel="Artist Mobile App"
            isAdminOrStaff={isAdmin}
          />
        </div>
      )}

      {certNotice && (
        <div className="no-print border border-[#D4AF37]/60 bg-[#D4AF37]/10 px-4 py-3 text-xs text-[#F3E5AB]">
          {certNotice}
        </div>
      )}

      {!profileComplete && (
        <div className="no-print border-2 border-amber-500/70 bg-amber-950/35 px-4 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="space-y-1">
            <div className="font-bold text-amber-200 flex items-center gap-2 text-sm">
              <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
              Complete Your Artist Profile to Proceed
            </div>
            <p className="text-amber-100/85">
              Missing mandatory details:{' '}
              <strong className="text-[#F7F3E8]">{missingProfileFields.join(', ')}</strong>. Please
              complete the profile form below to unlock casting call acceptances, official ID card
              download, Experience Certificate and Producers&apos; Directory visibility.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setProfileEditorOpen(true);
              document
                .getElementById('artist-profile-completion-section')
                ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
            className="min-h-[40px] shrink-0 bkta-gold-gradient text-[#070709] font-bold px-4 py-2 text-xs cursor-pointer hover:brightness-110"
          >
            Complete Profile Now
          </button>
        </div>
      )}

      {profileSaveMsg && (
        <div className="no-print border border-emerald-500/60 bg-emerald-950/40 px-4 py-3 text-xs text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{profileSaveMsg}</span>
        </div>
      )}

      {/* Quick Stats Widgets */}
      <div className="no-print grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {/* 1. Audition / Shoot Countdown */}
        <div className="bkta-glass border border-[#D4AF37]/25 border-t-2 border-t-[#D4AF37] p-4 space-y-2">
          <div className="flex items-center justify-between gap-2 text-xs text-[#A8A6B3]">
            <span>{auditionCountdown.label}</span>
            <Clock className="w-4 h-4 text-[#D4AF37] shrink-0" />
          </div>
          <div
            className={`font-display text-2xl font-bold tabular-nums ${
              auditionCountdown.tone === 'green' ? 'text-emerald-400' : 'text-[#F3E5AB]'
            }`}
          >
            {auditionCountdown.headline}
          </div>
          <div className="text-[11px] text-[#A8A6B3] truncate">{auditionCountdown.subline}</div>
        </div>

        {/* 2. Registration & Verification Progress */}
        <div className="bkta-glass border border-[#D4AF37]/25 border-t-2 border-t-[#D4AF37] p-4 space-y-2">
          <div className="flex items-center justify-between gap-2 text-xs text-[#A8A6B3]">
            <span>Registration &amp; Verification</span>
            <span className="font-mono font-bold text-[#F3E5AB] tabular-nums">
              {verificationProgress.pct}%
            </span>
          </div>
          <div
            className={`text-sm font-bold truncate ${
              verificationProgress.tone === 'green'
                ? 'text-emerald-400'
                : verificationProgress.tone === 'rose'
                  ? 'text-rose-300'
                  : 'text-[#F3E5AB]'
            }`}
          >
            {verificationProgress.statusText}
          </div>
          <div className="h-1.5 w-full bg-[#070709] overflow-hidden">
            <div
              className={`h-full transition-all duration-200 ${
                verificationProgress.tone === 'green' ? 'bg-emerald-500' : 'bg-[#D4AF37]'
              }`}
              style={{ width: `${verificationProgress.pct}%` }}
            />
          </div>
          <div className="flex items-center justify-between gap-1 text-[10px] font-mono pt-0.5">
            {verificationProgress.steps.map((step) => (
              <span
                key={step.label}
                className={`inline-flex items-center gap-0.5 ${
                  step.done ? 'text-emerald-400 font-semibold' : 'text-[#A8A6B3]/70'
                }`}
              >
                {step.done && <CheckCircle2 className="w-2.5 h-2.5 shrink-0" />}
                {step.label}
              </span>
            ))}
          </div>
        </div>

        {/* 3. Profile Strength & Agency Standing */}
        <div className="bkta-glass border border-[#D4AF37]/25 border-t-2 border-t-[#D4AF37] p-4 space-y-2">
          <div className="flex items-center justify-between gap-2 text-xs text-[#A8A6B3]">
            <span>Profile Completeness</span>
            <span className="font-mono text-[#F3E5AB] tabular-nums inline-flex items-center gap-1">
              <Star className="w-3.5 h-3.5 fill-[#D4AF37] text-[#D4AF37]" />
              {positiveStandingLabel}
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <div className="font-display text-2xl font-bold text-[#F7F3E8] tabular-nums">
              {profileStrength}%
            </div>
            {(artist.appRated || myAppRating || (artist.appRatingPoints || 0) > 0) && (
              <span className="font-mono text-[11px] font-bold text-emerald-400">
                +{Math.min(APP_RATING_BONUS_POINTS, artist.appRatingPoints || APP_RATING_BONUS_POINTS)} App Bonus Pts
              </span>
            )}
          </div>
          <div className="h-1.5 w-full bg-[#070709] overflow-hidden">
            <div
              className="h-full bkta-gold-gradient transition-all duration-200"
              style={{ width: `${Math.min(100, Math.max(0, profileStrength))}%` }}
            />
          </div>
          <div className="text-[11px] text-[#A8A6B3] truncate">
            {artist.experienceTier} · {artist.growthTier} · {artist.shootsCompleted} shoots
          </div>
        </div>

        {/* 4. Active Offers & Shoot Readiness */}
        <div className="bkta-glass border border-[#D4AF37]/25 border-t-2 border-t-[#D4AF37] p-4 flex flex-col justify-between space-y-2">
          <div className="flex items-center justify-between gap-2 text-xs text-[#A8A6B3]">
            <span>Casting Queue</span>
            <span
              className={`font-mono text-[11px] font-semibold ${
                artist.available ? 'text-emerald-400' : 'text-rose-300'
              }`}
            >
              {artist.available ? 'Available' : 'Busy'}
            </span>
          </div>
          <div className="font-display text-2xl font-bold text-[#F7F3E8] tabular-nums">
            {pendingOffers.length > 0
              ? `${pendingOffers.length} Pending Offer${pendingOffers.length > 1 ? 's' : ''}`
              : `${confirmedOrPast.length} Confirmed`}
          </div>
          {pendingOffers.length > 0 ? (
            <button
              type="button"
              onClick={() =>
                document
                  .getElementById('pending-offers-section')
                  ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
              }
              className="text-left text-[11px] font-semibold text-[#F3E5AB] hover:underline cursor-pointer"
            >
              Review New Casting Call &rarr;
            </button>
          ) : (
            <button
              type="button"
              onClick={toggleAvailability}
              className="text-left text-[11px] font-semibold text-[#A8A6B3] hover:text-[#F3E5AB] cursor-pointer"
            >
              {artist.available ? 'Switch to Busy Mode' : 'Set Available for Calls'}
            </button>
          )}
        </div>
      </div>

      {/* Referral Wallet & Invite Card (BKTA ID = Referral Code + PKR 100 Commission) */}
      <div className="no-print bkta-glass border border-[#D4AF37]/40 p-5 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
        <div className="lg:col-span-7 space-y-2">
          <div className="text-[11px] uppercase tracking-[0.2em] text-[#D4AF37] font-semibold inline-flex items-center gap-1.5">
            <Gift className="w-4 h-4" /> BKTA Referral Program · Earn {formatPkr(BKTA_AGENCY_INFO.referralCommissionPkr)} Per Verified Talent
          </div>
          <h3 className="font-display text-2xl font-bold text-[#F7F3E8]">
            Your BKTA ID Is Your Referral Code:{' '}
            <span className="font-mono text-[#F3E5AB]">{artist.artistCode}</span>
          </h3>
          <p className="text-xs text-[#A8A6B3] leading-relaxed">
            Share your Referral Code or registration invite link with aspiring actors and models.
            Once their registration payment is confirmed by Accounts Desk,{' '}
            <strong className="text-[#F3E5AB]">PKR 100</strong> is approved for your BKTA ledger.
          </p>
          <div className="flex flex-wrap gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => void handleCopyReferral('code')}
              className="min-h-[38px] inline-flex items-center gap-1.5 bkta-gold-gradient text-[#070709] font-bold px-4 py-2 text-xs cursor-pointer hover:brightness-110"
            >
              {copiedRefState === 'code' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedRefState === 'code' ? 'Referral Code Copied' : `Copy Code (${artist.artistCode})`}
            </button>
            <button
              type="button"
              onClick={() => void handleCopyReferral('link')}
              className="min-h-[38px] inline-flex items-center gap-1.5 border border-[#D4AF37]/50 text-[#F3E5AB] px-4 py-2 text-xs font-semibold cursor-pointer hover:bg-[#D4AF37]/10"
            >
              {copiedRefState === 'link' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Share2 className="w-3.5 h-3.5" />}
              {copiedRefState === 'link' ? 'Invite Link Copied' : 'Copy Referral Registration Link'}
            </button>
          </div>
        </div>

        <div className="lg:col-span-5 grid grid-cols-2 gap-3">
          <div className="bg-[#070709] border border-[#D4AF37]/25 p-4">
            <div className="text-[11px] text-[#A8A6B3]">Verified Referrals</div>
            <div className="font-display text-3xl font-bold text-[#F7F3E8] tabular-nums mt-1">
              {artist.referredCount || 0}
            </div>
            <div className="text-[10px] text-[#A8A6B3] mt-0.5">Paid artists referred</div>
          </div>
          <div className="bg-[#070709] border border-[#D4AF37]/25 p-4">
            <div className="text-[11px] text-[#A8A6B3]">Referral Commission</div>
            <div className="font-display text-3xl font-bold text-emerald-400 tabular-nums mt-1">
              {formatPkr(artist.referralEarningsPkr || 0)}
            </div>
            <div className="text-[10px] text-[#A8A6B3] mt-0.5">Credited to ledger</div>
          </div>
        </div>
      </div>

      {/* Section: Post-Login Full Artist Profile Editor & Completion Gate */}
      <div
        id="artist-profile-completion-section"
        className="no-print bkta-glass border border-[#D4AF37]/35 border-t-2 border-t-[#D4AF37] p-5 sm:p-6 space-y-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-[11px] uppercase tracking-[0.2em] text-[#D4AF37] font-semibold">
              {profileComplete ? 'Complete Portfolio Profile' : 'Step 2 Required · Finish Your Profile'}
            </p>
            <h3 className="font-display text-2xl font-bold text-[#F7F3E8] flex items-center gap-2">
              <UserCheck className="w-5 h-5 text-[#D4AF37]" />
              Artist Headshot, Measurements &amp; Casting Details
            </h3>
            <p className="text-xs text-[#A8A6B3] mt-0.5">
              {profileComplete
                ? 'All mandatory fields are completed. Keep your physical stats, skills, headshot and bio up to date.'
                : 'Quick registration captured your core ID fields. Complete these casting details once to unlock full portal features.'}
            </p>
          </div>
          {profileComplete && (
            <button
              type="button"
              onClick={() => setProfileEditorOpen((prev) => !prev)}
              className="min-h-[40px] px-4 py-2 text-xs font-semibold border border-[#D4AF37] text-[#F3E5AB] hover:bg-[#D4AF37]/10 cursor-pointer shrink-0"
            >
              {profileEditorOpen ? 'Hide Profile Editor' : 'Edit Full Profile Details'}
            </button>
          )}
        </div>

        {profileSaveMsg && (
          <div className="border border-emerald-500/60 bg-emerald-950/40 p-3 text-xs text-emerald-200 flex items-center justify-between gap-2">
            <span>{profileSaveMsg}</span>
            <button
              type="button"
              onClick={() => setProfileSaveMsg(null)}
              className="text-emerald-300 underline cursor-pointer shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {!showProfileForm && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 border-t border-[#D4AF37]/20 pt-5 text-xs">
            <div className="lg:col-span-3 flex items-center gap-3 bg-[#070709] border border-[#D4AF37]/25 p-3">
              <div className="w-16 h-20 bg-[#111116] border border-[#D4AF37]/25 overflow-hidden shrink-0 flex items-center justify-center">
                {artist.photoUrl ? (
                  <img
                    src={artist.photoUrl}
                    alt={artist.fullName}
                    className="w-full h-full object-cover object-top"
                  />
                ) : (
                  <span className="text-[10px] text-[#A8A6B3] text-center px-1">No Photo</span>
                )}
              </div>
              <div className="min-w-0 space-y-1">
                <div className="font-semibold text-[#F7F3E8] truncate">{artist.fullName}</div>
                <div className="text-[#A8A6B3] truncate">
                  {pii?.fatherOrHusbandName || 'Father/Husband Saved'}
                </div>
                <div className="font-mono text-[11px] text-[#F3E5AB]">
                  {formatHeightDisplay(artist.heightFeet, artist.heightCm) || 'Height Saved'} ·{' '}
                  {artist.weightKg ? `${artist.weightKg} kg` : 'Weight Saved'}
                </div>
              </div>
            </div>
            <div className="lg:col-span-9 grid grid-cols-1 sm:grid-cols-3 gap-3 bg-[#070709] border border-[#D4AF37]/25 p-4">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-[#A8A6B3]">Location &amp; Address</div>
                <div className="text-[#F7F3E8] font-medium mt-1">
                  {artist.city}
                  {artist.area ? ` (${artist.area})` : ''}
                </div>
                <div className="text-[#A8A6B3] mt-0.5 line-clamp-2">
                  {pii?.residentialAddress || 'Saved in private registry'}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-[#A8A6B3]">Categories &amp; Skills</div>
                <div className="text-[#F7F3E8] mt-1">{artist.categories.join(', ')}</div>
                <div className="text-[#A8A6B3] mt-0.5 line-clamp-2">
                  {artist.skills.join(', ') || 'Drama Acting'} · {artist.languages.join(', ')}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-[#A8A6B3]">Bio &amp; Verification</div>
                <div className="text-[#F7F3E8] mt-1 line-clamp-2">{artist.bio || 'Saved'}</div>
                <div className="text-[11px] text-emerald-400 mt-1">
                  CNIC: {pii?.cnic || pii?.maskedCnic || 'Verified on Registry'}
                </div>
              </div>
            </div>
          </div>
        )}

        {showProfileForm && (
          <form onSubmit={handleSaveFullProfile} className="space-y-5 border-t border-[#D4AF37]/20 pt-5">
            {profileSaveError && (
              <div className="border border-[#E11D48]/60 bg-[#E11D48]/10 p-3 text-xs text-rose-200">
                {profileSaveError}
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Headshot Photo Uploader */}
              <div className="lg:col-span-3 bg-[#070709] border border-[#D4AF37]/25 p-4 space-y-3">
                <div className="text-xs font-semibold text-[#F7F3E8]">
                  Portrait Headshot Photo *
                </div>
                <div className="aspect-[3/4] max-h-56 w-full bg-[#111116] border border-[#D4AF37]/25 overflow-hidden flex items-center justify-center">
                  {editPhotoUrl ? (
                    <img
                      src={editPhotoUrl}
                      alt={artist.fullName}
                      className="w-full h-full object-cover object-top"
                    />
                  ) : (
                    <span className="text-xs text-[#A8A6B3] px-3 text-center">
                      Upload Clear Front Headshot
                    </span>
                  )}
                </div>
                <label className="w-full min-h-[40px] inline-flex items-center justify-center gap-2 border border-[#D4AF37] text-[#F3E5AB] px-3 py-2 text-xs font-semibold cursor-pointer hover:bg-[#D4AF37]/10">
                  <Camera className="w-3.5 h-3.5" />
                  {busyPhotoUpload ? 'Processing...' : editPhotoUrl ? 'Replace Photo' : 'Upload Photo *'}
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleProfilePhotoChange}
                    className="sr-only"
                  />
                </label>
              </div>

              {/* Measurements & Identity Stats */}
              <div className="lg:col-span-9 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                <label className="block text-[#A8A6B3]">
                  Full Name (Editable) *
                  <input
                    required
                    value={editFullName}
                    onChange={(e) => {
                      setProfileDirty(true);
                      setEditFullName(e.target.value);
                    }}
                    maxLength={MAX_LENGTHS.fullName}
                    placeholder="Your Full Legal Name"
                    className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-[#F7F3E8]"
                  />
                </label>
                <label className="block text-[#A8A6B3]">
                  Father / Husband Name (Editable) *
                  <input
                    required
                    value={editFatherName}
                    onChange={(e) => {
                      setProfileDirty(true);
                      setEditFatherName(e.target.value);
                    }}
                    maxLength={MAX_LENGTHS.fullName}
                    placeholder="Father or Husband Name"
                    className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-[#F7F3E8]"
                  />
                </label>
                <label className="block text-[#A8A6B3]">
                  Gender *
                  <select
                    value={editGender}
                    onChange={(e) => {
                      setProfileDirty(true);
                      setEditGender(e.target.value as GenderType);
                    }}
                    className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-[#F7F3E8]"
                  >
                    <option value="Male">Male</option>
                    <option value="Female">Female</option>
                    <option value="Other">Other</option>
                  </select>
                </label>
                <div className="block text-[#A8A6B3] sm:col-span-2 lg:col-span-3">
                  <span className="inline-flex items-center gap-1.5 text-[#D4AF37] font-semibold">
                    <Lock className="w-3.5 h-3.5" /> CNIC (Locked)
                  </span>
                  <div className="mt-1 w-full bg-[#070709]/80 border border-[#D4AF37]/25 px-3 py-2 font-mono text-[#F3E5AB]">
                    <span>{pii?.cnic || pii?.maskedCnic || 'Verified on Registry'}</span>
                  </div>
                </div>
                <label className="block text-[#A8A6B3]">
                  Date of Birth * (Age: {computedEditAge} yrs)
                  <input
                    required
                    type="date"
                    value={editDob}
                    onChange={(e) => {
                      setProfileDirty(true);
                      setEditDob(e.target.value);
                    }}
                    className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-[#F7F3E8]"
                  />
                </label>
                <label className="block text-[#A8A6B3]">
                  Height (Feet) *
                  <input
                    required
                    type="text"
                    inputMode="decimal"
                    value={editHeightFeet}
                    onChange={(e) => {
                      setProfileDirty(true);
                      setEditHeightFeet(e.target.value);
                    }}
                    placeholder="e.g. 5.7"
                    maxLength={10}
                    className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 font-mono text-[#F7F3E8]"
                  />
                </label>
                <label className="block text-[#A8A6B3]">
                  Weight (kg) *
                  <input
                    required
                    type="number"
                    min={5}
                    max={250}
                    value={editWeightKg}
                    onChange={(e) => {
                      setProfileDirty(true);
                      setEditWeightKg(e.target.value === '' ? '' : Number(e.target.value));
                    }}
                    placeholder="e.g. 64"
                    className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 font-mono text-[#F7F3E8]"
                  />
                </label>
                <label className="block text-[#A8A6B3]">
                  Dialogue Capability *
                  <select
                    value={editDialogueType}
                    onChange={(e) => {
                      setProfileDirty(true);
                      setEditDialogueType(e.target.value as DialogueType);
                    }}
                    className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-[#F7F3E8]"
                  >
                    <option value="Talky">Talky (Dialogue Artist)</option>
                    <option value="Mute">Mute / Silent Role</option>
                    <option value="Both">Both Talky &amp; Mute</option>
                  </select>
                </label>
                <label className="block text-[#A8A6B3]">
                  Experience (Years)
                  <input
                    type="number"
                    min={0}
                    max={80}
                    value={editExperienceYears}
                    onChange={(e) => {
                      setProfileDirty(true);
                      setEditExperienceYears(Number(e.target.value));
                    }}
                    className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 font-mono text-[#F7F3E8]"
                  />
                </label>
                <label className="block text-[#A8A6B3]">
                  City
                  <select
                    value={editCity}
                    onChange={(e) => {
                      setProfileDirty(true);
                      setEditCity(e.target.value);
                    }}
                    className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-[#F7F3E8]"
                  >
                    {PAKISTAN_CITIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-[#A8A6B3]">
                  {editCity === 'Karachi' ? 'Karachi Neighborhood / Area' : 'Locality / Area'}
                  {editCity === 'Karachi' ? (
                    <select
                      value={editArea}
                      onChange={(e) => {
                        setProfileDirty(true);
                        setEditArea(e.target.value);
                      }}
                      className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-[#F7F3E8]"
                    >
                      <option value="">Select Area (Optional)</option>
                      {KARACHI_AREA_OPTIONS.map((a) => (
                        <option key={a} value={a}>
                          {a}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      value={editArea}
                      onChange={(e) => {
                        setProfileDirty(true);
                        setEditArea(e.target.value);
                      }}
                      placeholder="Sector / Area"
                      maxLength={80}
                      className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-[#F7F3E8]"
                    />
                  )}
                </label>
                <label className="block text-[#A8A6B3]">
                  Complexion
                  <input
                    value={editComplexion}
                    onChange={(e) => {
                      setProfileDirty(true);
                      setEditComplexion(e.target.value);
                    }}
                    placeholder="Fair / Wheatish / Medium"
                    maxLength={MAX_LENGTHS.complexion}
                    className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-[#F7F3E8]"
                  />
                </label>
                <label className="block text-[#A8A6B3]">
                  Eye Color
                  <input
                    value={editEyeColor}
                    onChange={(e) => {
                      setProfileDirty(true);
                      setEditEyeColor(e.target.value);
                    }}
                    placeholder="Brown / Hazel / Black"
                    maxLength={MAX_LENGTHS.eyeColor}
                    className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-[#F7F3E8]"
                  />
                </label>
                <label className="block text-[#A8A6B3]">
                  Body Build &amp; Hair
                  <div className="mt-1 grid grid-cols-2 gap-2">
                    <input
                      value={editBuild}
                      onChange={(e) => {
                        setProfileDirty(true);
                        setEditBuild(e.target.value);
                      }}
                      placeholder="Athletic"
                      maxLength={MAX_LENGTHS.build}
                      className="bg-[#070709] border border-[#D4AF37]/30 px-2.5 py-2 text-[#F7F3E8]"
                    />
                    <input
                      value={editHair}
                      onChange={(e) => {
                        setProfileDirty(true);
                        setEditHair(e.target.value);
                      }}
                      placeholder="Black"
                      maxLength={MAX_LENGTHS.hair}
                      className="bg-[#070709] border border-[#D4AF37]/30 px-2.5 py-2 text-[#F7F3E8]"
                    />
                  </div>
                </label>
                <label className="block text-[#A8A6B3] sm:col-span-2">
                  Residential Address *
                  <input
                    required
                    value={editResidentialAddress}
                    onChange={(e) => {
                      setProfileDirty(true);
                      setEditResidentialAddress(e.target.value);
                    }}
                    placeholder="House / Flat, Street, Sector / Block, City"
                    maxLength={MAX_LENGTHS.residentialAddress}
                    className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-[#F7F3E8]"
                  />
                </label>
                <label className="block text-[#A8A6B3]">
                  Postal Code &amp; Alternate Phone
                  <div className="mt-1 grid grid-cols-2 gap-2">
                    <input
                      value={editPostalCode}
                      onChange={(e) => {
                        setProfileDirty(true);
                        setEditPostalCode(e.target.value);
                      }}
                      placeholder="75300"
                      maxLength={20}
                      className="bg-[#070709] border border-[#D4AF37]/30 px-2.5 py-2 font-mono text-[#F7F3E8]"
                    />
                    <input
                      value={editMobile2}
                      onChange={(e) => {
                        setProfileDirty(true);
                        setEditMobile2(e.target.value);
                      }}
                      placeholder="03XXXXXXXXX"
                      maxLength={24}
                      className="bg-[#070709] border border-[#D4AF37]/30 px-2.5 py-2 font-mono text-[#F7F3E8]"
                    />
                  </div>
                </label>
              </div>
            </div>

            {editIsMinor && (
              <div className="bg-[#070709] border border-amber-500/40 p-4 space-y-3 text-xs">
                <div className="font-semibold text-amber-200">
                  Minor / Child Artist Guardian Compliance (Age &lt; 18) *
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="block text-[#A8A6B3]">
                    Guardian Full Name *
                    <input
                      required
                      value={editGuardianName}
                      onChange={(e) => {
                        setProfileDirty(true);
                        setEditGuardianName(e.target.value);
                      }}
                      maxLength={120}
                      className="mt-1 w-full bg-[#111116] border border-[#D4AF37]/30 px-3 py-2 text-[#F7F3E8]"
                    />
                  </label>
                  <label className="block text-[#A8A6B3]">
                    Guardian CNIC (XXXXX-XXXXXXX-X) *
                    <input
                      required
                      value={editGuardianCnic}
                      onChange={(e) => {
                        setProfileDirty(true);
                        setEditGuardianCnic(formatCnicInput(e.target.value));
                      }}
                      maxLength={15}
                      placeholder="42101-1234567-1"
                      className="mt-1 w-full bg-[#111116] border border-[#D4AF37]/30 px-3 py-2 font-mono text-[#F7F3E8]"
                    />
                  </label>
                  <label className="block text-[#A8A6B3]">
                    Child B-Form Number
                    <input
                      value={editChildBForm}
                      onChange={(e) => {
                        setProfileDirty(true);
                        setEditChildBForm(e.target.value);
                      }}
                      maxLength={30}
                      className="mt-1 w-full bg-[#111116] border border-[#D4AF37]/30 px-3 py-2 font-mono text-[#F7F3E8]"
                    />
                  </label>
                </div>
                <label className="inline-flex items-center gap-2 text-[#F7F3E8] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editGuardianConsent}
                    onChange={(e) => {
                      setProfileDirty(true);
                      setEditGuardianConsent(e.target.checked);
                    }}
                    className="accent-[#D4AF37] w-4 h-4"
                  />
                  Parent / Legal Guardian consents to supervised BKTA shoots &amp; on-set safety policy.
                </label>
              </div>
            )}

            {/* Categories, Skills & Languages Multi-Select */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
              <div className="bg-[#070709] border border-[#D4AF37]/20 p-3.5 space-y-2">
                <div className="font-semibold text-[#D4AF37]">Categories *</div>
                <div className="flex flex-wrap gap-1.5">
                  {activeCategories.map((cat) => {
                    const active = editCategories.includes(cat);
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => toggleListSelection(editCategories, setEditCategories, cat)}
                        className={`px-2 py-1 text-[11px] border cursor-pointer ${
                          active
                            ? 'bkta-gold-gradient text-[#070709] border-[#D4AF37] font-bold'
                            : 'bg-[#111116] text-[#A8A6B3] border-[#D4AF37]/25'
                        }`}
                      >
                        {cat}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="bg-[#070709] border border-[#D4AF37]/20 p-3.5 space-y-2">
                <div className="font-semibold text-[#D4AF37]">Skills &amp; Talents</div>
                <div className="flex flex-wrap gap-1.5">
                  {activeSkills.map((skill) => {
                    const active = editSkills.includes(skill);
                    return (
                      <button
                        key={skill}
                        type="button"
                        onClick={() => toggleListSelection(editSkills, setEditSkills, skill)}
                        className={`px-2 py-1 text-[11px] border cursor-pointer ${
                          active
                            ? 'bkta-gold-gradient text-[#070709] border-[#D4AF37] font-bold'
                            : 'bg-[#111116] text-[#A8A6B3] border-[#D4AF37]/25'
                        }`}
                      >
                        {skill}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="bg-[#070709] border border-[#D4AF37]/20 p-3.5 space-y-2">
                <div className="font-semibold text-[#D4AF37]">Languages Spoken</div>
                <div className="flex flex-wrap gap-1.5">
                  {COMMON_LANGUAGES.map((lang) => {
                    const active = editLanguages.includes(lang);
                    return (
                      <button
                        key={lang}
                        type="button"
                        onClick={() => toggleListSelection(editLanguages, setEditLanguages, lang)}
                        className={`px-2 py-1 text-[11px] border cursor-pointer ${
                          active
                            ? 'bkta-gold-gradient text-[#070709] border-[#D4AF37] font-bold'
                            : 'bg-[#111116] text-[#A8A6B3] border-[#D4AF37]/25'
                        }`}
                      >
                        {lang}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Bio & Social Links */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
              <label className="block text-[#A8A6B3]">
                Short Artistic Bio &amp; Experience Summary *
                <textarea
                  required
                  rows={3}
                  value={editBio}
                  onChange={(e) => {
                    setProfileDirty(true);
                    setEditBio(e.target.value);
                  }}
                  maxLength={MAX_LENGTHS.bio}
                  placeholder="Describe acting background, stage/screen projects, voiceover/commercial strengths..."
                  className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-[#F7F3E8]"
                />
              </label>
              <div className="grid grid-cols-2 gap-2.5">
                <label className="block text-[#A8A6B3]">
                  Instagram URL
                  <input
                    value={editInstagram}
                    onChange={(e) => {
                      setProfileDirty(true);
                      setEditInstagram(e.target.value);
                    }}
                    placeholder="https://instagram.com/..."
                    maxLength={MAX_LENGTHS.socialUrl}
                    className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-2.5 py-2 text-[#F7F3E8]"
                  />
                </label>
                <label className="block text-[#A8A6B3]">
                  YouTube Showreel URL
                  <input
                    value={editYoutube}
                    onChange={(e) => {
                      setProfileDirty(true);
                      setEditYoutube(e.target.value);
                    }}
                    placeholder="https://youtube.com/..."
                    maxLength={MAX_LENGTHS.socialUrl}
                    className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-2.5 py-2 text-[#F7F3E8]"
                  />
                </label>
                <label className="block text-[#A8A6B3]">
                  TikTok URL
                  <input
                    value={editTiktok}
                    onChange={(e) => {
                      setProfileDirty(true);
                      setEditTiktok(e.target.value);
                    }}
                    placeholder="https://tiktok.com/@..."
                    maxLength={MAX_LENGTHS.socialUrl}
                    className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-2.5 py-2 text-[#F7F3E8]"
                  />
                </label>
                <label className="block text-[#A8A6B3]">
                  Facebook URL
                  <input
                    value={editFacebook}
                    onChange={(e) => {
                      setProfileDirty(true);
                      setEditFacebook(e.target.value);
                    }}
                    placeholder="https://facebook.com/..."
                    maxLength={MAX_LENGTHS.socialUrl}
                    className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-2.5 py-2 text-[#F7F3E8]"
                  />
                </label>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={profileSaveBusy || busyPhotoUpload}
                className="min-h-[44px] inline-flex items-center gap-2 bkta-gold-gradient text-[#070709] font-bold px-6 py-2.5 text-xs cursor-pointer hover:brightness-110 disabled:opacity-55"
              >
                <Save className="w-4 h-4" />
                {profileSaveBusy ? 'Saving Profile...' : 'Save Full Artist Profile'}
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Section 1 & 2: Exact CNIC-Sized Virtual Artist ID Card (QR Upper Beside Name, No Barcode) + Audition & Verification Status */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        <div
          className={`lg:col-span-3 bkta-glass border border-[#D4AF37]/40 p-4 sm:p-6 space-y-4 ${
            hasPrintModalOpen ? 'no-print' : 'print-only-card'
          }`}
        >
          <BktaIdCard
            artistCode={artist.artistCode}
            fullName={artist.fullName}
            categories={artist.categories}
            city={artist.city}
            age={artist.age}
            gender={artist.gender}
            maskedCnic={pii?.maskedCnic}
            dialogueType={artist.dialogueType}
            experienceTier={artist.experienceTier}
            growthTier={artist.growthTier}
            rating={artist.rating}
            shootsCompleted={artist.shootsCompleted}
            verificationStatus={artist.verificationStatus}
            photoUrl={artist.photoUrl}
            finish="noir"
            showDownloadButton={isVerified && profileComplete}
          />

          <div className="no-print pt-3 border-t border-[#D4AF37]/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="space-y-0.5">
              <span className="text-[#A8A6B3] block">
                {!profileComplete
                  ? 'Complete your full artist profile above & pass office verification to unlock ID card download.'
                  : isVerified
                    ? 'Verified Artist — Official Printable & Downloadable QR ID Card unlocked.'
                    : 'View-only mode: Digital ID Print/Download unlocks after Office Verification & Audition.'}
              </span>
              <a
                href={`#verify/${encodeURIComponent(artist.artistCode)}`}
                className="inline-block font-mono text-[11px] text-[#D4AF37] hover:text-[#F3E5AB] hover:underline"
              >
                Check Live QR Verification Page &rarr;
              </a>
            </div>
            <button
              type="button"
              disabled={!isVerified || !profileComplete}
              onClick={() => setShowIdCardModal(true)}
              className="w-full sm:w-auto min-h-[42px] inline-flex items-center justify-center gap-1.5 bkta-gold-gradient text-[#070709] px-4 py-2 font-bold cursor-pointer hover:brightness-110 disabled:bg-transparent disabled:bg-none disabled:border disabled:border-[#D4AF37] disabled:text-[#F3E5AB] disabled:opacity-45 disabled:cursor-not-allowed shrink-0"
            >
              {isVerified && profileComplete ? (
                <Printer className="w-3.5 h-3.5" />
              ) : (
                <Lock className="w-3.5 h-3.5" />
              )}
              {!profileComplete
                ? 'Complete Profile to Unlock'
                : isVerified
                  ? 'Front & Back ID Studio'
                  : 'Printable ID Locked'}
            </button>
          </div>
        </div>

        {/* Verification, Skill Badges & Notifications */}
        <div className="no-print lg:col-span-2 bkta-glass border border-[#D4AF37]/25 p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-2xl font-bold text-[#F7F3E8]">
              Verification &amp; Alerts
            </h3>
            {isVerified ? (
              <ShieldCheck className="w-6 h-6 text-emerald-400" />
            ) : (
              <ShieldAlert className="w-6 h-6 text-[#F3E5AB]" />
            )}
          </div>
          <div className="bg-[#070709] border border-[#D4AF37]/25 p-4 text-xs space-y-2">
            <div className="flex justify-between items-center gap-2">
              <span className="text-[#A8A6B3]">Status</span>
              <div className="flex items-center gap-2">
                <span
                  className={`font-semibold ${isVerified ? 'text-emerald-400' : 'text-[#F3E5AB]'}`}
                >
                  {isVerified
                    ? 'Verified & Approved'
                    : 'Pending Office Verification and Audition'}
                </span>
                {isVerified && (
                  <button
                    type="button"
                    onClick={() => setShowVerifiedPopup(true)}
                    className="text-[10px] font-mono border border-[#D4AF37]/40 px-2 py-0.5 text-[#F3E5AB] hover:border-[#D4AF37] cursor-pointer"
                  >
                    Preview Alert
                  </button>
                )}
              </div>
            </div>
            <div className="flex justify-between">
              <span className="text-[#A8A6B3]">Agency Standing</span>
              <span className="font-mono font-bold text-[#F3E5AB] tabular-nums inline-flex items-center gap-1">
                <Star className="w-3.5 h-3.5 fill-[#D4AF37] text-[#D4AF37]" />
                {positiveStandingLabel}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#A8A6B3]">Casting Tier</span>
              <span className="text-[#F7F3E8] font-semibold">
                {artist.experienceTier} · {artist.growthTier}
              </span>
            </div>
            {artist.auditionDate && (
              <div className="flex justify-between">
                <span className="text-[#A8A6B3]">Audition Slot</span>
                <span className="font-mono text-[#F7F3E8]">{artist.auditionDate}</span>
              </div>
            )}
          </div>

          {(artist.performanceTags || []).length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] uppercase tracking-wider text-[#D4AF37] font-semibold inline-flex items-center gap-1.5">
                <Tag className="w-3.5 h-3.5" /> Assigned Casting Tags
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(artist.performanceTags || []).map((tg) => (
                  <span
                    key={tg}
                    className="px-2 py-0.5 text-[11px] border border-[#D4AF37]/40 bg-[#D4AF37]/10 text-[#F3E5AB]"
                  >
                    {tg}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Live Notifications & Audition Communications */}
          {(notifications.length > 0 || communications.length > 0) && (
            <div className="border-t border-[#D4AF37]/20 pt-3 space-y-2">
              <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-[#D4AF37] font-semibold">
                <span className="inline-flex items-center gap-1.5">
                  <Bell className="w-3.5 h-3.5" /> Live Notifications (
                  {notifications.length + communications.length})
                </span>
                {unreadNotifCount > 0 && (
                  <span className="px-1.5 py-0.5 bg-[#E11D48] text-white text-[10px]">
                    {unreadNotifCount} NEW
                  </span>
                )}
              </div>
              <div className="space-y-1.5 max-h-40 overflow-y-auto">
                {notifications.slice(0, 4).map((n) => (
                  <div
                    key={n.id || n.title}
                    className={`bg-[#070709] border p-2.5 text-[11px] space-y-1 ${
                      n.read ? 'border-[#D4AF37]/20' : 'border-[#D4AF37]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#F3E5AB]">{n.title}</span>
                      {!n.read && n.id && (
                        <button
                          type="button"
                          onClick={() => void markNotificationRead(n.id)}
                          className="text-[10px] text-emerald-400 hover:underline cursor-pointer"
                        >
                          Mark read
                        </button>
                      )}
                    </div>
                    <p className="text-[#A8A6B3]">{n.body}</p>
                  </div>
                ))}
                {communications.slice(0, 3).map((c) => (
                  <div
                    key={c.commRef}
                    className="bg-[#070709] border border-[#D4AF37]/20 p-2.5 text-[11px] space-y-0.5"
                  >
                    <div className="flex justify-between font-mono text-[#D4AF37]">
                      <span>
                        {c.channel} · {c.sentAtLabel}
                      </span>
                      {c.auditionDate && <span className="text-[#F3E5AB]">{c.auditionDate}</span>}
                    </div>
                    <p className="text-[#F7F3E8]">{c.messageBody}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          <p className="text-[11px] text-[#A8A6B3]">
            Safety notice: BKTA never demands payment to guarantee a role. Always verify casting
            calls inside your portal.
          </p>
        </div>
      </div>

      {/* Section 3: Pending Casting Offers */}
      {pendingOffers.length > 0 && (
        <div
          id="pending-offers-section"
          className="no-print bkta-glass border border-[#D4AF37] p-6 space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <h3 className="font-display text-2xl font-bold text-[#F3E5AB]">
              New Verified Casting Calls ({pendingOffers.length})
            </h3>
            {!profileComplete && (
              <span className="text-xs text-amber-300 font-semibold">
                Complete your full Artist Profile above before accepting offers.
              </span>
            )}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {pendingOffers.map((offer) => (
              <div
                key={offer.id}
                className="bg-[#070709] border border-[#D4AF37]/25 p-4 space-y-3 text-xs"
              >
                <div className="flex justify-between font-mono text-[#D4AF37]">
                  <span>Verified BKTA Casting</span>
                  <span>Shoot: {offer.shootDate}</span>
                </div>
                <div className="text-base font-display font-bold text-[#F7F3E8]">
                  {offer.projectTitle}
                </div>
                <div className="text-[#A8A6B3]">
                  Production: {offer.productionHouse} · Role: {offer.roleLabel || 'Cast'} ·
                  Locked Payout:{' '}
                  <span className="text-[#F3E5AB] font-mono tabular-nums">
                    {formatPkr(offer.artistRatePkr)}
                  </span>
                </div>
                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    disabled={!profileComplete || busyId === offer.id}
                    onClick={() => respondToOffer(offer, 'accepted')}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 bg-emerald-600 text-white font-bold px-3 py-2 cursor-pointer hover:bg-emerald-500 disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    {profileComplete ? (
                      <>
                        <Check className="w-3.5 h-3.5" /> Accept / OK
                      </>
                    ) : (
                      <>
                        <Lock className="w-3.5 h-3.5" /> Profile Incomplete
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={busyId === offer.id}
                    onClick={() => respondToOffer(offer, 'declined')}
                    className="inline-flex items-center justify-center gap-1.5 border border-[#E11D48]/60 text-rose-200 px-3 py-2 cursor-pointer hover:bg-[#E11D48]/15"
                  >
                    <X className="w-3.5 h-3.5" /> Decline
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Section 4: Financial & Payment Ledger KPIs */}
      <div className="no-print grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
        <div className="bkta-glass border border-[#D4AF37]/25 p-4 sm:p-5">
          <div className="text-xs text-[#A8A6B3]">Shoots Completed</div>
          <div className="font-display text-2xl sm:text-3xl font-bold text-[#F7F3E8] tabular-nums mt-1">
            {artist.shootsCompleted}
          </div>
        </div>
        <div className="bkta-glass border border-[#D4AF37]/25 p-4 sm:p-5">
          <div className="text-xs text-[#A8A6B3]">Total Work &amp; Referral Earned</div>
          <div className="font-display text-2xl sm:text-3xl font-bold text-[#F7F3E8] tabular-nums mt-1">
            {formatPkr(artist.totalEarned)}
          </div>
        </div>
        <div className="bkta-glass border border-[#D4AF37]/25 p-4 sm:p-5">
          <div className="text-xs text-[#A8A6B3]">Total Paid Out</div>
          <div className="font-display text-2xl sm:text-3xl font-bold text-emerald-400 tabular-nums mt-1">
            {formatPkr(artist.totalPaid)}
          </div>
        </div>
        <div className="bkta-glass border border-[#D4AF37]/25 p-4 sm:p-5">
          <div className="text-xs text-[#A8A6B3]">Remaining Balance Due</div>
          <div className="font-display text-2xl sm:text-3xl font-bold text-[#F3E5AB] tabular-nums mt-1">
            {formatPkr(balanceDue)}
          </div>
        </div>
      </div>

      {/* Section 5: Shooting Ledger + Payment Ledger */}
      <div className="no-print grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bkta-glass border border-[#D4AF37]/25 p-6 space-y-4">
          <h3 className="font-display text-2xl font-bold text-[#F7F3E8] flex items-center gap-2">
            <CalendarCheck className="w-5 h-5 text-[#D4AF37]" /> My Shooting Ledger
          </h3>
          {confirmedOrPast.length === 0 ? (
            <p className="text-xs text-[#A8A6B3]">
              No confirmed shoots recorded yet. Accepted casting calls and Talent Manager-verified
              shoot dates will appear here.
            </p>
          ) : (
            <div className="space-y-3">
              {confirmedOrPast.map((item) => (
                <div key={item.id} className="bg-[#070709] border border-[#D4AF37]/25 p-4 text-xs">
                  <div className="flex justify-between font-mono text-[#D4AF37]">
                    <span>{item.shootDate}</span>
                    <span>
                      Set: {item.attendanceStatus.toUpperCase()} · {item.payoutStatus.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <div className="font-semibold text-[#F7F3E8] text-sm mt-1">
                    {item.projectTitle}
                  </div>
                  <div className="text-[#A8A6B3] mt-1">
                    {item.productionHouse} · Rate: {formatPkr(item.artistRatePkr)}
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveRoomProjectId(item.projectId)}
                    className="mt-2 inline-flex items-center gap-1.5 text-[#F3E5AB] hover:underline cursor-pointer"
                  >
                    <MessageSquare className="w-3.5 h-3.5" /> Open Project Room Chat
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bkta-glass border border-[#D4AF37]/25 p-6 space-y-4">
          <h3 className="font-display text-2xl font-bold text-[#F7F3E8] flex items-center gap-2">
            <Wallet className="w-5 h-5 text-[#D4AF37]" /> My Payment Ledger
          </h3>
          {transactions.length === 0 ? (
            <p className="text-xs text-[#A8A6B3]">No payout or fee receipts recorded yet.</p>
          ) : (
            <div className="space-y-2.5">
              {transactions.map((tx) => (
                <div
                  key={tx.txRef}
                  className="bg-[#070709] border border-[#D4AF37]/25 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-mono text-[#D4AF37] break-all">
                      {tx.txDate} · {tx.txRef}
                    </div>
                    <div className="text-[#F7F3E8] font-medium mt-0.5">
                      {tx.category.replace(/_/g, ' ')} ({tx.account})
                    </div>
                    {tx.notes && <div className="text-[11px] text-[#A8A6B3]">{tx.notes}</div>}
                  </div>
                  <div className="sm:text-right font-mono font-bold text-[#F3E5AB] tabular-nums shrink-0">
                    {formatPkr(tx.amountPkr)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Section 6: Artist Showcase */}
      <div id="artist-showcase-section">
        <ArtistShowcaseEditor
          user={user}
          artist={artist}
          isVerified={isVerified}
          profileComplete={profileComplete}
        />
      </div>

      {/* Section 7: Video Testimonial Submission + App Rating (+25 Bonus Profile Points) */}
      <div className="no-print grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bkta-glass border border-[#D4AF37]/30 p-5 sm:p-6 space-y-4">
          <div>
            <p className="text-[11px] uppercase tracking-[0.2em] text-[#D4AF37] font-semibold inline-flex items-center gap-1.5">
              <Video className="w-3.5 h-3.5" /> Share Your Set Journey
            </p>
            <h3 className="font-display text-2xl font-bold text-[#F3E5AB]">
              Submit Video Testimonial
            </h3>
            <p className="text-xs text-[#A8A6B3] mt-0.5">
              Approved artist stories are featured on the official {settings.shortName || 'BKTA'} home showcase.
            </p>
          </div>

          {testNotice && (
            <div
              className={`border p-3 text-xs ${
                testNotice.type === 'ok'
                  ? 'border-emerald-500/60 bg-emerald-950/40 text-emerald-200'
                  : 'border-[#E11D48]/60 bg-[#E11D48]/10 text-rose-200'
              }`}
            >
              {testNotice.text}
            </div>
          )}

          <form onSubmit={handleSubmitTestimonial} className="space-y-3 text-xs">
            <label className="block text-[#A8A6B3]">
              Project / Role Title
              <input
                value={testRoleTitle}
                onChange={(e) => setTestRoleTitle(e.target.value)}
                maxLength={100}
                placeholder="e.g. Supporting Actor · TV Drama Karachi"
                className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-[#F7F3E8]"
              />
            </label>
            <label className="block text-[#A8A6B3]">
              Your Experience Quote *
              <textarea
                required
                rows={3}
                value={testQuote}
                onChange={(e) => setTestQuote(e.target.value)}
                maxLength={500}
                placeholder="Describe your audition, shoot experience and payment transparency with BKTA..."
                className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-[#F7F3E8]"
              />
            </label>
            <div className="space-y-1.5">
              <label className="block text-[#A8A6B3]">
                Video Clip URL (YouTube / Google Drive / MP4) *
                <input
                  value={testVideoUrl.startsWith('data:video/') ? 'Uploaded compact video clip ready' : testVideoUrl}
                  onChange={(e) => setTestVideoUrl(e.target.value)}
                  placeholder="https://..."
                  className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-[#F7F3E8]"
                />
              </label>
              <label className="inline-flex items-center gap-2 border border-[#D4AF37]/40 bg-[#111116] px-3 py-2 text-[#F3E5AB] cursor-pointer hover:border-[#D4AF37]">
                <Upload className="w-3.5 h-3.5 text-[#D4AF37]" />
                Or Upload Short Video (&lt; 300 KB)
                <input
                  type="file"
                  accept="video/mp4,video/webm,video/*"
                  onChange={handleTestimonialVideoFile}
                  className="sr-only"
                />
              </label>
            </div>
            <button
              type="submit"
              disabled={testBusy}
              className="min-h-[42px] bkta-gold-gradient text-[#070709] font-bold px-5 py-2 text-xs cursor-pointer hover:brightness-110 disabled:opacity-55"
            >
              {testBusy ? 'Submitting...' : 'Submit Testimonial for Approval'}
            </button>
          </form>

          {myTestimonials.length > 0 && (
            <div className="border-t border-[#D4AF37]/20 pt-3 space-y-2 text-xs">
              <div className="font-semibold text-[#F3E5AB]">Your Submitted Testimonials</div>
              {myTestimonials.map((item) => (
                <div
                  key={item.id || item.quote}
                  className="bg-[#070709] border border-[#D4AF37]/20 p-3 flex items-start justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-[#F7F3E8] truncate">
                      {item.roleTitle || 'Artist Testimonial'}
                    </div>
                    <p className="text-[#A8A6B3] line-clamp-2 mt-0.5">{item.quote}</p>
                  </div>
                  <span
                    className={`font-mono text-[10px] uppercase shrink-0 font-bold ${
                      item.status === 'approved'
                        ? 'text-emerald-400'
                        : item.status === 'rejected'
                          ? 'text-rose-400'
                          : 'text-[#F3E5AB]'
                    }`}
                  >
                    {item.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {!(artist.appRated || myAppRating) && (
          <div className="bkta-glass border border-[#D4AF37]/30 p-5 sm:p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] uppercase tracking-[0.2em] text-[#D4AF37] font-semibold inline-flex items-center gap-1.5">
                  <Star className="w-3.5 h-3.5" /> App Experience Feedback
                </p>
                <h3 className="font-display text-2xl font-bold text-[#F3E5AB]">
                  Rate BKTA App &amp; Earn +{APP_RATING_BONUS_POINTS} Points
                </h3>
                <p className="text-xs text-[#A8A6B3] mt-0.5">
                  Share a quick rating for our mobile and web experience to claim +
                  {APP_RATING_BONUS_POINTS} bonus profile points.
                </p>
              </div>
            </div>

            {rateNotice && (
              <div
                className={`border p-3 text-xs ${
                  rateNotice.type === 'ok'
                    ? 'border-emerald-500/60 bg-emerald-950/40 text-emerald-200'
                    : 'border-[#E11D48]/60 bg-[#E11D48]/10 text-rose-200'
                }`}
              >
                {rateNotice.text}
              </div>
            )}

            <form onSubmit={handleSubmitAppRating} className="space-y-4 text-xs">
              <div>
                <div className="text-[#A8A6B3] mb-1.5">Your Rating (1 to 5 Stars)</div>
                <div className="flex items-center gap-2">
                  {[1, 2, 3, 4, 5].map((num) => (
                    <button
                      key={num}
                      type="button"
                      onClick={() => setRateStars(num)}
                      className={`min-h-[38px] px-3 border inline-flex items-center gap-1 font-mono font-bold cursor-pointer transition-colors ${
                        rateStars >= num
                          ? 'border-[#D4AF37] bg-[#D4AF37]/20 text-[#F3E5AB]'
                          : 'border-[#D4AF37]/25 bg-[#070709] text-[#A8A6B3]'
                      }`}
                    >
                      <Star
                        className={`w-3.5 h-3.5 ${rateStars >= num ? 'fill-[#D4AF37] text-[#D4AF37]' : ''}`}
                      />
                      {num}
                    </button>
                  ))}
                </div>
              </div>

              <label className="block text-[#A8A6B3]">
                Feedback or Suggestions
                <textarea
                  rows={3}
                  value={rateFeedback}
                  onChange={(e) => setRateFeedback(e.target.value)}
                  maxLength={600}
                  placeholder="Tell us what you like or what we can improve in the BKTA app..."
                  className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-[#F7F3E8]"
                />
              </label>

              <button
                type="submit"
                disabled={rateBusy}
                className="min-h-[42px] bkta-gold-gradient text-[#070709] font-bold px-5 py-2 text-xs cursor-pointer hover:brightness-110 disabled:opacity-55"
              >
                {rateBusy
                  ? 'Saving Rating...'
                  : `Submit Rating & Claim +${APP_RATING_BONUS_POINTS} Points`}
              </button>
            </form>
          </div>
        )}
      </div>

      {/* Active Project Room Chat */}
      {activeRoomProjectId && (
        <div className="no-print bkta-glass border border-[#D4AF37] p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-2xl font-bold text-[#F3E5AB]">
              Project Room Chat (Call-Time &amp; Script Coordination)
            </h3>
            <button
              type="button"
              onClick={() => setActiveRoomProjectId(null)}
              className="text-xs text-[#A8A6B3] hover:text-[#F7F3E8] cursor-pointer"
            >
              Close Room
            </button>
          </div>
          <div className="bg-[#070709] border border-[#D4AF37]/25 p-4 max-h-64 overflow-y-auto space-y-2.5">
            {messages.length === 0 ? (
              <p className="text-xs text-[#A8A6B3]">
                No messages yet. Coordinator and Talent Manager instructions will appear here.
              </p>
            ) : (
              messages.map((m) => (
                <div key={m.id} className="text-xs border-b border-[#D4AF37]/15 pb-2">
                  <span className="font-semibold text-[#F3E5AB]">{m.senderName}</span>{' '}
                  <span className="text-[10px] font-mono text-[#A8A6B3]">({m.senderRole})</span>
                  <p className="text-[#F7F3E8] mt-0.5">{m.body}</p>
                </div>
              ))
            )}
          </div>
          <form onSubmit={handleSendMessage} className="flex gap-2">
            <input
              value={chatText}
              onChange={(e) => setChatText(e.target.value)}
              maxLength={1000}
              placeholder="Write a message to Coordinator / Talent Manager..."
              className="flex-1 bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 bkta-gold-gradient text-[#070709] font-bold px-4 py-2 text-xs cursor-pointer hover:brightness-110"
            >
              <Send className="w-3.5 h-3.5" /> Send
            </button>
          </form>
        </div>
      )}

      {/* Certificate Checkout Modal (PKR 300) */}
      <PaymentCheckoutModal
        open={certCheckoutOpen}
        title="Official Experience Certificate Fee"
        subtitle="Unlocks verifiable digital & printable BKTA Experience Certificate."
        amountPkr={BKTA_AGENCY_INFO.certificateFeePkr}
        itemType="certificate_fee"
        artistName={artist.fullName}
        artistCode={artist.artistCode}
        defaultMobile={pii?.mobile1 || ''}
        onClose={() => setCertCheckoutOpen(false)}
        onVerified={handleCertificatePaid}
      />

      {/* Printable Official BKTA Experience Certificate */}
      {showCertificateModal && (
        <div className="fixed inset-0 z-50 bg-[#070709]/92 flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto">
          <div className="max-w-2xl w-full max-h-[92vh] overflow-y-auto bg-[#0b0b10] border-2 border-[#D4AF37] p-5 sm:p-8 space-y-5 sm:space-y-6 print-only-card relative">
            <button
              type="button"
              onClick={() => setShowCertificateModal(false)}
              aria-label="Close certificate"
              className="no-print absolute right-3 top-3 min-h-[40px] min-w-[40px] inline-flex items-center justify-center text-[#A8A6B3] hover:text-[#F7F3E8] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center justify-between border-b border-[#D4AF37]/50 pb-4 pr-8">
              <img src="/bkta-logo.png" alt="BKTA" className="h-10 sm:h-12 w-auto" />
              <div className="text-right">
                <div className="text-[10px] sm:text-[11px] uppercase tracking-[0.18em] text-[#D4AF37]">
                  Official Experience Certificate
                </div>
                <div className="font-mono text-xs text-[#F3E5AB]">{artist.artistCode}</div>
              </div>
            </div>

            <div className="text-center space-y-3 py-2">
              <p className="text-xs uppercase tracking-[0.2em] text-[#A8A6B3]">
                This certifies that
              </p>
              <h3 className="font-display text-3xl sm:text-4xl font-bold text-[#F3E5AB]">
                {artist.fullName}
              </h3>
              <p className="text-sm text-[#F7F3E8] max-w-lg mx-auto leading-relaxed">
                is an officially verified talent registered with{' '}
                <strong>{settings.agencyName}</strong> (NTN: {settings.ntn}), actively categorized
                as <strong>{artist.categories.join(', ')}</strong> ({artist.dialogueType}).
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 border border-[#D4AF37]/25 bg-[#111116] p-4 text-center text-xs">
              <div>
                <div className="text-[#A8A6B3]">Agency Standing</div>
                <div className="font-mono text-base font-bold text-[#F3E5AB] tabular-nums mt-1">
                  {positiveStandingLabel}
                </div>
              </div>
              <div>
                <div className="text-[#A8A6B3]">Classification Tier</div>
                <div className="font-semibold text-[#F7F3E8] mt-1">
                  {artist.experienceTier} · {artist.growthTier}
                </div>
              </div>
              <div>
                <div className="text-[#A8A6B3]">Verified Shoots</div>
                <div className="font-mono text-base font-bold text-[#F7F3E8] tabular-nums mt-1">
                  {artist.shootsCompleted} Completed
                </div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pt-4 border-t border-[#D4AF37]/25">
              <div className="text-xs space-y-1">
                <div className="font-display text-xl font-bold text-[#F3E5AB]">
                  {settings.proprietorName}
                </div>
                <div className="text-[#A8A6B3]">
                  Owner &amp; Executive Producer · {settings.headOfficeAddress}
                </div>
                <div className="font-mono text-[10px] text-[#D4AF37] break-all">
                  Scan QR to authenticate at {settings.websiteDomain}
                </div>
              </div>
              <div className="bg-white p-2 w-fit">
                <QRCodeSVG value={verifyUrl} size={76} />
              </div>
            </div>

            <div className="no-print flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 bkta-gold-gradient text-[#070709] font-bold px-5 py-2.5 text-xs cursor-pointer hover:brightness-110"
              >
                <CreditCard className="w-4 h-4" /> Print / Save PDF Certificate
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Printable Digital Artist ID Card Studio */}
      {isVerified && profileComplete && (
        <DigitalIdCardModal
          open={showIdCardModal}
          artist={artist}
          pii={pii}
          publicVerif={publicVerif}
          onClose={() => setShowIdCardModal(false)}
        />
      )}

      {/* Live Verification Unlocked Celebration Popup Modal */}
      {showVerifiedPopup && isVerified && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="BKTA Verification Unlocked"
          className="no-print fixed inset-0 z-[60] bg-[#070709]/88 backdrop-blur-md flex items-center justify-center p-4"
        >
          <div className="max-w-md w-full bkta-glass border-2 border-[#D4AF37] p-6 sm:p-7 space-y-5 relative shadow-[0_24px_80px_rgba(0,0,0,0.92),0_0_50px_rgba(16,185,129,0.2)]">
            <button
              type="button"
              onClick={() => {
                setShowVerifiedPopup(false);
                try {
                  localStorage.setItem(`bkta_verified_popup_seen_${artist.artistCode}`, '1');
                } catch {
                  // ignore
                }
                notifications
                  .filter((n) => n.type === 'verification' && !n.read && n.id)
                  .forEach((n) => void markNotificationRead(n.id));
              }}
              aria-label="Close verification notification"
              className="absolute right-3.5 top-3.5 min-h-[38px] min-w-[38px] inline-flex items-center justify-center text-[#A8A6B3] hover:text-[#F7F3E8] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-[0.2em] text-emerald-400 font-bold">
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              Live Verification Approved
            </div>

            <div className="flex items-center gap-4">
              {artist.photoUrl ? (
                <img
                  src={artist.photoUrl}
                  alt={artist.fullName}
                  className="w-16 h-20 object-cover border-2 border-[#D4AF37]"
                />
              ) : (
                <div className="w-16 h-20 bg-[#070709] border border-[#D4AF37] flex items-center justify-center">
                  <Sparkles className="w-6 h-6 text-[#D4AF37]" />
                </div>
              )}
              <div>
                <h3 className="font-display text-2xl font-bold text-[#F3E5AB]">
                  {artist.fullName}
                </h3>
                <div className="font-mono text-xs text-[#D4AF37]">{artist.artistCode}</div>
                <div className="text-xs text-emerald-300 mt-0.5 font-semibold">
                  BKTA Verified · {artist.experienceTier} · {artist.growthTier}
                </div>
              </div>
            </div>

            <div className="bg-[#070709] border border-[#D4AF37]/30 p-3.5 text-xs space-y-1.5 text-[#F7F3E8]/90">
              <div className="font-semibold text-[#F3E5AB]">Unlocked Immediately:</div>
              <div>1. Official Printable Digital Artist ID Card + Live QR</div>
              <div>2. Private Casting Directory Portfolio Visibility for Producers</div>
              <div>3. Experience Certificate &amp; Referral Code ({artist.artistCode})</div>
            </div>

            <div className="flex flex-col sm:flex-row gap-3">
              <button
                type="button"
                onClick={() => {
                  setShowVerifiedPopup(false);
                  try {
                    localStorage.setItem(`bkta_verified_popup_seen_${artist.artistCode}`, '1');
                  } catch {
                    // ignore
                  }
                  notifications
                    .filter((n) => n.type === 'verification' && !n.read && n.id)
                    .forEach((n) => void markNotificationRead(n.id));
                  setShowIdCardModal(true);
                }}
                className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 bkta-gold-gradient text-[#070709] font-bold px-4 py-2.5 text-xs cursor-pointer hover:brightness-110"
              >
                <Printer className="w-4 h-4" />
                Open Printable ID Card
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowVerifiedPopup(false);
                  try {
                    localStorage.setItem(`bkta_verified_popup_seen_${artist.artistCode}`, '1');
                  } catch {
                    // ignore
                  }
                  notifications
                    .filter((n) => n.type === 'verification' && !n.read && n.id)
                    .forEach((n) => void markNotificationRead(n.id));
                }}
                className="min-h-[44px] border border-[#D4AF37]/40 px-4 py-2.5 text-xs text-[#F3E5AB] hover:border-[#D4AF37] cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
