import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { type User } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  Banknote,
  Briefcase,
  Building2,
  CalendarRange,
  CheckCircle2,
  ClipboardCheck,
  Crown,
  Download,
  FileSpreadsheet,
  Lock,
  MapPin,
  Megaphone,
  MessageCircle,
  Printer,
  Search,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Star,
  Tag,
  Trash2,
  UserCog,
  UserPlus,
  Video,
} from 'lucide-react';
import {
  createStaffUserWithEmailPassword,
  db,
  handleFirestoreError,
  OperationType,
} from '../../firebase';
import { useCompanySettings } from '../../context/CompanySettingsContext';
import { SUPER_ADMIN_EMAILS, type ResolvedSessionContext } from '../../utils/portalSession';
import {
  ARTIST_CATEGORIES,
  BKTA_AGENCY_INFO,
  COMMON_LANGUAGES,
  MAX_LENGTHS,
  PAKISTAN_CITIES,
  PERFORMANCE_TAGS,
  STAFF_ROLE_DEFINITIONS,
  VALIDATION_PATTERNS,
  computeOverallRubric,
  formatCnicInput,
  formatPkr,
  getActiveCategories,
  getActiveRegistrationPricing,
  getActiveSkills,
  getStaffRoleLabel,
  hashCnicSha256,
  maskCnic,
  safeTruncate,
  type ArtistCommunicationRecord,
  type ArtistPIIRecord,
  type ArtistProfile,
  type AttendanceStatus,
  type AuditionRecord,
  type CastingCallRecord,
  type DialogueType,
  type ExperienceTier,
  type GenderType,
  type GrowthTier,
  type ProductionBillingRecord,
  type ProductionLeadRecord,
  type ProductionLedgerRecord,
  type ProductionRegistrationRecord,
  type ProjectAssignmentRecord,
  type ProjectRecord,
  type ProjectType,
  type PublicCastingStatsRecord,
  type SiteUpdateRecord,
  type StaffRoleRecord,
  type StaffRoleType,
  type TalentHireRequestRecord,
  type TransactionRecord,
  type UserProfile,
  type VerificationStatus,
  type VideoTestimonialRecord,
  type VideoTestimonialStatus,
} from '../../types/bkta';
import { computeAutoRatioCast } from '../../utils/castingRatioEngine';
import {
  buildArtistRows,
  buildAssignmentRows,
  buildAuditionRows,
  buildCastingCallRows,
  buildFinancialTransactionRows,
  buildIncomeExpenseSummaryRows,
  buildProductionBillingRows,
  buildProductionLedgerRows,
  buildProjectRows,
  exportSheetRows,
  exportWorkbookSheets,
  type ExportFormat,
} from '../../utils/exportSpreadsheets';
import {
  cmToFeetDisplay,
  formatHeightDisplay,
  KARACHI_AREA_OPTIONS,
  parseHeightFeetInput,
} from '../../utils/growthMetrics';
import { BktaLocationMap } from '../common/BktaLocationMap';
import { HeaderArtistQuickSearch } from '../common/HeaderArtistQuickSearch';
import { BulkAuditionNotifier } from './BulkAuditionNotifier';
import { CompanySettingsModule } from './CompanySettingsModule';
import { DailyAccountsModule } from './DailyAccountsModule';
import { GrowthSocialCenter } from './GrowthSocialCenter';
import { HrModulePanel } from './HrModulePanel';
import { ProductionBillingModule } from './ProductionBillingModule';
import { OfficePaymentQrUtility } from '../payments/OfficePaymentQrUtility';
import { AndroidAppCompanionPanel } from '../common/AndroidAppCompanionPanel';

interface AdminStaffPortalProps {
  user: User;
  isSuperAdmin?: boolean;
  isOwner?: boolean;
  isAdmin: boolean;
  staffRole: StaffRoleRecord | null;
  focusedArtistId?: string | null;
  focusedArtistNonce?: number;
}

type WorkspaceTab =
  | 'talent'
  | 'casting'
  | 'audition_alerts'
  | 'attendance'
  | 'approvals'
  | 'accounts'
  | 'cash_log'
  | 'monthly_audit'
  | 'prod_billing'
  | 'hr'
  | 'cms_roles'
  | 'testimonials'
  | 'growth_social'
  | 'company_settings'
  | 'android_app';

const ASSIGNABLE_ROLES: StaffRoleType[] = [
  'agency_manager',
  'receptionist',
  'registration_officer',
  'talent_manager',
  'social_media',
  'owner',
  'production_house',
];

export function AdminStaffPortal({
  user,
  isSuperAdmin = false,
  isOwner = false,
  isAdmin,
  staffRole,
  focusedArtistId = null,
  focusedArtistNonce = 0,
}: AdminStaffPortalProps) {
  const { settings } = useCompanySettings();
  const activeCategories = useMemo(() => getActiveCategories(settings), [settings]);
  const activeSkills = useMemo(() => getActiveSkills(settings), [settings]);
  const normalizedUserEmail = (user.email || '').toLowerCase();
  const superAdmin =
    isSuperAdmin ||
    (Boolean(user.emailVerified) && SUPER_ADMIN_EMAILS.has(normalizedUserEmail));
  const owner = !superAdmin && (isOwner || staffRole?.role === 'owner' || isAdmin);
  const hasAuthorizedRole =
    superAdmin ||
    owner ||
    Boolean(staffRole && staffRole.active && staffRole.role !== 'production_house');
  const effectiveRole: StaffRoleType | 'super_admin' | 'unauthorized' = superAdmin
    ? 'super_admin'
    : owner
      ? 'owner'
      : hasAuthorizedRole && staffRole
        ? staffRole.role
        : 'unauthorized';

  const pricing = useMemo(() => getActiveRegistrationPricing(), []);

  // Role Permission Matrix aligned strictly with firestore.rules
  const isAgencyManager = effectiveRole === 'agency_manager';
  const isReceptionist = effectiveRole === 'receptionist';
  const isRegOfficer =
    effectiveRole === 'registration_officer' || effectiveRole === 'casting_manager';
  const isTalentMgr =
    effectiveRole === 'talent_manager' || effectiveRole === 'ad_coordinator';
  const isAccountsRole = effectiveRole === 'accounts_manager';
  const isSocialRole =
    effectiveRole === 'social_media' || effectiveRole === 'content_editor';

  const canSeePii = superAdmin || owner || isAgencyManager || isRegOfficer || isReceptionist;
  const canCast = superAdmin || owner || isAgencyManager || isRegOfficer;
  const canViewTalent = canCast || isReceptionist || isTalentMgr;
  const canAttendance = superAdmin || owner || isAgencyManager || isTalentMgr;
  const canApprovals = superAdmin || owner;
  const canWriteAccounts = superAdmin || isAgencyManager || isAccountsRole;
  const canViewAccounts = canWriteAccounts || owner;
  const canProdBilling = superAdmin || owner || isAgencyManager || isAccountsRole;
  const canHr = superAdmin || owner || isAgencyManager;
  const canCms = superAdmin || owner || isAgencyManager || isSocialRole;
  const canTestimonials = superAdmin || owner || isAgencyManager || isSocialRole;
  const canGrowthSocial = superAdmin || owner || isAgencyManager || isSocialRole || isAccountsRole;
  const canCompanySettings = superAdmin || owner || isAgencyManager || isAccountsRole;
  const canManageRoles = superAdmin;

  const defaultTab: WorkspaceTab = canCast
    ? 'casting'
    : canAttendance
      ? 'attendance'
      : canViewAccounts
        ? 'accounts'
        : canViewTalent
          ? 'talent'
          : canGrowthSocial
            ? 'growth_social'
            : 'cms_roles';

  const [tab, setTab] = useState<WorkspaceTab>(defaultTab);
  const [loading, setLoading] = useState(true);
  const [bannerMsg, setBannerMsg] = useState<string | null>(null);
  const [exportCenterOpen, setExportCenterOpen] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);

  // Core operational datasets
  const [artists, setArtists] = useState<ArtistProfile[]>([]);
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [assignments, setAssignments] = useState<ProjectAssignmentRecord[]>([]);
  const [leads, setLeads] = useState<ProductionLeadRecord[]>([]);
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [staffList, setStaffList] = useState<StaffRoleRecord[]>([]);
  const [registeredUsers, setRegisteredUsers] = useState<UserProfile[]>([]);
  const [updates, setUpdates] = useState<SiteUpdateRecord[]>([]);
  const [communications, setCommunications] = useState<ArtistCommunicationRecord[]>([]);
  const [auditions, setAuditions] = useState<AuditionRecord[]>([]);
  const [castingCalls, setCastingCalls] = useState<CastingCallRecord[]>([]);
  const [prodLedgers, setProdLedgers] = useState<ProductionLedgerRecord[]>([]);
  const [prodBillings, setProdBillings] = useState<ProductionBillingRecord[]>([]);
  const [testimonials, setTestimonials] = useState<VideoTestimonialRecord[]>([]);
  const [testimonialFilter, setTestimonialFilter] = useState<'all' | VideoTestimonialStatus>('all');
  const [prodRegistrations, setProdRegistrations] = useState<ProductionRegistrationRecord[]>([]);
  const [talentRequests, setTalentRequests] = useState<TalentHireRequestRecord[]>([]);
  const [ownerRequestNotes, setOwnerRequestNotes] = useState<Record<string, string>>({});
  const [alertPreselectArtistId, setAlertPreselectArtistId] = useState<string | null>(null);

  // Talent directory inspection, profile editing, tags & 4-criteria rating state
  const [talentSearch, setTalentSearch] = useState('');
  const [selectedArtist, setSelectedArtist] = useState<ArtistProfile | null>(null);
  const [selectedArtistPii, setSelectedArtistPii] = useState<ArtistPIIRecord | null>(null);
  const [editArtistFullName, setEditArtistFullName] = useState('');
  const [editArtistFatherName, setEditArtistFatherName] = useState('');
  const [editArtistCity, setEditArtistCity] = useState('Karachi');
  const [editArtistArea, setEditArtistArea] = useState('Gulshan-e-Iqbal');
  const [editArtistHeightFeet, setEditArtistHeightFeet] = useState('');
  const [editArtistGender, setEditArtistGender] = useState<GenderType>('Male');
  const [editArtistCategories, setEditArtistCategories] = useState<string[]>([]);
  const [editArtistSkills, setEditArtistSkills] = useState<string[]>([]);
  const [editArtistCnic, setEditArtistCnic] = useState('');
  const [cnicSaveBusy, setCnicSaveBusy] = useState(false);
  const [cnicSaveNotice, setCnicSaveNotice] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [editExpTier, setEditExpTier] = useState<ExperienceTier>('Fresh');
  const [editGrowthTier, setEditGrowthTier] = useState<GrowthTier>('Rising');
  const [editVerifStatus, setEditVerifStatus] = useState<VerificationStatus>('verified');
  const [editPerformanceTags, setEditPerformanceTags] = useState<string[]>([]);
  const [customTagInput, setCustomTagInput] = useState('');
  const [editAuditionDate, setEditAuditionDate] = useState('');
  const [editAuditionNotes, setEditAuditionNotes] = useState('');

  // 4-criteria Internal Talent Rating Rubric
  const [rubricActing, setRubricActing] = useState(4);
  const [rubricCamera, setRubricCamera] = useState(4);
  const [rubricPunctuality, setRubricPunctuality] = useState(4);
  const [rubricProfessionalism, setRubricProfessionalism] = useState(4);
  const [rubricNotes, setRubricNotes] = useState('');

  // Studio Audition Recording / Clip Delivery form (Registration Officer / Receptionist)
  const [studioStatus, setStudioStatus] = useState<AuditionRecord['status']>('scheduled');
  const [studioTime, setStudioTime] = useState('14:00');
  const [studioVideoUrl, setStudioVideoUrl] = useState('');
  const [studioNotes, setStudioNotes] = useState('');

  // Project opening form
  const [newProjCode, setNewProjCode] = useState(
    `BKTA-P-${String(Math.floor(100 + Math.random() * 899))}`
  );
  const [newProjTitle, setNewProjTitle] = useState('');
  const [newProjHouse, setNewProjHouse] = useState('');
  const [newProjCity, setNewProjCity] = useState('Karachi');
  const [newProjDate, setNewProjDate] = useState(new Date().toISOString().slice(0, 10));
  const [newProjCount, setNewProjCount] = useState(20);
  const [newSeniorPct, setNewSeniorPct] = useState(30);
  const [newProdRate, setNewProdRate] = useState(3500);
  const [newArtistRate, setNewArtistRate] = useState(2500);
  const [sourceLeadId, setSourceLeadId] = useState<string | null>(null);

  // 30/70 Auto-Ratio Casting Engine filter state
  const [activeProjectId, setActiveProjectId] = useState<string>('');
  const [filterCity, setFilterCity] = useState('All Cities');
  const [filterGender, setFilterGender] = useState<GenderType | 'Any'>('Any');
  const [filterAgeMin, setFilterAgeMin] = useState(5);
  const [filterAgeMax, setFilterAgeMax] = useState(65);
  const [filterCategory, setFilterCategory] = useState('All Categories');
  const [filterDialogue, setFilterDialogue] = useState<DialogueType | 'Any'>('Any');
  const [filterSkills, setFilterSkills] = useState<string[]>([]);
  const [filterLanguages, setFilterLanguages] = useState<string[]>([]);
  const [filterMinRating, setFilterMinRating] = useState(0);
  const [filterVerifiedOnly, setFilterVerifiedOnly] = useState(false);
  const [filterRequiredCount, setFilterRequiredCount] = useState(20);
  const [filterSeniorPct, setFilterSeniorPct] = useState(30);
  const [allowBackfill, setAllowBackfill] = useState(true);

  // AI Casting Matchmaker (Gemini Decisions API via server route)
  const [aiMatchBrief, setAiMatchBrief] = useState('');
  const [aiMatchLoading, setAiMatchLoading] = useState(false);
  const [aiMatchError, setAiMatchError] = useState<string | null>(null);
  const [aiMatchResults, setAiMatchResults] = useState<
    {
      artistId: string;
      artistCode: string;
      fullName: string;
      matchScorePct: number;
      confidencePct: number;
      rubricSummary: string;
    }[]
  >([]);

  // Public Casting Call Publisher
  const [callTitle, setCallTitle] = useState('');
  const [callProdHouse, setCallProdHouse] = useState('');
  const [callType, setCallType] = useState<ProjectType>('Television Drama');
  const [callCity, setCallCity] = useState('Karachi');
  const [callRoleType, setCallRoleType] = useState<DialogueType>('Talky');
  const [callCount, setCallCount] = useState(10);
  const [callDesc, setCallDesc] = useState('');

  // Talent Manager Attendance Lookup
  const [adProjectId, setAdProjectId] = useState('');
  const [adQrLookup, setAdQrLookup] = useState('');

  // CMS & Staff Role Forms
  const [updTitle, setUpdTitle] = useState('');
  const [updCategory, setUpdCategory] = useState<SiteUpdateRecord['category']>('News');
  const [updDateLabel, setUpdDateLabel] = useState(new Date().toISOString().slice(0, 10));
  const [updSummary, setUpdSummary] = useState('');
  const [staffUidInput, setStaffUidInput] = useState('');
  const [staffEmailInput, setStaffEmailInput] = useState('');
  const [staffNameInput, setStaffNameInput] = useState('');
  const [staffRoleInput, setStaffRoleInput] = useState<StaffRoleType>('agency_manager');
  const [staffFormError, setStaffFormError] = useState<string | null>(null);

  // Create Staff / Admin Login Account (Email + Password)
  const [newStaffEmail, setNewStaffEmail] = useState('');
  const [newStaffPassword, setNewStaffPassword] = useState('');
  const [newStaffName, setNewStaffName] = useState('');
  const [newStaffRole, setNewStaffRole] = useState<StaffRoleType>('agency_manager');
  const [newStaffMakeSuperAdmin, setNewStaffMakeSuperAdmin] = useState(false);
  const [newStaffBusy, setNewStaffBusy] = useState(false);
  const [newStaffError, setNewStaffError] = useState<string | null>(null);

  // Manual Physical Cash Payment Log state
  const [cashArtistSearch, setCashArtistSearch] = useState('');
  const [cashArtistId, setCashArtistId] = useState('');
  const [cashPartyName, setCashPartyName] = useState('');
  const [cashCategory, setCashCategory] = useState<
    'registration_fee' | 'certificate_fee' | 'audition_fee'
  >('registration_fee');
  const [cashAmount, setCashAmount] = useState<number>(pricing.activeFeePkr);
  const [cashDiscountNote, setCashDiscountNote] = useState('');
  const [cashMobile, setCashMobile] = useState('');
  const [cashRefInput, setCashRefInput] = useState('');
  const [cashDate, setCashDate] = useState(new Date().toISOString().slice(0, 10));
  const [cashNotes, setCashNotes] = useState('');
  const [cashBusy, setCashBusy] = useState(false);

  // Monthly Report & Daily Account Balancing state
  const [reportMonth, setReportMonth] = useState(new Date().toISOString().slice(0, 7));

  const loadWorkspaceData = useCallback(async () => {
    if (!hasAuthorizedRole) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const promises: Promise<void>[] = [];

      if (canViewTalent || canAttendance || canViewAccounts || canProdBilling) {
        promises.push(
          getDocs(query(collection(db, 'artists'), limit(220))).then((snap) => {
            setArtists(snap.docs.map((d) => ({ id: d.id, ...(d.data() as ArtistProfile) })));
          }),
          getDocs(query(collection(db, 'projects'), limit(120))).then((snap) => {
            const rows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as ProjectRecord) }));
            rows.sort((a, b) => (b.shootDate || '').localeCompare(a.shootDate || ''));
            setProjects(rows);
            if (!activeProjectId && rows.length > 0 && rows[0].id) {
              setActiveProjectId(rows[0].id);
            }
            if (!adProjectId && rows.length > 0 && rows[0].id) {
              setAdProjectId(rows[0].id);
            }
          }),
          getDocs(query(collection(db, 'assignments'), limit(220))).then((snap) => {
            setAssignments(
              snap.docs.map((d) => ({ id: d.id, ...(d.data() as ProjectAssignmentRecord) }))
            );
          })
        );
      }

      if (canCast || isReceptionist) {
        if (canCast) {
          promises.push(
            getDocs(query(collection(db, 'production_leads'), limit(50))).then((snap) => {
              setLeads(
                snap.docs.map((d) => ({ id: d.id, ...(d.data() as ProductionLeadRecord) }))
              );
            })
          );
        }
        promises.push(
          getDocs(query(collection(db, 'artist_communications'), limit(150))).then((snap) => {
            const rows = snap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as ArtistCommunicationRecord),
            }));
            rows.sort((a, b) => (b.sentAtLabel || '').localeCompare(a.sentAtLabel || ''));
            setCommunications(rows);
          }),
          getDocs(query(collection(db, 'auditions'), limit(100)))
            .then((snap) => {
              const rows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as AuditionRecord) }));
              rows.sort((a, b) => (b.auditionDate || '').localeCompare(a.auditionDate || ''));
              setAuditions(rows);
            })
            .catch(() => {})
        );
      }

      if (canViewAccounts) {
        promises.push(
          getDocs(query(collection(db, 'transactions'), limit(250))).then((snap) => {
            const rows = snap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as TransactionRecord),
            }));
            rows.sort((a, b) => (b.txDate || '').localeCompare(a.txDate || ''));
            setTransactions(rows);
          })
        );
      }

      if (canCms) {
        promises.push(
          getDocs(query(collection(db, 'updates'), limit(50))).then((snap) => {
            setUpdates(snap.docs.map((d) => ({ id: d.id, ...(d.data() as SiteUpdateRecord) })));
          })
        );
      }

      if (superAdmin || owner || isAgencyManager) {
        promises.push(
          getDocs(query(collection(db, 'staff_roles'), limit(60))).then((snap) => {
            setStaffList(snap.docs.map((d) => ({ id: d.id, ...(d.data() as StaffRoleRecord) })));
          })
        );
      }

      if (superAdmin || owner) {
        promises.push(
          getDocs(query(collection(db, 'users'), limit(120))).then((snap) => {
            const rows: UserProfile[] = snap.docs
              .map((d) => {
                const raw = d.data() as Partial<UserProfile> & { fullName?: string };
                const uid = typeof raw.uid === 'string' && raw.uid.trim() ? raw.uid.trim() : d.id;
                const email = typeof raw.email === 'string' ? raw.email : '';
                const displayName =
                  (typeof raw.displayName === 'string' && raw.displayName.trim()) ||
                  (typeof raw.fullName === 'string' && raw.fullName.trim()) ||
                  email ||
                  uid;
                return {
                  id: d.id,
                  uid,
                  displayName,
                  email,
                  portalRole: raw.portalRole || 'artist',
                  artistId: raw.artistId,
                };
              })
              .filter((u) => VALIDATION_PATTERNS.id.test(u.uid));
            rows.sort((a, b) => a.displayName.localeCompare(b.displayName));
            setRegisteredUsers(rows);
          })
        );
      }

      if (canApprovals || isAgencyManager) {
        promises.push(
          getDocs(query(collection(db, 'production_registrations'), limit(60)))
            .then((snap) => {
              setProdRegistrations(
                snap.docs.map((d) => ({ id: d.id, ...(d.data() as ProductionRegistrationRecord) }))
              );
            })
            .catch(() => {}),
          getDocs(query(collection(db, 'talent_requests'), limit(80)))
            .then((snap) => {
              setTalentRequests(
                snap.docs.map((d) => ({ id: d.id, ...(d.data() as TalentHireRequestRecord) }))
              );
            })
            .catch(() => {})
        );
      }

      if (canCast || canViewTalent) {
        promises.push(
          getDocs(query(collection(db, 'casting_calls'), limit(100)))
            .then((snap) => {
              setCastingCalls(
                snap.docs.map((d) => ({ id: d.id, ...(d.data() as CastingCallRecord) }))
              );
            })
            .catch(() => {})
        );
      }

      if (canProdBilling || canViewAccounts) {
        promises.push(
          getDocs(query(collection(db, 'production_ledgers'), limit(100)))
            .then((snap) => {
              setProdLedgers(
                snap.docs.map((d) => ({ id: d.id, ...(d.data() as ProductionLedgerRecord) }))
              );
            })
            .catch(() => {}),
          getDocs(query(collection(db, 'production_billings'), limit(120)))
            .then((snap) => {
              setProdBillings(
                snap.docs.map((d) => ({ id: d.id, ...(d.data() as ProductionBillingRecord) }))
              );
            })
            .catch(() => {})
        );
      }

      if (canTestimonials) {
        promises.push(
          getDocs(query(collection(db, 'video_testimonials'), limit(100)))
            .then((snap) => {
              setTestimonials(
                snap.docs.map((d) => ({ id: d.id, ...(d.data() as VideoTestimonialRecord) }))
              );
            })
            .catch(() => {})
        );
      }

      await Promise.all(promises);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'workspace');
    } finally {
      setLoading(false);
    }
  }, [
    hasAuthorizedRole,
    canViewTalent,
    canCast,
    isReceptionist,
    canAttendance,
    canViewAccounts,
    canProdBilling,
    canCms,
    canTestimonials,
    canApprovals,
    superAdmin,
    owner,
    isAgencyManager,
    activeProjectId,
    adProjectId,
  ]);

  useEffect(() => {
    void loadWorkspaceData();
  }, [loadWorkspaceData]);

  const lastFocusedNonceRef = useRef<number>(0);

  // Select artist + fetch PII only if authorized
  const inspectArtist = useCallback(
    async (a: ArtistProfile) => {
      setSelectedArtist(a);
      setEditArtistFullName(a.fullName || '');
      setEditArtistCity(a.city || 'Karachi');
      setEditArtistArea(a.area || (a.city === 'Karachi' ? 'Gulshan-e-Iqbal' : ''));
      setEditArtistHeightFeet(
        a.heightFeet ? String(a.heightFeet) : cmToFeetDisplay(a.heightCm) || ''
      );
      setEditArtistGender(a.gender || 'Male');
      setEditArtistCategories(a.categories || []);
      setEditArtistSkills(a.skills || []);
      setEditArtistFatherName('');
      setEditArtistCnic('');
      setCnicSaveNotice(null);
      setEditExpTier(a.experienceTier);
      setEditGrowthTier(a.growthTier);
      setEditVerifStatus(a.verificationStatus);
      setEditPerformanceTags(a.performanceTags || []);
      setEditAuditionDate(a.auditionDate || '');
      setEditAuditionNotes(a.auditionNotes || '');
      setRubricActing(a.internalRating?.actingSkill || 4);
      setRubricCamera(a.internalRating?.cameraConfidence || 4);
      setRubricPunctuality(a.internalRating?.punctuality || 4);
      setRubricProfessionalism(a.internalRating?.professionalism || 4);
      setRubricNotes(a.internalRating?.notes || '');
      setSelectedArtistPii(null);

      const existingAudition = auditions.find((aud) => aud.artistId === a.id);
      setStudioStatus(existingAudition?.status || 'scheduled');
      setStudioTime(existingAudition?.auditionTime || '14:00');
      setStudioVideoUrl(existingAudition?.videoClipUrl || '');
      setStudioNotes(existingAudition?.notes || '');

      if (canSeePii && a.id) {
        try {
          const snap = await getDoc(doc(db, 'artists', a.id, 'private', 'pii'));
          if (snap.exists()) {
            const piiData = snap.data() as ArtistPIIRecord;
            setSelectedArtistPii(piiData);
            setEditArtistFatherName(piiData.fatherOrHusbandName || '');
            setEditArtistCnic(piiData.cnic || '');
          }
        } catch {
          setSelectedArtistPii(null);
          setEditArtistFatherName('');
          setEditArtistCnic('');
        }
      }
    },
    [auditions, canSeePii]
  );

  useEffect(() => {
    if (!focusedArtistId || !canViewTalent || artists.length === 0) return;
    if (focusedArtistNonce && lastFocusedNonceRef.current === focusedArtistNonce) return;
    const found = artists.find(
      (a) => a.id === focusedArtistId || a.uid === focusedArtistId
    );
    if (!found) return;
    lastFocusedNonceRef.current = focusedArtistNonce || Date.now();
    setTab('talent');
    setTalentSearch(found.artistCode);
    void inspectArtist(found);
  }, [focusedArtistId, focusedArtistNonce, canViewTalent, artists, inspectArtist]);

  function togglePerformanceTag(tag: string) {
    setEditPerformanceTags((prev) => {
      if (prev.includes(tag)) return prev.filter((t) => t !== tag);
      if (prev.length >= 15) return prev;
      return [...prev, tag];
    });
  }

  function addCustomPerformanceTag() {
    const clean = safeTruncate(customTagInput, 40);
    if (!clean) return;
    if (!editPerformanceTags.includes(clean) && editPerformanceTags.length < 15) {
      setEditPerformanceTags([...editPerformanceTags, clean]);
    }
    setCustomTagInput('');
  }

  function toggleEditCategory(cat: string) {
    setEditArtistCategories((prev) => {
      if (prev.includes(cat)) return prev.filter((item) => item !== cat);
      if (prev.length >= 10) return prev;
      return [...prev, cat];
    });
  }

  function toggleEditSkill(skill: string) {
    setEditArtistSkills((prev) => {
      if (prev.includes(skill)) return prev.filter((item) => item !== skill);
      if (prev.length >= 20) return prev;
      return [...prev, skill];
    });
  }

  async function handleSuperAdminSaveCnic() {
    if (!superAdmin || !selectedArtist?.id) return;
    setCnicSaveNotice(null);
    const formattedCnic = formatCnicInput(editArtistCnic.trim());
    if (!VALIDATION_PATTERNS.cnic.test(formattedCnic)) {
      setCnicSaveNotice({
        type: 'err',
        text: 'Enter a valid 13-digit CNIC in XXXXX-XXXXXXX-X format.',
      });
      return;
    }

    setCnicSaveBusy(true);
    try {
      const newHash = await hashCnicSha256(formattedCnic);
      const idxRef = doc(db, 'cnic_index', newHash);
      const idxSnap = await getDoc(idxRef);
      if (idxSnap.exists() && idxSnap.data()?.artistId !== selectedArtist.id) {
        setCnicSaveNotice({
          type: 'err',
          text: `Duplicate CNIC blocked: ${formattedCnic} is already assigned to another artist.`,
        });
        return;
      }

      const oldCnic = selectedArtistPii?.cnic || '';
      if (oldCnic && VALIDATION_PATTERNS.cnic.test(oldCnic) && oldCnic !== formattedCnic) {
        const oldHash = await hashCnicSha256(oldCnic);
        if (oldHash !== newHash) {
          try {
            await deleteDoc(doc(db, 'cnic_index', oldHash));
          } catch {
            // Old hash doc may not exist for legacy records
          }
        }
      }

      if (!idxSnap.exists()) {
        await setDoc(idxRef, {
          uid: selectedArtist.uid,
          artistId: selectedArtist.id,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(idxRef, {
          updatedAt: serverTimestamp(),
        });
      }

      const nextMasked = maskCnic(formattedCnic);
      await updateDoc(doc(db, 'artists', selectedArtist.id, 'private', 'pii'), {
        cnic: formattedCnic,
        maskedCnic: nextMasked,
        updatedAt: serverTimestamp(),
      });

      setEditArtistCnic(formattedCnic);
      setSelectedArtistPii((prev) =>
        prev ? { ...prev, cnic: formattedCnic, maskedCnic: nextMasked } : prev
      );
      setCnicSaveNotice({
        type: 'ok',
        text: `Super Admin updated CNIC to ${formattedCnic} and re-indexed uniqueness.`,
      });
      setBannerMsg(`Updated CNIC for ${selectedArtist.fullName} (${selectedArtist.artistCode}).`);
    } catch (error) {
      setCnicSaveNotice({
        type: 'err',
        text: error instanceof Error ? error.message : 'Unable to update CNIC.',
      });
    } finally {
      setCnicSaveBusy(false);
    }
  }

  async function handleSaveArtistReview(e: FormEvent) {
    e.preventDefault();
    if (!selectedArtist?.id) return;
    const computedScore = computeOverallRubric({
      actingSkill: rubricActing,
      cameraConfidence: rubricCamera,
      punctuality: rubricPunctuality,
      professionalism: rubricProfessionalism,
    });
    const stamp = new Date().toISOString().slice(0, 10);
    const nextTags = editPerformanceTags.slice(0, 15);
    const internalRatingPayload = {
      actingSkill: Math.min(5, Math.max(1, rubricActing)),
      cameraConfidence: Math.min(5, Math.max(1, rubricCamera)),
      punctuality: Math.min(5, Math.max(1, rubricPunctuality)),
      professionalism: Math.min(5, Math.max(1, rubricProfessionalism)),
      overall: computedScore,
      notes: safeTruncate(rubricNotes, 500),
      ratedBy: safeTruncate(user.displayName || user.email || effectiveRole, 140),
      ratedByRole: String(effectiveRole),
      updatedAtLabel: stamp,
    };

    try {
      if (isReceptionist && !superAdmin && !owner) {
        await updateDoc(doc(db, 'artists', selectedArtist.id), {
          auditionDate: safeTruncate(editAuditionDate, 40),
          auditionNotes: safeTruncate(editAuditionNotes, 500),
          updatedAt: serverTimestamp(),
        });
        setBannerMsg(`Updated audition schedule notes for ${selectedArtist.fullName}.`);
      } else if (isTalentMgr && !superAdmin && !owner && !isAgencyManager && !isRegOfficer) {
        await updateDoc(doc(db, 'artists', selectedArtist.id), {
          rating: computedScore,
          ratingCount: increment(1),
          internalRating: internalRatingPayload,
          updatedAt: serverTimestamp(),
        });
        setBannerMsg(
          `Saved on-set rating rubric (${computedScore.toFixed(1)}/5 ★) for ${selectedArtist.fullName}.`
        );
      } else {
        const cleanFullName =
          editArtistFullName.trim().length >= 2
            ? safeTruncate(editArtistFullName, MAX_LENGTHS.fullName)
            : selectedArtist.fullName;
        const cleanCity =
          editArtistCity.trim().length >= 2
            ? safeTruncate(editArtistCity, MAX_LENGTHS.city)
            : selectedArtist.city;
        const cleanArea = safeTruncate(editArtistArea, 80);
        const parsedHeight = editArtistHeightFeet.trim()
          ? parseHeightFeetInput(editArtistHeightFeet)
          : null;
        if (parsedHeight && !parsedHeight.valid) {
          setBannerMsg(parsedHeight.error || 'Enter height in feet format like 5.7.');
          return;
        }
        const cleanCategories =
          editArtistCategories.length > 0
            ? editArtistCategories.slice(0, 10)
            : selectedArtist.categories.length > 0
              ? selectedArtist.categories
              : [activeCategories[0] || ARTIST_CATEGORIES[0]];
        const cleanSkills = editArtistSkills.slice(0, 20);

        await updateDoc(doc(db, 'artists', selectedArtist.id), {
          fullName: cleanFullName,
          city: cleanCity,
          ...(cleanArea ? { area: cleanArea } : {}),
          ...(parsedHeight?.valid
            ? { heightFeet: parsedHeight.heightFeet, heightCm: parsedHeight.heightCm }
            : {}),
          gender: editArtistGender,
          categories: cleanCategories,
          skills: cleanSkills,
          rating: computedScore,
          ratingCount: increment(1),
          internalRating: internalRatingPayload,
          experienceTier: editExpTier,
          growthTier: editGrowthTier,
          verificationStatus: editVerifStatus,
          performanceTags: nextTags,
          auditionDate: safeTruncate(editAuditionDate, 40),
          auditionNotes: safeTruncate(editAuditionNotes, 500),
          updatedAt: serverTimestamp(),
        });

        if (selectedArtistPii && editArtistFatherName.trim().length >= 2) {
          const cleanFather = safeTruncate(editArtistFatherName, MAX_LENGTHS.fullName);
          await updateDoc(doc(db, 'artists', selectedArtist.id, 'private', 'pii'), {
            fatherOrHusbandName: cleanFather,
            updatedAt: serverTimestamp(),
          });
          setSelectedArtistPii((prev) =>
            prev ? { ...prev, fatherOrHusbandName: cleanFather } : prev
          );
        }

        // Sync to public_verifications
        if (
          selectedArtist.artistCode &&
          VALIDATION_PATTERNS.artistCode.test(selectedArtist.artistCode)
        ) {
          const pubRef = doc(db, 'public_verifications', selectedArtist.artistCode);
          const pubSnap = await getDoc(pubRef);
          if (pubSnap.exists()) {
            await updateDoc(pubRef, {
              fullName: cleanFullName,
              city: cleanCity,
              categories: cleanCategories,
              rating: computedScore,
              experienceTier: editExpTier,
              growthTier: editGrowthTier,
              verificationStatus: editVerifStatus,
              performanceTags: nextTags,
              certificateIssued: editVerifStatus === 'verified',
              updatedAt: serverTimestamp(),
            });
          } else {
            await setDoc(pubRef, {
              uid: selectedArtist.uid,
              artistId: selectedArtist.id,
              artistCode: selectedArtist.artistCode,
              fullName: cleanFullName,
              city: cleanCity,
              categories: cleanCategories,
              performanceTags: nextTags,
              experienceTier: editExpTier,
              growthTier: editGrowthTier,
              rating: computedScore,
              shootsCompleted: selectedArtist.shootsCompleted || 0,
              verificationStatus: editVerifStatus,
              certificateIssued: editVerifStatus === 'verified',
              updatedAt: serverTimestamp(),
            });
          }
        }

        // Sync profile & performanceTags to Artist Showcase if artist has published/created one
        try {
          const showcaseRef = doc(db, 'artist_showcases', selectedArtist.id);
          const showcaseSnap = await getDoc(showcaseRef);
          if (showcaseSnap.exists()) {
            await updateDoc(showcaseRef, {
              fullName: cleanFullName,
              city: cleanCity,
              gender: editArtistGender,
              ...(parsedHeight?.valid
                ? { heightFeet: parsedHeight.heightFeet, heightCm: parsedHeight.heightCm }
                : {}),
              categories: cleanCategories,
              skills: cleanSkills,
              performanceTags: nextTags,
              rating: computedScore,
              growthTier: editGrowthTier,
              updatedAt: serverTimestamp(),
            });
          }
        } catch {
          // Showcase may not exist yet; ignore cleanly
        }

        // Send live verification trigger notification if transitioning to verified
        if (
          editVerifStatus === 'verified' &&
          selectedArtist.verificationStatus !== 'verified'
        ) {
          await addDoc(collection(db, 'notifications'), {
            recipientUid: selectedArtist.uid,
            title: 'BKTA Profile Verified & Digital ID Unlocked',
            body: `Congratulations ${cleanFullName}! Your BKTA ID (${selectedArtist.artistCode}) is now verified. Printable Digital ID Card and Showcase are unlocked.`,
            type: 'verification',
            read: false,
            linkHash: '#portal/artist',
            createdBy: user.uid,
            createdAt: serverTimestamp(),
          });
        }

        setSelectedArtist((prev) =>
          prev
            ? {
                ...prev,
                fullName: cleanFullName,
                city: cleanCity,
                ...(cleanArea ? { area: cleanArea } : {}),
                ...(parsedHeight?.valid
                  ? { heightFeet: parsedHeight.heightFeet, heightCm: parsedHeight.heightCm }
                  : {}),
                gender: editArtistGender,
                categories: cleanCategories,
                skills: cleanSkills,
                experienceTier: editExpTier,
                growthTier: editGrowthTier,
                verificationStatus: editVerifStatus,
                performanceTags: nextTags,
                rating: computedScore,
              }
            : prev
        );

        setBannerMsg(
          `Saved ${cleanFullName}: ${editVerifStatus}, ${nextTags.length} tag(s), Rubric ${computedScore.toFixed(1)}/5 ★.`
        );
      }

      await loadWorkspaceData();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `artists/${selectedArtist.id}`);
    }
  }

  async function handleVerifyNowAndTriggerPopup() {
    if (!selectedArtist?.id) return;
    try {
      const nextScore = Math.max(
        4.5,
        computeOverallRubric({
          actingSkill: rubricActing,
          cameraConfidence: rubricCamera,
          punctuality: rubricPunctuality,
          professionalism: rubricProfessionalism,
        })
      );
      await updateDoc(doc(db, 'artists', selectedArtist.id), {
        verificationStatus: 'verified',
        experienceTier: editExpTier,
        growthTier: editGrowthTier,
        performanceTags: editPerformanceTags.slice(0, 15),
        rating: nextScore,
        ratingCount: increment(1),
        updatedAt: serverTimestamp(),
      });
      if (
        selectedArtist.artistCode &&
        VALIDATION_PATTERNS.artistCode.test(selectedArtist.artistCode)
      ) {
        await setDoc(
          doc(db, 'public_verifications', selectedArtist.artistCode),
          {
            uid: selectedArtist.uid,
            artistId: selectedArtist.id,
            artistCode: selectedArtist.artistCode,
            fullName: selectedArtist.fullName,
            city: selectedArtist.city || '',
            categories: selectedArtist.categories || [],
            performanceTags: editPerformanceTags.slice(0, 15),
            experienceTier: editExpTier,
            growthTier: editGrowthTier,
            rating: nextScore,
            shootsCompleted: selectedArtist.shootsCompleted || 0,
            verificationStatus: 'verified',
            certificateIssued: true,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      }
      await addDoc(collection(db, 'notifications'), {
        recipientUid: selectedArtist.uid,
        title: 'BKTA Profile Verified & Digital ID Unlocked',
        body: `Congratulations ${selectedArtist.fullName}! Your BKTA ID (${selectedArtist.artistCode}) is now Verified. Your Digital ID Card & Showcase are live.`,
        type: 'verification',
        read: false,
        linkHash: '#portal/artist',
        createdBy: user.uid,
        createdAt: serverTimestamp(),
      });
      setEditVerifStatus('verified');
      setBannerMsg(
        `Verified ${selectedArtist.fullName} (${selectedArtist.artistCode}) and dispatched Live Verification Popup Alert to their Artist Portal.`
      );
      await loadWorkspaceData();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `artists/${selectedArtist.id}`);
    }
  }

  async function handleApproveProductionRegistration(
    reg: ProductionRegistrationRecord,
    approve: boolean
  ) {
    if (!canApprovals && !isAgencyManager) return;
    const stamp = new Date().toISOString().slice(0, 10);
    try {
      await updateDoc(doc(db, 'production_registrations', reg.uid), {
        status: approve ? 'approved' : 'rejected',
        reviewedBy: safeTruncate(user.email || user.uid, 128),
        reviewedAtLabel: stamp,
        ...(approve ? {} : { rejectionReason: 'Declined during Owner verification review.' }),
        updatedAt: serverTimestamp(),
      });

      if (approve) {
        const roleRef = doc(db, 'staff_roles', reg.uid);
        const roleSnap = await getDoc(roleRef);
        const rolePayload = {
          uid: reg.uid,
          email: reg.contactEmail,
          displayName: safeTruncate(`${reg.companyName} (${reg.contactPerson})`, 120),
          role: 'production_house',
          organization: safeTruncate(reg.companyName, 120),
          dutiesNote: `Approved ${reg.entityType} account`,
          active: true,
          assignedBy: user.uid,
          updatedAt: serverTimestamp(),
        };
        if (roleSnap.exists()) {
          await updateDoc(roleRef, rolePayload);
        } else {
          await setDoc(roleRef, { ...rolePayload, createdAt: serverTimestamp() });
        }

        const ledgerId = `LEDGER-${reg.uid.slice(0, 24)}`;
        const ledgerRef = doc(db, 'production_ledgers', ledgerId);
        const ledgerSnap = await getDoc(ledgerRef);
        if (!ledgerSnap.exists()) {
          await setDoc(ledgerRef, {
            entityType: reg.entityType,
            name: reg.companyName,
            contactPerson: reg.contactPerson,
            contactPhone: reg.contactPhone,
            contactEmail: reg.contactEmail,
            city: reg.city,
            ownerUid: reg.uid,
            defaultPerHeadCoordPkr: 300,
            totalBilledPkr: 0,
            totalClearedPkr: 0,
            totalCoordExpensePkr: 0,
            totalCoordPaidPkr: 0,
            createdBy: user.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }

      await addDoc(collection(db, 'notifications'), {
        recipientUid: reg.uid,
        title: approve
          ? 'Production Account Approved — Casting Directory Unlocked'
          : 'Production Application Update',
        body: approve
          ? `Your ${reg.companyName} onboarding has been approved by BKTA Agency Owner. Private Casting Directory is now open.`
          : 'Your production application requires additional verification. Contact BKTA Karachi office.',
        type: 'system',
        read: false,
        linkHash: '#portal/production',
        createdBy: user.uid,
        createdAt: serverTimestamp(),
      });

      setBannerMsg(
        approve
          ? `Approved ${reg.companyName} (${reg.entityType}). Production Portal & Private Directory activated.`
          : `Marked ${reg.companyName} onboarding as rejected.`
      );
      await loadWorkspaceData();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `production_registrations/${reg.uid}`);
    }
  }

  async function handleDecisionTalentRequest(
    req: TalentHireRequestRecord,
    decision: 'approved_lined_up' | 'declined'
  ) {
    if (!req.id || (!canApprovals && !isAgencyManager)) return;
    const note = (ownerRequestNotes[req.id] || '').trim();
    try {
      await updateDoc(doc(db, 'talent_requests', req.id), {
        status: decision,
        ownerNotes: safeTruncate(
          note ||
            (decision === 'approved_lined_up'
              ? 'Approved by Agency Owner Bushra Khan. Talent Manager briefed to line up call-sheet.'
              : 'Talent unavailable for requested shoot dates.'),
          500
        ),
        approvedBy: safeTruncate(user.email || user.uid, 128),
        updatedAt: serverTimestamp(),
      });

      await addDoc(collection(db, 'notifications'), {
        recipientUid: req.productionHouseUid,
        title:
          decision === 'approved_lined_up'
            ? `Talent Lined Up: ${req.requestedArtistName}`
            : `Talent Request Update: ${req.requestedArtistName}`,
        body:
          decision === 'approved_lined_up'
            ? `Agency Owner confirmed ${req.requestedArtistName} (${req.requestedArtistCode}) for ${req.projectTitle}. BKTA Talent Manager will coordinate on-set arrival.`
            : `Talent request for ${req.requestedArtistName} on ${req.projectTitle} could not be confirmed for these dates.`,
        type: 'shoot',
        read: false,
        linkHash: '#portal/production',
        createdBy: user.uid,
        createdAt: serverTimestamp(),
      });

      if (decision === 'approved_lined_up' && req.requestedArtistId) {
        await addDoc(collection(db, 'notifications'), {
          recipientUid: req.requestedArtistId,
          title: `Owner Line-Up Shortlist: ${req.projectTitle}`,
          body: `Agency Owner lined you up for ${req.projectTitle} (${req.city}, ${req.shootDates || 'Dates TBD'}). Wait for Talent Manager call-time briefing.`,
          type: 'shoot',
          read: false,
          linkHash: '#portal/artist',
          createdBy: user.uid,
          createdAt: serverTimestamp(),
        });
      }

      setBannerMsg(
        decision === 'approved_lined_up'
          ? `Approved & lined up ${req.requestedArtistName} for ${req.productionHouseName}.`
          : `Declined request ${req.requestRef}.`
      );
      await loadWorkspaceData();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `talent_requests/${req.id}`);
    }
  }

  async function handleSaveStudioAudition() {
    if (!selectedArtist?.id || (!superAdmin && !owner && !isAgencyManager && !isRegOfficer && !isReceptionist)) {
      return;
    }
    const audDate = editAuditionDate || new Date().toISOString().slice(0, 10);
    const audId = `${selectedArtist.id}_${audDate}`;
    try {
      const audRef = doc(db, 'auditions', audId);
      const snap = await getDoc(audRef);
      const payload = {
        artistId: selectedArtist.id,
        artistUid: selectedArtist.uid,
        artistCode: selectedArtist.artistCode,
        artistName: selectedArtist.fullName,
        auditionDate: safeTruncate(audDate, 40),
        auditionTime: safeTruncate(studioTime, 30),
        studioLocation: `BKTA Studio · ${settings.headOfficeAddress}`,
        officerUid: user.uid,
        officerName: safeTruncate(user.displayName || user.email || 'Registration Officer', 120),
        status: studioStatus,
        ...(studioVideoUrl.trim() ? { videoClipUrl: safeTruncate(studioVideoUrl, 300) } : {}),
        ...(studioNotes.trim() ? { notes: safeTruncate(studioNotes, 500) } : {}),
        updatedAt: serverTimestamp(),
      };
      if (snap.exists()) {
        await updateDoc(audRef, payload);
      } else {
        await setDoc(audRef, { ...payload, createdAt: serverTimestamp() });
      }
      setBannerMsg(
        `Studio Audition (${studioStatus.toUpperCase()}) saved for ${selectedArtist.fullName} on ${audDate}.`
      );
      await loadWorkspaceData();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `auditions/${audId}`);
    }
  }

  function accountToPaymentMethod(account: TransactionRecord['account']): 'JazzCash' | 'Easypaisa' | 'Cash' | 'Bank' {
    if (account === 'JazzCash Merchant') return 'JazzCash';
    if (account === 'Easypaisa Merchant') return 'Easypaisa';
    if (account === 'Petty Cash') return 'Cash';
    return 'Bank';
  }

  async function handlePayArtistReferral(artist: ArtistProfile) {
    if (!artist.id || !canWriteAccounts || !artist.referredByUid || artist.referredByUid === artist.uid) {
      return;
    }
    const txDate = new Date().toISOString().slice(0, 10);
    const refTxId = `BKTA-REF-${artist.uid}`;
    try {
      const refTxDoc = doc(db, 'transactions', refTxId);
      const existingSnap = await getDoc(refTxDoc);
      if (!existingSnap.exists()) {
        const referrer = artists.find((a) => a.uid === artist.referredByUid);
        await setDoc(refTxDoc, {
          txRef: refTxId,
          direction: 'outflow',
          category: 'referral_commission',
          account: 'Petty Cash',
          amountPkr: BKTA_AGENCY_INFO.referralCommissionPkr,
          status: 'completed',
          artistId: artist.referredByUid,
          artistUid: artist.referredByUid,
          referredArtistUid: artist.uid,
          partyName: safeTruncate(referrer?.fullName || artist.referredByCode || 'Referrer', 160),
          notes: `Referral commission (${artist.referredByCode || 'BKTA'}) for ${artist.artistCode}`,
          txDate,
          recordedBy: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await updateDoc(doc(db, 'artists', artist.referredByUid), {
          referralEarningsPkr: increment(BKTA_AGENCY_INFO.referralCommissionPkr),
          referredCount: increment(1),
          totalEarned: increment(BKTA_AGENCY_INFO.referralCommissionPkr),
          updatedAt: serverTimestamp(),
        });
      }
      await updateDoc(doc(db, 'artists', artist.id), {
        referralRewardPaid: true,
        updatedAt: serverTimestamp(),
      });
      setBannerMsg(
        `Paid ${formatPkr(BKTA_AGENCY_INFO.referralCommissionPkr)} referral commission (${artist.referredByCode || 'Referrer'}) for ${artist.fullName}.`
      );
      await loadWorkspaceData();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `transactions/${refTxId}`);
    }
  }

  async function handleConfirmArtistCash() {
    if (!selectedArtist?.id || !canWriteAccounts) return;
    const txDate = new Date().toISOString().slice(0, 10);
    try {
      const pendingSlip = transactions.find(
        (t) =>
          t.artistId === selectedArtist.id &&
          t.category === 'registration_fee' &&
          t.status === 'pending'
      );
      const feeAmount = pendingSlip?.amountPkr || selectedArtist.registrationFeeAmount || pricing.activeFeePkr;
      const resolvedMethod = pendingSlip ? accountToPaymentMethod(pendingSlip.account) : 'Cash';

      if (pendingSlip) {
        await updateDoc(doc(db, 'transactions', pendingSlip.txRef), {
          status: 'completed',
          notes: safeTruncate(
            `${pendingSlip.notes || pendingSlip.account} · Confirmed by Accounts Desk`,
            500
          ),
          updatedAt: serverTimestamp(),
        });
      } else {
        const txRef = `BKTA-CASH-${Date.now().toString(36).toUpperCase()}`;
        await setDoc(doc(collection(db, 'transactions'), txRef), {
          txRef,
          direction: 'inflow',
          category: 'registration_fee',
          account: 'Petty Cash',
          amountPkr: feeAmount,
          status: 'completed',
          artistId: selectedArtist.id,
          artistUid: selectedArtist.uid,
          partyName: safeTruncate(selectedArtist.fullName, 160),
          mobileAccount: selectedArtistPii?.mobile1 || '',
          notes: `Cash received at office (${selectedArtist.artistCode})`,
          txDate,
          recordedBy: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      await updateDoc(doc(db, 'artists', selectedArtist.id), {
        registrationFeeStatus: 'paid',
        registrationFeeAmount: feeAmount,
        paymentMethod: resolvedMethod,
        updatedAt: serverTimestamp(),
      });

      setBannerMsg(
        `Confirmed ${formatPkr(feeAmount)} ${resolvedMethod} payment for ${selectedArtist.fullName}.${
          selectedArtist.referredByUid && !selectedArtist.referralRewardPaid
            ? ' Eligible referral can now be approved via Pay Referral.'
            : ''
        }`
      );
      await loadWorkspaceData();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `artists/${selectedArtist.id}`);
    }
  }

  async function handleOpenProject(e: FormEvent) {
    e.preventDefault();
    if (!newProjTitle.trim() || !newProjHouse.trim()) return;
    const seniorPct = Math.min(100, Math.max(0, Math.round(newSeniorPct)));
    const freshPct = 100 - seniorPct;
    try {
      const ref = await addDoc(collection(db, 'projects'), {
        projectCode: safeTruncate(newProjCode, 40),
        title: safeTruncate(newProjTitle, 160),
        productionHouse: safeTruncate(newProjHouse, 120),
        city: safeTruncate(newProjCity, 80),
        shootDate: safeTruncate(newProjDate, 40),
        requiredCount: Math.max(1, Math.round(newProjCount)),
        seniorRatioPct: seniorPct,
        freshRatioPct: freshPct,
        productionRatePkr: Math.max(0, Math.round(newProdRate)),
        artistRatePkr: Math.max(0, Math.round(newArtistRate)),
        status: 'open',
        invoiceStatus: 'unbilled',
        totalBilledPkr: 0,
        totalReceivedPkr: 0,
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (sourceLeadId) {
        await updateDoc(doc(db, 'production_leads', sourceLeadId), {
          status: 'project_opened',
          updatedAt: serverTimestamp(),
        });
        setSourceLeadId(null);
      }

      setActiveProjectId(ref.id);
      setFilterCity(newProjCity);
      setFilterRequiredCount(newProjCount);
      setFilterSeniorPct(seniorPct);
      setNewProjCode(`BKTA-P-${String(Math.floor(100 + Math.random() * 899))}`);
      setNewProjTitle('');
      setBannerMsg(`Project ${newProjCode} opened. Ready to run smart cast selection below.`);
      await loadWorkspaceData();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'projects');
    }
  }

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) || null,
    [projects, activeProjectId]
  );

  const ratioResult = useMemo(() => {
    return computeAutoRatioCast(artists, assignments, {
      city: filterCity,
      gender: filterGender,
      ageMin: filterAgeMin,
      ageMax: filterAgeMax,
      category: filterCategory,
      dialogueType: filterDialogue,
      skills: filterSkills,
      languages: filterLanguages,
      minRating: filterMinRating,
      verifiedOnly: filterVerifiedOnly,
      availableOnly: true,
      shootDate: activeProject?.shootDate,
      requiredCount: filterRequiredCount,
      seniorRatioPct: filterSeniorPct,
      allowBackfill,
    });
  }, [
    artists,
    assignments,
    filterCity,
    filterGender,
    filterAgeMin,
    filterAgeMax,
    filterCategory,
    filterDialogue,
    filterSkills,
    filterLanguages,
    filterMinRating,
    filterVerifiedOnly,
    activeProject?.shootDate,
    filterRequiredCount,
    filterSeniorPct,
    allowBackfill,
  ]);

  async function dispatchAutoSelectedCast() {
    if (!activeProject?.id || ratioResult.selectedCast.length === 0) return;
    try {
      for (const a of ratioResult.selectedCast) {
        if (!a.id) continue;
        const assignId = `${activeProject.id}_${a.uid}`;
        const assignRef = doc(db, 'assignments', assignId);
        const existingAssign = await getDoc(assignRef);
        if (existingAssign.exists()) {
          await updateDoc(assignRef, {
            roleLabel: a.categories[0] || 'Artist',
            offerStatus: 'sent',
            whatsappStatus: 'sent',
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(assignRef, {
            projectId: activeProject.id,
            projectTitle: activeProject.title,
            productionHouse: activeProject.productionHouse,
            shootDate: activeProject.shootDate,
            artistId: a.id,
            artistUid: a.uid,
            artistCode: a.artistCode,
            artistName: a.fullName,
            experienceTier: a.experienceTier,
            roleLabel: a.categories[0] || 'Artist',
            offerStatus: 'sent',
            attendanceStatus: 'pending',
            artistRatePkr: activeProject.artistRatePkr,
            productionRatePkr: activeProject.productionRatePkr,
            payoutStatus: 'pending_closure',
            whatsappStatus: 'sent',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });

          await updateDoc(doc(db, 'artists', a.id), {
            offersReceived: increment(1),
            updatedAt: serverTimestamp(),
          });
        }
      }

      if (activeProject.status === 'open') {
        await updateDoc(doc(db, 'projects', activeProject.id), {
          status: 'active',
          updatedAt: serverTimestamp(),
        });
      }

      setBannerMsg(
        `Dispatched ${ratioResult.selectedCast.length} casting calls for ${activeProject.title}.`
      );
      await loadWorkspaceData();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'assignments');
    }
  }

  async function runAiCastingMatch() {
    setAiMatchError(null);
    const pool = (
      ratioResult.selectedCast.length > 0
        ? ratioResult.selectedCast
        : artists.filter((a) => a.verificationStatus === 'verified' && a.available)
    ).slice(0, 15);

    if (pool.length === 0) {
      setAiMatchError('No verified candidate profiles available under current filters to rank.');
      return;
    }

    setAiMatchLoading(true);
    try {
      const idToken = await user.getIdToken();
      const resp = await fetch('/api/casting/ai-match', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          project: {
            title: activeProject?.title || 'BKTA Custom Casting Brief',
            productionHouse: activeProject?.productionHouse || 'Partner Production House',
            city:
              filterCity !== 'All Cities'
                ? filterCity
                : activeProject?.city || 'Karachi',
            shootDate: activeProject?.shootDate || 'Upcoming',
            requiredCount: filterRequiredCount,
            roleNotes:
              aiMatchBrief.trim() ||
              activeProject?.notes ||
              `Category: ${filterCategory}, Dialogue: ${filterDialogue}, Age: ${filterAgeMin}-${filterAgeMax}, Skills: ${filterSkills.join(', ') || 'General'}`,
          },
          candidates: pool.map((a) => ({
            id: a.id || a.uid,
            artistCode: a.artistCode,
            fullName: a.fullName,
            city: a.city,
            age: a.age,
            gender: a.gender,
            dialogueType: a.dialogueType,
            experienceTier: a.experienceTier,
            categories: a.categories,
            skills: a.skills,
            languages: a.languages,
            rating: a.rating,
            shootsCompleted: a.shootsCompleted,
          })),
        }),
      });

      const json = (await resp.json()) as {
        error?: string;
        rankings?: {
          artistId: string;
          artistCode: string;
          fullName: string;
          matchScorePct: number;
          confidencePct: number;
          rubricSummary: string;
        }[];
      };
      if (!resp.ok) {
        setAiMatchError(json.error || `AI match request failed (HTTP ${resp.status}).`);
        return;
      }
      setAiMatchResults(json.rankings || []);
    } catch (err) {
      setAiMatchError(err instanceof Error ? err.message : 'Unable to reach AI casting match.');
    } finally {
      setAiMatchLoading(false);
    }
  }

  async function handlePublishCastingCall(e: FormEvent) {
    e.preventDefault();
    if (!callTitle.trim() || !callProdHouse.trim()) return;
    try {
      await addDoc(collection(db, 'casting_calls'), {
        title: safeTruncate(callTitle, 160),
        productionHouse: safeTruncate(callProdHouse, 120),
        projectType: callType,
        city: safeTruncate(callCity, 80),
        roleType: callRoleType,
        requiredCount: Math.max(1, Math.round(callCount)),
        description: safeTruncate(callDesc, 1500),
        visibility: 'public',
        status: 'open',
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setCallTitle('');
      setCallDesc('');
      setBannerMsg('Public casting call published to website Casting Board.');
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'casting_calls');
    }
  }

  async function markAttendance(
    a: ProjectAssignmentRecord,
    status: AttendanceStatus,
    adRatingValue?: number
  ) {
    if (!a.id) return;
    try {
      const nextRating = typeof adRatingValue === 'number' ? adRatingValue : a.adRating || 5;
      await updateDoc(doc(db, 'assignments', a.id), {
        attendanceStatus: status,
        adRating: nextRating,
        updatedAt: serverTimestamp(),
      });
      if (status === 'reached' || status === 'late') {
        await updateDoc(doc(db, 'artists', a.artistId), {
          rating: nextRating,
          updatedAt: serverTimestamp(),
        });
      }
      setBannerMsg(`Marked ${a.artistName} (${a.artistCode}) as ${status.toUpperCase()}.`);
      await loadWorkspaceData();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `assignments/${a.id}`);
    }
  }

  async function markProjectPackUp(projectId: string) {
    try {
      await updateDoc(doc(db, 'projects', projectId), {
        status: 'pending_closure',
        updatedAt: serverTimestamp(),
      });
      setBannerMsg(
        'Project moved to Pending Closure. Owner / Super Admin can now approve closure & post to Daily Accounts.'
      );
      await loadWorkspaceData();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `projects/${projectId}`);
    }
  }

  async function approveProjectClosure(project: ProjectRecord) {
    if (!project.id || !canApprovals) return;
    const projectAssignments = assignments.filter(
      (a) =>
        a.projectId === project.id &&
        (a.attendanceStatus === 'reached' || a.attendanceStatus === 'late')
    );

    const totalBilled = projectAssignments.reduce((sum, a) => sum + a.productionRatePkr, 0);

    try {
      await updateDoc(doc(db, 'projects', project.id), {
        status: 'closed',
        approvedBy: user.uid,
        invoiceStatus: 'billed',
        totalBilledPkr: totalBilled,
        updatedAt: serverTimestamp(),
      });

      for (const a of projectAssignments) {
        if (!a.id) continue;
        await updateDoc(doc(db, 'assignments', a.id), {
          payoutStatus: 'earned_unpaid',
          updatedAt: serverTimestamp(),
        });
        await updateDoc(doc(db, 'artists', a.artistId), {
          totalEarned: increment(Math.round(a.artistRatePkr)),
          shootsCompleted: increment(1),
          updatedAt: serverTimestamp(),
        });
        if (a.artistCode && VALIDATION_PATTERNS.artistCode.test(a.artistCode)) {
          const pubRef = doc(db, 'public_verifications', a.artistCode);
          const pubSnap = await getDoc(pubRef);
          if (pubSnap.exists()) {
            await updateDoc(pubRef, {
              shootsCompleted: increment(1),
              updatedAt: serverTimestamp(),
            });
          }
        }
      }

      if ((project.shootDate || '') >= '2027-01-01' && projectAssignments.length > 0) {
        const statsRef = doc(db, 'public_stats', 'casting_progress');
        const statsSnap = await getDoc(statsRef).catch(() => null);
        let monthMap: Record<string, number> = {};
        if (statsSnap?.exists()) {
          const prevData = statsSnap.data() as PublicCastingStatsRecord;
          try {
            const parsed = JSON.parse(prevData.monthlyCountsJson || '{}');
            if (parsed && typeof parsed === 'object') {
              monthMap = parsed as Record<string, number>;
            }
          } catch {
            monthMap = {};
          }
        }
        const monthKey = /^\d{4}-\d{2}/.test(project.shootDate || '')
          ? (project.shootDate || '').slice(0, 7)
          : '2027-01';
        monthMap[monthKey] = (Number(monthMap[monthKey]) || 0) + projectAssignments.length;
        const total2027Plus = Object.values(monthMap).reduce(
          (sum, val) => sum + (Number(val) || 0),
          0
        );
        await setDoc(statsRef, {
          total2027Plus,
          monthlyCountsJson: JSON.stringify(monthMap),
          lastUpdatedDate: new Date().toISOString().slice(0, 10),
          updatedAt: serverTimestamp(),
        });
      }

      setBannerMsg(
        `Closure Approved for ${project.title}. Posted ${projectAssignments.length} attended artists to Payables & Billed ${formatPkr(totalBilled)} to Receivables.`
      );
      await loadWorkspaceData();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `projects/${project.id}`);
    }
  }

  async function handlePublishUpdate(e: FormEvent) {
    e.preventDefault();
    if (!updTitle.trim() || !updSummary.trim()) return;
    try {
      await addDoc(collection(db, 'updates'), {
        title: safeTruncate(updTitle, 180),
        category: updCategory,
        summary: safeTruncate(updSummary, 1500),
        dateLabel: safeTruncate(updDateLabel, 60),
        published: true,
        authorUid: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setUpdTitle('');
      setUpdSummary('');
      setBannerMsg('CMS Update published to public website.');
      await loadWorkspaceData();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'updates');
    }
  }

  async function handleAssignStaffRole(e: FormEvent) {
    e.preventDefault();
    setStaffFormError(null);
    if (!canManageRoles) return;

    const cleanUid = staffUidInput.trim();
    const cleanEmail = safeTruncate(staffEmailInput, 180);
    const cleanName = safeTruncate(staffNameInput || cleanEmail, 120);

    if (!cleanUid || !VALIDATION_PATTERNS.id.test(cleanUid)) {
      setStaffFormError(
        'Please select a signed-in user from the dropdown or enter a valid Firebase UID (letters, numbers, _ or - only, no spaces).'
      );
      return;
    }

    if (cleanEmail.length < 3 || !cleanEmail.includes('@')) {
      setStaffFormError('Please enter a valid email address.');
      return;
    }

    const staffRef = doc(db, 'staff_roles', cleanUid);
    let existingSnap;
    try {
      existingSnap = await getDoc(staffRef);
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `staff_roles/${cleanUid}`);
      return;
    }

    const dutiesNote = STAFF_ROLE_DEFINITIONS[staffRoleInput]?.duties || '';

    try {
      if (existingSnap.exists()) {
        await updateDoc(staffRef, {
          email: cleanEmail,
          displayName: cleanName,
          role: staffRoleInput,
          dutiesNote,
          active: true,
          assignedBy: user.uid,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(staffRef, {
          uid: cleanUid,
          email: cleanEmail,
          displayName: cleanName,
          role: staffRoleInput,
          dutiesNote,
          active: true,
          assignedBy: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      setStaffUidInput('');
      setStaffEmailInput('');
      setStaffNameInput('');
      setStaffFormError(null);
      setBannerMsg(`Assigned ${getStaffRoleLabel(staffRoleInput)} role to ${cleanName}.`);
      await loadWorkspaceData();
    } catch (error) {
      handleFirestoreError(
        error,
        existingSnap.exists() ? OperationType.UPDATE : OperationType.CREATE,
        `staff_roles/${cleanUid}`
      );
    }
  }

  async function handleCreateStaffAccount(e: FormEvent) {
    e.preventDefault();
    if (!canManageRoles) return;
    setNewStaffError(null);

    const cleanEmail = newStaffEmail.trim().toLowerCase();
    const cleanName = safeTruncate(newStaffName.trim() || cleanEmail.split('@')[0], 120);
    if (!cleanEmail.includes('@') || newStaffPassword.length < 6) {
      setNewStaffError('Enter a valid email address and a password of at least 6 characters.');
      return;
    }

    setNewStaffBusy(true);
    try {
      const created = await createStaffUserWithEmailPassword(
        cleanEmail,
        newStaffPassword,
        cleanName
      );
      const dutiesNote = STAFF_ROLE_DEFINITIONS[newStaffRole]?.duties || '';

      await setDoc(doc(db, 'staff_roles', created.uid), {
        uid: created.uid,
        email: created.email,
        displayName: cleanName,
        role: newStaffRole,
        dutiesNote,
        active: true,
        assignedBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (newStaffRole === 'owner' || newStaffMakeSuperAdmin) {
        await setDoc(doc(db, 'admins', created.uid), {
          uid: created.uid,
          email: created.email,
          label: cleanName,
          role: newStaffMakeSuperAdmin ? 'super_admin' : 'owner',
          createdAt: serverTimestamp(),
        });
      }

      setNewStaffEmail('');
      setNewStaffPassword('');
      setNewStaffName('');
      setNewStaffMakeSuperAdmin(false);
      setBannerMsg(
        `Created login account for ${cleanName} (${created.email}) as ${
          newStaffMakeSuperAdmin ? 'Super Admin' : getStaffRoleLabel(newStaffRole)
        }. They can now sign in with Email & Password.`
      );
      await loadWorkspaceData();
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/email-already-in-use') {
        setNewStaffError(
          'An account with this email already exists. Ask them to sign in once, then assign their role below.'
        );
      } else {
        setNewStaffError(
          err instanceof Error ? err.message : 'Unable to provision new staff login account.'
        );
      }
    } finally {
      setNewStaffBusy(false);
    }
  }

  async function handleToggleStaffActive(staff: StaffRoleRecord) {
    if (!canManageRoles || !staff.uid) return;
    try {
      await updateDoc(doc(db, 'staff_roles', staff.uid), {
        active: !staff.active,
        updatedAt: serverTimestamp(),
      });
      setBannerMsg(
        `${staff.displayName} is now ${!staff.active ? 'ACTIVE' : 'DISABLED'}.`
      );
      await loadWorkspaceData();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `staff_roles/${staff.uid}`);
    }
  }

  async function handleModerateTestimonial(
    item: VideoTestimonialRecord,
    nextStatus: VideoTestimonialStatus
  ) {
    if (!canTestimonials || !item.id) return;
    try {
      await updateDoc(doc(db, 'video_testimonials', item.id), {
        status: nextStatus,
        reviewedBy: safeTruncate(user.email || user.displayName || user.uid, 180),
        reviewedAtLabel: new Date().toISOString().slice(0, 10),
        updatedAt: serverTimestamp(),
      });
      setBannerMsg(
        `Testimonial by ${item.artistName} marked ${nextStatus.toUpperCase()}.`
      );
      await loadWorkspaceData();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `video_testimonials/${item.id}`);
    }
  }

  async function handleDeleteTestimonial(item: VideoTestimonialRecord) {
    if (!(superAdmin || owner) || !item.id) return;
    try {
      await deleteDoc(doc(db, 'video_testimonials', item.id));
      setBannerMsg(`Removed testimonial by ${item.artistName}.`);
      await loadWorkspaceData();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `video_testimonials/${item.id}`);
    }
  }

  async function handleAdminDatasetExport(
    dataset: 'financial' | 'artists' | 'projects',
    scope: 'filtered' | 'full',
    format: ExportFormat
  ) {
    setExportBusy(true);
    try {
      const todayStr = new Date().toISOString().slice(0, 10);

      if (dataset === 'financial') {
        const regFees = transactions.filter((t) => t.category === 'registration_fee');
        if (format === 'csv') {
          exportSheetRows(
            `bkta-financial-transactions-${scope}-${todayStr}`,
            'Financial_Transactions',
            buildFinancialTransactionRows(transactions),
            'csv'
          );
        } else {
          exportWorkbookSheets(
            `bkta-financial-accounts-pack-${todayStr}`,
            [
              {
                name: 'Income_Expense_Report',
                rows: buildIncomeExpenseSummaryRows(transactions),
              },
              {
                name: 'Transaction_History',
                rows: buildFinancialTransactionRows(transactions),
              },
              {
                name: 'Registration_Fees',
                rows: buildFinancialTransactionRows(regFees),
              },
              {
                name: 'Production_Billings',
                rows: buildProductionBillingRows(prodBillings),
              },
            ],
            'xlsx'
          );
        }
        setBannerMsg(`Exported Financial & Accounts dataset (${format.toUpperCase()}).`);
        return;
      }

      if (dataset === 'artists') {
        const targetArtists = scope === 'filtered' ? filteredDirectory : artists;
        const piiMap: Record<string, ArtistPIIRecord> = {};
        if (canSeePii) {
          const results = await Promise.all(
            targetArtists.map(async (a) => {
              if (!a.id) return null;
              try {
                const snap = await getDoc(doc(db, 'artists', a.id, 'private', 'pii'));
                if (!snap.exists()) return null;
                return [a.id, snap.data() as ArtistPIIRecord] as const;
              } catch {
                return null;
              }
            })
          );
          results.forEach((entry) => {
            if (entry) piiMap[entry[0]] = entry[1];
          });
        }
        const artistRows = buildArtistRows(
          targetArtists,
          piiMap,
          canSeePii,
          registeredUsers
        );
        if (format === 'csv') {
          exportSheetRows(
            `bkta-artists-database-${scope}-${todayStr}`,
            'Artists_Database',
            artistRows,
            'csv'
          );
        } else {
          const targetArtistIds = new Set(targetArtists.map((a) => a.id).filter(Boolean));
          const regFeeHistory = transactions.filter(
            (t) =>
              (t.category === 'registration_fee' ||
                t.category === 'certificate_fee' ||
                t.category === 'audition_fee') &&
              (scope === 'full' || (t.artistId && targetArtistIds.has(t.artistId)))
          );
          exportWorkbookSheets(
            `bkta-users-artists-pack-${scope}-${todayStr}`,
            [
              { name: 'Artists_Database', rows: artistRows },
              {
                name: 'Payment_Reg_History',
                rows: buildFinancialTransactionRows(regFeeHistory),
              },
              ...(registeredUsers.length > 0
                ? [
                    {
                      name: 'Portal_User_Accounts',
                      rows: registeredUsers.map((u) => ({
                        UID: u.uid,
                        Display_Name: u.displayName,
                        Email: u.email,
                        Portal_Role: u.portalRole,
                        Artist_ID: u.artistId || '',
                      })),
                    },
                  ]
                : []),
            ],
            'xlsx'
          );
        }
        setBannerMsg(
          `Exported ${targetArtists.length} artist records (${scope} · ${format.toUpperCase()}).`
        );
        return;
      }

      // dataset === 'projects'
      const targetProjects =
        scope === 'filtered' && filterCity !== 'All Cities'
          ? projects.filter((p) => p.city === filterCity)
          : projects;
      const targetProjectIds = new Set(targetProjects.map((p) => p.id).filter(Boolean));
      const targetAssignments =
        scope === 'filtered' && activeProjectId
          ? assignments.filter((a) => a.projectId === activeProjectId)
          : scope === 'filtered' && filterCity !== 'All Cities'
            ? assignments.filter((a) => targetProjectIds.has(a.projectId))
            : assignments;

      if (format === 'csv') {
        exportWorkbookSheets(
          `bkta-projects-casting-${scope}-${todayStr}`,
          [
            { name: 'Projects_Database', rows: buildProjectRows(targetProjects) },
            {
              name: 'Assignments_Attendance',
              rows: buildAssignmentRows(targetAssignments),
            },
          ],
          'csv'
        );
      } else {
        exportWorkbookSheets(
          `bkta-projects-casting-pack-${scope}-${todayStr}`,
          [
            { name: 'Projects_Database', rows: buildProjectRows(targetProjects) },
            {
              name: 'Production_Houses',
              rows: buildProductionLedgerRows(prodLedgers),
            },
            { name: 'Casting_Calls', rows: buildCastingCallRows(castingCalls) },
            { name: 'Studio_Auditions', rows: buildAuditionRows(auditions) },
            {
              name: 'Assignments_Attendance',
              rows: buildAssignmentRows(targetAssignments),
            },
          ],
          'xlsx'
        );
      }
      setBannerMsg(
        `Exported Projects & Casting datasets (${scope} · ${format.toUpperCase()}).`
      );
    } finally {
      setExportBusy(false);
    }
  }

  async function handleRecordManualCashPayment(e: FormEvent) {
    e.preventDefault();
    if (!canWriteAccounts) return;
    const matchedArtist = artists.find((a) => a.id === cashArtistId) || null;
    const resolvedPartyName = safeTruncate(
      cashPartyName.trim() || matchedArtist?.fullName || '',
      160
    );
    const cleanAmount = Math.round(Number(cashAmount));
    if (!resolvedPartyName || !Number.isFinite(cleanAmount) || cleanAmount <= 0) {
      setBannerMsg('Enter a valid artist/payer name and cash amount greater than PKR 0.');
      return;
    }

    const rawRef =
      cashRefInput.trim() || `BKTA-CASH-${Date.now().toString(36).toUpperCase()}`;
    const safeTxRef = VALIDATION_PATTERNS.id.test(rawRef)
      ? rawRef.slice(0, 80)
      : `BKTA-CASH-${Date.now().toString(36).toUpperCase()}`;
    const safeDate = cashDate.trim() || new Date().toISOString().slice(0, 10);

    const discountApplied =
      cashCategory === 'registration_fee' && superAdmin
        ? Math.max(0, pricing.standardFeePkr - cleanAmount)
        : 0;

    setCashBusy(true);
    try {
      await setDoc(doc(collection(db, 'transactions'), safeTxRef), {
        txRef: safeTxRef,
        direction: 'inflow',
        category: cashCategory,
        account: 'Petty Cash',
        amountPkr: cleanAmount,
        status: 'completed',
        ...(matchedArtist?.id ? { artistId: matchedArtist.id } : {}),
        ...(matchedArtist?.uid ? { artistUid: matchedArtist.uid } : {}),
        partyName: resolvedPartyName,
        mobileAccount: safeTruncate(cashMobile, 30),
        notes: safeTruncate(
          cashNotes.trim() ||
            `Physical cash received at office${matchedArtist?.artistCode ? ` (${matchedArtist.artistCode})` : ''}${
              discountApplied > 0 && cashDiscountNote.trim()
                ? ` · Discount (${cashDiscountNote.trim()})`
                : ''
            }`,
          500
        ),
        txDate: safeDate,
        recordedBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (matchedArtist?.id && cashCategory === 'registration_fee') {
        await updateDoc(doc(db, 'artists', matchedArtist.id), {
          registrationFeeStatus: 'paid',
          registrationFeeAmount: cleanAmount,
          paymentMethod: 'Cash',
          ...(superAdmin && discountApplied > 0
            ? {
                discountAppliedPkr: discountApplied,
                discountApprovedBy: user.email || BKTA_AGENCY_INFO.superAdminName,
                ...(cashDiscountNote.trim()
                  ? { discountReason: safeTruncate(cashDiscountNote, 200) }
                  : {}),
              }
            : {}),
          updatedAt: serverTimestamp(),
        });
      } else if (
        matchedArtist?.artistCode &&
        cashCategory === 'certificate_fee' &&
        (canApprovals || canCast || canAttendance)
      ) {
        await updateDoc(doc(db, 'public_verifications', matchedArtist.artistCode), {
          certificateIssued: true,
          updatedAt: serverTimestamp(),
        });
      }

      setBannerMsg(
        `Recorded ${formatPkr(cleanAmount)} physical cash from ${resolvedPartyName} (${safeTxRef}) into Petty Cash & Daily Accounts.${
          matchedArtist?.referredByUid && !matchedArtist.referralRewardPaid
            ? ' Referral eligible for approval via Pay Referral.'
            : ''
        }`
      );
      setCashArtistId('');
      setCashPartyName('');
      setCashMobile('');
      setCashRefInput('');
      setCashNotes('');
      setCashDiscountNote('');
      await loadWorkspaceData();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `transactions/${safeTxRef}`);
    } finally {
      setCashBusy(false);
    }
  }

  async function handleConfirmPendingCashSlip(tx: TransactionRecord) {
    if (!canWriteAccounts) return;
    setCashBusy(true);
    try {
      await updateDoc(doc(db, 'transactions', tx.txRef), {
        status: 'completed',
        notes: safeTruncate(`${tx.notes || tx.account} · Confirmed by Accounts Desk`, 500),
        updatedAt: serverTimestamp(),
      });
      if (tx.artistId && tx.category === 'registration_fee') {
        await updateDoc(doc(db, 'artists', tx.artistId), {
          registrationFeeStatus: 'paid',
          registrationFeeAmount: tx.amountPkr,
          paymentMethod: accountToPaymentMethod(tx.account),
          updatedAt: serverTimestamp(),
        });
      } else if (tx.artistId && tx.category === 'certificate_fee') {
        const matchedArtist = artists.find((a) => a.id === tx.artistId);
        if (matchedArtist?.artistCode) {
          await updateDoc(doc(db, 'public_verifications', matchedArtist.artistCode), {
            certificateIssued: true,
            updatedAt: serverTimestamp(),
          });
        }
      }
      setBannerMsg(`Confirmed ${formatPkr(tx.amountPkr)} (${tx.txRef}) in ${tx.account}.`);
      await loadWorkspaceData();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `transactions/${tx.txRef}`);
    } finally {
      setCashBusy(false);
    }
  }

  const filteredDirectory = useMemo(() => {
    const q = talentSearch.trim().toLowerCase();
    if (!q) return artists;
    return artists.filter(
      (a) =>
        a.fullName.toLowerCase().includes(q) ||
        a.artistCode.toLowerCase().includes(q) ||
        a.city.toLowerCase().includes(q) ||
        (a.performanceTags || []).some((tag) => tag.toLowerCase().includes(q))
    );
  }, [artists, talentSearch]);

  const adAssignments = useMemo(() => {
    const q = adQrLookup.trim().toLowerCase();
    return assignments.filter((a) => {
      if (adProjectId && a.projectId !== adProjectId) return false;
      if (a.offerStatus === 'declined') return false;
      if (q) {
        return (
          a.artistName.toLowerCase().includes(q) ||
          (a.artistCode || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [assignments, adProjectId, adQrLookup]);

  const pendingClosureProjects = useMemo(
    () => projects.filter((p) => p.status === 'pending_closure'),
    [projects]
  );

  const cashArtistOptions = useMemo(() => {
    const q = cashArtistSearch.trim().toLowerCase();
    if (!q) return artists;
    return artists.filter(
      (a) =>
        a.fullName.toLowerCase().includes(q) ||
        a.artistCode.toLowerCase().includes(q) ||
        a.city.toLowerCase().includes(q)
    );
  }, [artists, cashArtistSearch]);

  const cashLogTransactions = useMemo(
    () =>
      transactions.filter(
        (t) => t.direction === 'inflow' && t.account === 'Petty Cash'
      ),
    [transactions]
  );

  const completedCashTotal = useMemo(
    () =>
      cashLogTransactions
        .filter((t) => t.status === 'completed')
        .reduce((sum, t) => sum + t.amountPkr, 0),
    [cashLogTransactions]
  );

  const pendingCashSlips = useMemo(
    () => cashLogTransactions.filter((t) => t.status === 'pending'),
    [cashLogTransactions]
  );

  function exportCashLogCsv() {
    const csvCell = (val: string | number | undefined | null) =>
      `"${(val == null ? '' : String(val)).replace(/"/g, '""')}"`;

    const header = ['Date', 'Receipt_Ref', 'Artist_Or_Party', 'Purpose', 'Status', 'Amount_PKR', 'Notes'];
    const rows = cashLogTransactions.map((tx) =>
      [
        csvCell(tx.txDate),
        csvCell(tx.txRef),
        csvCell(tx.partyName),
        csvCell(tx.category.replace(/_/g, ' ')),
        csvCell(tx.status.toUpperCase()),
        String(tx.amountPkr),
        csvCell(tx.notes || ''),
      ].join(',')
    );
    const blob = new Blob(['\uFEFF' + [header.join(','), ...rows].join('\r\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `bkta-physical-cash-log-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  const monthlyReportData = useMemo(() => {
    const completed = transactions.filter((t) => t.status === 'completed');

    interface Bucket {
      key: string;
      easypaisaIn: number;
      easypaisaOut: number;
      easypaisaCount: number;
      jazzcashIn: number;
      jazzcashOut: number;
      jazzcashCount: number;
      cashIn: number;
      cashOut: number;
      cashCount: number;
      bankIn: number;
      bankOut: number;
      totalIn: number;
      totalOut: number;
      netBalance: number;
    }

    const createBucket = (key: string): Bucket => ({
      key,
      easypaisaIn: 0,
      easypaisaOut: 0,
      easypaisaCount: 0,
      jazzcashIn: 0,
      jazzcashOut: 0,
      jazzcashCount: 0,
      cashIn: 0,
      cashOut: 0,
      cashCount: 0,
      bankIn: 0,
      bankOut: 0,
      totalIn: 0,
      totalOut: 0,
      netBalance: 0,
    });

    const addTxToBucket = (b: Bucket, tx: TransactionRecord) => {
      const amt = tx.amountPkr || 0;
      const isIn = tx.direction === 'inflow';
      if (isIn) b.totalIn += amt;
      else b.totalOut += amt;

      if (tx.account === 'Easypaisa Merchant') {
        if (isIn) {
          b.easypaisaIn += amt;
          b.easypaisaCount += 1;
        } else {
          b.easypaisaOut += amt;
        }
      } else if (tx.account === 'JazzCash Merchant') {
        if (isIn) {
          b.jazzcashIn += amt;
          b.jazzcashCount += 1;
        } else {
          b.jazzcashOut += amt;
        }
      } else if (tx.account === 'Petty Cash') {
        if (isIn) {
          b.cashIn += amt;
          b.cashCount += 1;
        } else {
          b.cashOut += amt;
        }
      } else {
        if (isIn) b.bankIn += amt;
        else b.bankOut += amt;
      }
      b.netBalance = b.totalIn - b.totalOut;
    };

    const monthMap = new Map<string, Bucket>();
    const dayMap = new Map<string, Bucket>();

    for (const tx of completed) {
      const mKey = (tx.txDate || '').slice(0, 7) || 'Unknown';
      if (!monthMap.has(mKey)) monthMap.set(mKey, createBucket(mKey));
      addTxToBucket(monthMap.get(mKey)!, tx);

      if (!reportMonth || mKey === reportMonth) {
        const dKey = tx.txDate || 'Unknown';
        if (!dayMap.has(dKey)) dayMap.set(dKey, createBucket(dKey));
        addTxToBucket(dayMap.get(dKey)!, tx);
      }
    }

    const monthlyRows = Array.from(monthMap.values()).sort((a, b) =>
      b.key.localeCompare(a.key)
    );
    const dailyRows = Array.from(dayMap.values()).sort((a, b) =>
      b.key.localeCompare(a.key)
    );

    const activeSummary = createBucket(reportMonth || 'ALL');
    let pendingCashPkr = 0;
    let pendingCashCount = 0;
    for (const tx of transactions) {
      if (tx.status === 'pending' && tx.direction === 'inflow' && tx.account === 'Petty Cash') {
        if (!reportMonth || (tx.txDate || '').startsWith(reportMonth)) {
          pendingCashPkr += tx.amountPkr || 0;
          pendingCashCount += 1;
        }
      }
    }

    for (const tx of completed) {
      if (!reportMonth || (tx.txDate || '').startsWith(reportMonth)) {
        addTxToBucket(activeSummary, tx);
      }
    }

    const todayIso = new Date().toISOString().slice(0, 10);
    const todayBucket = dayMap.get(todayIso) || createBucket(todayIso);

    const bankInCount = completed.filter(
      (tx) =>
        tx.direction === 'inflow' &&
        tx.account !== 'Easypaisa Merchant' &&
        tx.account !== 'JazzCash Merchant' &&
        tx.account !== 'Petty Cash' &&
        (!reportMonth || (tx.txDate || '').startsWith(reportMonth))
    ).length;

    const primaryChannelsTotal =
      activeSummary.easypaisaIn + activeSummary.jazzcashIn + activeSummary.cashIn;
    const totalRevenueIn = activeSummary.totalIn;

    const channelAuditRows = [
      {
        id: 'cash',
        label: 'Cash (Petty Cash)',
        note: 'Physical cash collected at office counter',
        receipts: activeSummary.cashCount,
        pendingCount: pendingCashCount,
        pendingPkr: pendingCashPkr,
        revenue: activeSummary.cashIn,
        outflow: activeSummary.cashOut,
        net: activeSummary.cashIn - activeSummary.cashOut,
        sharePct: totalRevenueIn > 0 ? Math.round((activeSummary.cashIn / totalRevenueIn) * 100) : 0,
      },
      {
        id: 'easypaisa',
        label: 'Easypaisa Merchant',
        note: 'Wallet transfers & registration receipts',
        receipts: activeSummary.easypaisaCount,
        pendingCount: 0,
        pendingPkr: 0,
        revenue: activeSummary.easypaisaIn,
        outflow: activeSummary.easypaisaOut,
        net: activeSummary.easypaisaIn - activeSummary.easypaisaOut,
        sharePct:
          totalRevenueIn > 0 ? Math.round((activeSummary.easypaisaIn / totalRevenueIn) * 100) : 0,
      },
      {
        id: 'jazzcash',
        label: 'JazzCash Merchant',
        note: 'Wallet transfers & registration receipts',
        receipts: activeSummary.jazzcashCount,
        pendingCount: 0,
        pendingPkr: 0,
        revenue: activeSummary.jazzcashIn,
        outflow: activeSummary.jazzcashOut,
        net: activeSummary.jazzcashIn - activeSummary.jazzcashOut,
        sharePct:
          totalRevenueIn > 0 ? Math.round((activeSummary.jazzcashIn / totalRevenueIn) * 100) : 0,
      },
      {
        id: 'bank',
        label: 'Bank (Meezan / HBL)',
        note: 'Production receivables & direct IBFT',
        receipts: bankInCount,
        pendingCount: 0,
        pendingPkr: 0,
        revenue: activeSummary.bankIn,
        outflow: activeSummary.bankOut,
        net: activeSummary.bankIn - activeSummary.bankOut,
        sharePct: totalRevenueIn > 0 ? Math.round((activeSummary.bankIn / totalRevenueIn) * 100) : 0,
      },
    ];

    return {
      monthlyRows,
      dailyRows,
      activeSummary,
      todayBucket,
      todayIso,
      channelAuditRows,
      pendingCashCount,
      pendingCashPkr,
      primaryChannelsTotal,
    };
  }, [transactions, reportMonth]);

  function exportMonthlyReportCsv() {
    const header = [
      'Period',
      'Easypaisa_In_PKR',
      'JazzCash_In_PKR',
      'Cash_In_PKR',
      'Bank_In_PKR',
      'Total_Inflow_PKR',
      'Total_Outflow_PKR',
      'Net_Balance_PKR',
    ];
    const rows = monthlyReportData.dailyRows.map((r) => [
      r.key,
      String(r.easypaisaIn),
      String(r.jazzcashIn),
      String(r.cashIn),
      String(r.bankIn),
      String(r.totalIn),
      String(r.totalOut),
      String(r.netBalance),
    ]);
    const csv = [header.join(','), ...rows.map((line) => line.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bkta-monthly-audit-${reportMonth || 'all-months'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const pendingProdRegsCount = prodRegistrations.filter(
    (r) => r.status === 'pending_approval'
  ).length;
  const pendingTalentReqCount = talentRequests.filter(
    (r) => r.status === 'pending_owner_review'
  ).length;

  const navTabs: { id: WorkspaceTab; label: string; allowed: boolean }[] = [
    { id: 'talent', label: `Talent, Tags & Ratings (${artists.length})`, allowed: canViewTalent },
    { id: 'casting', label: 'Smart Casting', allowed: canCast },
    { id: 'audition_alerts', label: 'Audition Alerts (WA/SMS)', allowed: canCast || isReceptionist },
    { id: 'attendance', label: 'Talent Manager & Pack-Up', allowed: canAttendance },
    {
      id: 'approvals',
      label: `Owner Approvals (${pendingClosureProjects.length + pendingProdRegsCount + pendingTalentReqCount})`,
      allowed: canApprovals,
    },
    { id: 'accounts', label: 'Daily Accounts', allowed: canViewAccounts },
    { id: 'cash_log', label: `Cash Payment (${cashLogTransactions.length})`, allowed: canWriteAccounts },
    { id: 'monthly_audit', label: 'Monthly Audit', allowed: canViewAccounts },
    { id: 'prod_billing', label: 'Prod. Ledgers & Billing', allowed: canProdBilling },
    { id: 'hr', label: 'HR & Agreements', allowed: canHr },
    { id: 'growth_social', label: 'Growth & Social Center', allowed: canGrowthSocial },
    {
      id: 'testimonials',
      label: `Testimonials (${testimonials.filter((t) => t.status === 'pending').length})`,
      allowed: canTestimonials,
    },
    { id: 'company_settings', label: 'Company Profile & Settings', allowed: canCompanySettings },
    { id: 'cms_roles', label: 'CMS & Staff Roles', allowed: canCms || canManageRoles || isAgencyManager },
    { id: 'android_app', label: 'Android App & Sync', allowed: true },
  ];

  if (!hasAuthorizedRole) {
    return (
      <section className="max-w-3xl mx-auto px-4 sm:px-5 py-12">
        <div className="bkta-glass border border-[#E11D48]/50 p-6 sm:p-8 space-y-3">
          <p className="text-xs uppercase tracking-[0.2em] text-rose-300 font-semibold">
            Access Restricted
          </p>
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#F3E5AB]">
            Active Staff or Admin Role Required
          </h2>
          <p className="text-xs text-[#A8A6B3] leading-relaxed">
            Signed in as <span className="text-[#F7F3E8] font-semibold">{user.email}</span> (UID:{' '}
            <span className="font-mono text-[#F3E5AB]">{user.uid}</span>), which does not currently
            hold an active BKTA staff or executive role.
          </p>
        </div>
      </section>
    );
  }

  const roleHeaderLabel = superAdmin
    ? `Super Admin · ${settings.superAdminName} (Full System Override)`
    : owner
      ? `Executive Owner · ${settings.proprietorName}`
      : `Staff Workspace · ${getStaffRoleLabel(effectiveRole as StaffRoleType)}`;

  const roleDutiesText = superAdmin
    ? 'Full system override across all departments, discretionary fee discounts, transaction reversal audit log, duty assignments and role governance.'
    : STAFF_ROLE_DEFINITIONS[effectiveRole as StaffRoleType]?.duties || '';

  const portalSearchSession: ResolvedSessionContext = {
    user,
    isSuperAdmin: superAdmin,
    isOwner: owner,
    isAdmin,
    staffRole,
    artistProfile: null,
  };

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-5 py-6 sm:py-8 space-y-6">
      <div className="no-print flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[#D4AF37]/25 pb-4">
        <div className="space-y-1">
          <p className="text-xs uppercase tracking-[0.2em] text-[#D4AF37] font-semibold flex items-center gap-1.5">
            {(superAdmin || owner) && <Crown className="w-3.5 h-3.5 text-[#D4AF37]" />}
            {roleHeaderLabel}
          </p>
          <h2 className="font-display text-3xl sm:text-4xl font-bold text-[#F3E5AB]">
            BKTA Operations &amp; Accounts Control
          </h2>
          {roleDutiesText && (
            <p className="text-[11px] text-[#A8A6B3] max-w-4xl">{roleDutiesText}</p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {canViewTalent && (
            <HeaderArtistQuickSearch
              session={portalSearchSession}
              onNavigate={(h) => {
                window.location.hash = h;
              }}
              onOpenInStaffPortal={(artistId) => {
                const found = artists.find((a) => a.id === artistId || a.uid === artistId);
                if (found) {
                  setTab('talent');
                  setTalentSearch(found.artistCode);
                  void inspectArtist(found);
                }
              }}
            />
          )}
          <button
            type="button"
            onClick={() => setExportCenterOpen((prev) => !prev)}
            className={`min-h-[40px] inline-flex items-center gap-1.5 border px-3.5 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 ${
              exportCenterOpen
                ? 'bkta-gold-gradient text-[#070709] border-[#D4AF37] font-bold'
                : 'border-[#D4AF37]/45 bg-[#111116] text-[#F3E5AB] hover:border-[#D4AF37]'
            }`}
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Export Excel / CSV
          </button>
          <button
            type="button"
            onClick={() => loadWorkspaceData()}
            className="w-full sm:w-auto min-h-[40px] border border-[#D4AF37]/30 bg-[#111116] text-xs text-[#F3E5AB] px-4 py-2 cursor-pointer hover:border-[#D4AF37] shrink-0 whitespace-nowrap"
          >
            {loading ? 'Syncing Live...' : 'Refresh Live Data'}
          </button>
        </div>
      </div>

      {/* Collapsible Master Excel (.xlsx) & CSV Export Center */}
      {exportCenterOpen && (
        <div className="no-print bkta-glass border border-[#D4AF37]/45 border-t-2 border-t-[#D4AF37] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D4AF37]/20 pb-3">
            <div>
              <h3 className="font-display text-xl font-bold text-[#F3E5AB] flex items-center gap-2">
                <Download className="w-4 h-4 text-[#D4AF37]" /> Admin &amp; Staff Data Export Center
              </h3>
              <p className="text-[11px] text-[#A8A6B3]">
                Download clean Microsoft Excel (.xlsx) workbooks or UTF-8 CSV spreadsheets for full records or active filtered views.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setExportCenterOpen(false)}
              className="text-xs text-[#A8A6B3] hover:text-[#F7F3E8] underline cursor-pointer"
            >
              Hide Panel
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            {canViewAccounts && (
              <div className="bg-[#070709] border border-[#D4AF37]/25 p-4 space-y-2.5">
                <div className="font-semibold text-[#F3E5AB]">1. Financial &amp; Accounts Pack</div>
                <p className="text-[11px] text-[#A8A6B3]">
                  Ledgers, Daily Accounts, Income &amp; Expense, Registration Fees, Transaction History &amp; Production Billings.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={exportBusy}
                    onClick={() => void handleAdminDatasetExport('financial', 'full', 'xlsx')}
                    className="flex-1 min-h-[36px] bkta-gold-gradient text-[#070709] font-bold px-3 py-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  >
                    Full Workbook (.xlsx)
                  </button>
                  <button
                    type="button"
                    disabled={exportBusy}
                    onClick={() => void handleAdminDatasetExport('financial', 'full', 'csv')}
                    className="flex-1 min-h-[36px] border border-[#D4AF37]/40 text-[#F3E5AB] px-3 py-1.5 cursor-pointer hover:border-[#D4AF37] disabled:opacity-50 whitespace-nowrap"
                  >
                    Transactions (.csv)
                  </button>
                </div>
              </div>
            )}

            {canViewTalent && (
              <div className="bg-[#070709] border border-[#D4AF37]/25 p-4 space-y-2.5">
                <div className="font-semibold text-[#F3E5AB]">2. Registered Users &amp; Artists DB</div>
                <p className="text-[11px] text-[#A8A6B3]">
                  Profiles, categories, status{canSeePii ? ', verified contact & CNIC details' : ''} and registration payment history.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={exportBusy}
                    onClick={() => void handleAdminDatasetExport('artists', 'filtered', 'xlsx')}
                    className="flex-1 min-h-[36px] bkta-gold-gradient text-[#070709] font-bold px-3 py-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  >
                    Filtered (.xlsx)
                  </button>
                  <button
                    type="button"
                    disabled={exportBusy}
                    onClick={() => void handleAdminDatasetExport('artists', 'full', 'xlsx')}
                    className="flex-1 min-h-[36px] border border-[#D4AF37]/50 text-[#F3E5AB] px-3 py-1.5 cursor-pointer hover:border-[#D4AF37] disabled:opacity-50 whitespace-nowrap"
                  >
                    Full DB (.xlsx)
                  </button>
                  <button
                    type="button"
                    disabled={exportBusy}
                    onClick={() => void handleAdminDatasetExport('artists', 'filtered', 'csv')}
                    className="w-full min-h-[34px] border border-[#D4AF37]/30 text-[#A8A6B3] hover:text-[#F7F3E8] px-3 py-1 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  >
                    Download Filtered (.csv)
                  </button>
                </div>
              </div>
            )}

            <div className="bg-[#070709] border border-[#D4AF37]/25 p-4 space-y-2.5">
              <div className="font-semibold text-[#F3E5AB]">3. Projects &amp; Casting Operations</div>
              <p className="text-[11px] text-[#A8A6B3]">
                Projects, Production Houses, Casting Calls, Audition Records, Assignments &amp; Shoot Attendance.
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={exportBusy}
                  onClick={() => void handleAdminDatasetExport('projects', 'filtered', 'xlsx')}
                  className="flex-1 min-h-[36px] bkta-gold-gradient text-[#070709] font-bold px-3 py-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  Filtered (.xlsx)
                </button>
                <button
                  type="button"
                  disabled={exportBusy}
                  onClick={() => void handleAdminDatasetExport('projects', 'full', 'xlsx')}
                  className="flex-1 min-h-[36px] border border-[#D4AF37]/50 text-[#F3E5AB] px-3 py-1.5 cursor-pointer hover:border-[#D4AF37] disabled:opacity-50 whitespace-nowrap"
                >
                  Full DB (.xlsx)
                </button>
                <button
                  type="button"
                  disabled={exportBusy}
                  onClick={() => void handleAdminDatasetExport('projects', 'full', 'csv')}
                  className="w-full min-h-[34px] border border-[#D4AF37]/30 text-[#A8A6B3] hover:text-[#F7F3E8] px-3 py-1 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  Download Full (.csv)
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab Strip */}
      <div className="no-print flex overflow-x-auto sm:flex-wrap gap-2 pb-1 -mx-1 px-1">
        {navTabs
          .filter((t) => t.allowed)
          .map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`min-h-[42px] px-3.5 py-2 text-xs font-semibold border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                tab === t.id
                  ? 'bkta-gold-gradient text-[#070709] border-[#D4AF37] font-bold'
                  : 'bkta-glass text-[#A8A6B3] border-[#D4AF37]/25 hover:border-[#D4AF37] hover:text-[#F7F3E8]'
              }`}
            >
              {t.label}
            </button>
          ))}
      </div>

      {bannerMsg && (
        <div className="no-print border border-emerald-500/60 bg-emerald-950/40 px-4 py-3 text-xs text-emerald-200 flex items-center justify-between">
          <span>{bannerMsg}</span>
          <button
            type="button"
            onClick={() => setBannerMsg(null)}
            className="text-emerald-300 underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* TAB 1: TALENT DIRECTORY, PERFORMANCE TAGS, STUDIO AUDITIONS & INTERNAL RATING RUBRIC */}
      {tab === 'talent' && canViewTalent && (
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
          <div className="lg:col-span-3 space-y-4">
            <div className="flex items-center gap-2 bkta-glass border border-[#D4AF37]/30 px-3 py-2.5">
              <Search className="w-4 h-4 text-[#D4AF37]" />
              <input
                value={talentSearch}
                onChange={(e) => setTalentSearch(e.target.value)}
                placeholder="Search by Name, BKTA Code, City, or Performance Tag..."
                className="flex-1 bg-transparent text-xs text-[#F7F3E8] outline-none"
              />
            </div>

            <div className="bkta-glass border border-[#D4AF37]/25 divide-y divide-[#D4AF37]/15 max-h-[680px] overflow-y-auto">
              {filteredDirectory.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => inspectArtist(a)}
                  className={`w-full text-left p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-4 cursor-pointer hover:bg-[#070709]/60 transition-colors ${
                    selectedArtist?.id === a.id ? 'bg-[#070709] border-l-2 border-l-[#D4AF37]' : ''
                  }`}
                >
                  <div className="space-y-1 min-w-0">
                    <div className="font-semibold text-sm text-[#F7F3E8] flex flex-wrap items-center gap-2">
                      <span>{a.fullName}</span>
                      <span className="font-mono text-xs text-[#D4AF37]">{a.artistCode}</span>
                    </div>
                    <div className="text-xs text-[#A8A6B3]">
                      {a.area ? `${a.area}, ` : ''}
                      {a.city} · Age {a.age} · {a.gender}
                      {formatHeightDisplay(a.heightFeet, a.heightCm)
                        ? ` · ${formatHeightDisplay(a.heightFeet, a.heightCm)}`
                        : ''}{' '}
                      · {a.dialogueType} · {a.experienceTier} ({a.growthTier})
                    </div>
                    {a.performanceTags && a.performanceTags.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-0.5">
                        {a.performanceTags.map((tag) => (
                          <span
                            key={tag}
                            className="px-2 py-0.5 text-[10px] border border-[#D4AF37]/35 bg-[#D4AF37]/10 text-[#F3E5AB]"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="sm:text-right text-xs shrink-0 flex sm:block items-center justify-between gap-3">
                    <div className="font-mono text-[#F3E5AB] tabular-nums">
                      ★ {a.rating.toFixed(1)} · {a.shootsCompleted} shoots
                    </div>
                    <div
                      className={
                        a.verificationStatus === 'verified' ? 'text-emerald-400' : 'text-[#A8A6B3]'
                      }
                    >
                      {a.verificationStatus.replace(/_/g, ' ')}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div className="lg:col-span-2 bkta-glass border border-[#D4AF37]/25 p-5 sm:p-6 h-fit space-y-5">
            {!selectedArtist ? (
              <p className="text-xs text-[#A8A6B3]">
                Select any registered artist on the left to inspect PII, assign Performance Tags
                for the Casting Directory, manage Studio Auditions, or score the 4-criteria
                Internal Talent Rating Rubric.
              </p>
            ) : (
              <>
                <form onSubmit={handleSaveArtistReview} className="space-y-4">
                  <div className="border-b border-[#D4AF37]/20 pb-3">
                    <div className="font-mono text-xs text-[#D4AF37]">
                      {selectedArtist.artistCode}
                    </div>
                    <h3 className="font-display text-2xl font-bold text-[#F7F3E8]">
                      {selectedArtist.fullName}
                    </h3>
                    <p className="text-xs text-[#A8A6B3]">
                      Skills: {selectedArtist.skills.join(', ')} · Languages:{' '}
                      {selectedArtist.languages.join(', ')}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-mono text-[#F3E5AB]">
                        Fee: {selectedArtist.registrationFeeStatus.replace(/_/g, ' ')} ·{' '}
                        {selectedArtist.paymentMethod || 'Pending'} (
                        {formatPkr(selectedArtist.registrationFeeAmount || pricing.activeFeePkr)})
                      </span>
                      <div className="flex flex-wrap gap-2">
                        {canWriteAccounts && selectedArtist.registrationFeeStatus !== 'paid' && (
                          <button
                            type="button"
                            onClick={handleConfirmArtistCash}
                            className="bg-emerald-500 text-[#070709] font-bold px-3 py-1.5 text-xs cursor-pointer hover:bg-emerald-400"
                          >
                            Confirm Payment
                          </button>
                        )}
                        {canWriteAccounts &&
                          selectedArtist.registrationFeeStatus === 'paid' &&
                          selectedArtist.referredByUid &&
                          selectedArtist.referredByUid !== selectedArtist.uid &&
                          !selectedArtist.referralRewardPaid && (
                            <button
                              type="button"
                              onClick={() => handlePayArtistReferral(selectedArtist)}
                              className="bkta-gold-gradient text-[#070709] font-bold px-3 py-1.5 text-xs cursor-pointer hover:brightness-110"
                            >
                              Pay Referral ({formatPkr(BKTA_AGENCY_INFO.referralCommissionPkr)})
                            </button>
                          )}
                      </div>
                    </div>
                  </div>

                  {canSeePii && selectedArtistPii ? (
                    <div className="bg-[#070709] border border-[#D4AF37]/25 p-3 text-xs space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#D4AF37] font-semibold">Verified PII Record</span>
                        {!superAdmin && (
                          <span className="inline-flex items-center gap-1 text-[10px] text-[#A8A6B3]">
                            <Lock className="w-3 h-3 text-[#D4AF37]" /> CNIC locked — Super Admin only
                          </span>
                        )}
                      </div>
                      <div>Father/Husband: {selectedArtistPii.fatherOrHusbandName}</div>
                      <div className="font-mono">
                        CNIC: {selectedArtistPii.cnic || selectedArtistPii.maskedCnic} · Mobile:{' '}
                        {selectedArtistPii.mobile1}
                      </div>
                      <div>Address: {selectedArtistPii.residentialAddress || 'Not specified'}</div>

                      {superAdmin && (
                        <div className="pt-2 border-t border-[#D4AF37]/20 space-y-2">
                          <div className="text-[11px] font-semibold text-[#F3E5AB]">
                            Super Admin Exclusive: Edit Registered CNIC
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <input
                              value={editArtistCnic}
                              onChange={(e) => setEditArtistCnic(formatCnicInput(e.target.value))}
                              maxLength={15}
                              placeholder="XXXXX-XXXXXXX-X"
                              className="flex-1 min-w-[170px] bg-[#111116] border border-[#D4AF37]/40 px-2.5 py-1.5 font-mono text-xs text-[#F7F3E8]"
                            />
                            <button
                              type="button"
                              disabled={cnicSaveBusy}
                              onClick={() => void handleSuperAdminSaveCnic()}
                              className="bkta-gold-gradient text-[#070709] font-bold px-3 py-1.5 text-xs cursor-pointer hover:brightness-110 disabled:opacity-55"
                            >
                              {cnicSaveBusy ? 'Updating CNIC...' : 'Update CNIC'}
                            </button>
                          </div>
                          {cnicSaveNotice && (
                            <div
                              className={`text-[11px] ${
                                cnicSaveNotice.type === 'ok' ? 'text-emerald-400' : 'text-rose-300'
                              }`}
                            >
                              {cnicSaveNotice.text}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="text-[11px] text-[#A8A6B3] italic">
                      CNIC &amp; residential PII strictly isolated from non-registration roles.
                    </div>
                  )}

                  {/* Full Verification, Profile Identity & Performance Tags (Super Admin / Owner / Agency Mgr / Reg Officer) */}
                  {(superAdmin || owner || isAgencyManager || isRegOfficer) && (
                    <>
                      <div className="bg-[#070709] border border-[#D4AF37]/25 p-3 space-y-3 text-xs">
                        <div className="font-semibold text-[#D4AF37]">
                          Artist Core Profile (Editable)
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <label className="block text-[#A8A6B3]">
                            Full Name *
                            <input
                              value={editArtistFullName}
                              onChange={(e) => setEditArtistFullName(e.target.value)}
                              maxLength={MAX_LENGTHS.fullName}
                              className="mt-1 w-full bg-[#111116] border border-[#D4AF37]/30 px-2.5 py-1.5 text-xs text-[#F7F3E8]"
                            />
                          </label>
                          {selectedArtistPii && (
                            <label className="block text-[#A8A6B3]">
                              Father / Husband Name
                              <input
                                value={editArtistFatherName}
                                onChange={(e) => setEditArtistFatherName(e.target.value)}
                                maxLength={MAX_LENGTHS.fullName}
                                className="mt-1 w-full bg-[#111116] border border-[#D4AF37]/30 px-2.5 py-1.5 text-xs text-[#F7F3E8]"
                              />
                            </label>
                          )}
                          <label className="block text-[#A8A6B3]">
                            City
                            <select
                              value={editArtistCity}
                              onChange={(e) => setEditArtistCity(e.target.value)}
                              className="mt-1 w-full bg-[#111116] border border-[#D4AF37]/30 px-2 py-1.5 text-xs text-[#F7F3E8]"
                            >
                              {PAKISTAN_CITIES.map((c) => (
                                <option key={c} value={c}>
                                  {c}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="block text-[#A8A6B3]">
                            Area / Locality
                            {editArtistCity === 'Karachi' ? (
                              <select
                                value={editArtistArea}
                                onChange={(e) => setEditArtistArea(e.target.value)}
                                className="mt-1 w-full bg-[#111116] border border-[#D4AF37]/30 px-2 py-1.5 text-xs text-[#F7F3E8]"
                              >
                                {KARACHI_AREA_OPTIONS.map((ar) => (
                                  <option key={ar} value={ar}>
                                    {ar}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <input
                                value={editArtistArea}
                                onChange={(e) => setEditArtistArea(e.target.value)}
                                maxLength={80}
                                placeholder="Area / Town"
                                className="mt-1 w-full bg-[#111116] border border-[#D4AF37]/30 px-2.5 py-1.5 text-xs text-[#F7F3E8]"
                              />
                            )}
                          </label>
                          <label className="block text-[#A8A6B3]">
                            Gender
                            <select
                              value={editArtistGender}
                              onChange={(e) => setEditArtistGender(e.target.value as GenderType)}
                              className="mt-1 w-full bg-[#111116] border border-[#D4AF37]/30 px-2 py-1.5 text-xs text-[#F7F3E8]"
                            >
                              <option value="Male">Male</option>
                              <option value="Female">Female</option>
                              <option value="Other">Other</option>
                            </select>
                          </label>
                          <label className="block text-[#A8A6B3]">
                            Height (Feet, e.g. 5.7)
                            <input
                              value={editArtistHeightFeet}
                              onChange={(e) => setEditArtistHeightFeet(e.target.value)}
                              maxLength={10}
                              placeholder="5.7"
                              className="mt-1 w-full bg-[#111116] border border-[#D4AF37]/30 px-2.5 py-1.5 font-mono text-xs text-[#F7F3E8]"
                            />
                          </label>
                        </div>

                        <div className="space-y-1.5">
                          <div className="text-[#A8A6B3]">Categories ({editArtistCategories.length}/10)</div>
                          <div className="flex flex-wrap gap-1.5">
                            {activeCategories.map((cat) => {
                              const active = editArtistCategories.includes(cat);
                              return (
                                <button
                                  key={cat}
                                  type="button"
                                  onClick={() => toggleEditCategory(cat)}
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

                        <div className="space-y-1.5">
                          <div className="text-[#A8A6B3]">Skills ({editArtistSkills.length}/20)</div>
                          <div className="flex flex-wrap gap-1.5">
                            {activeSkills.map((skill) => {
                              const active = editArtistSkills.includes(skill);
                              return (
                                <button
                                  key={skill}
                                  type="button"
                                  onClick={() => toggleEditSkill(skill)}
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
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <label className="block text-xs text-[#A8A6B3]">
                          Verification
                          <select
                            value={editVerifStatus}
                            onChange={(e) => setEditVerifStatus(e.target.value as VerificationStatus)}
                            className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-2 py-2 text-xs text-[#F7F3E8]"
                          >
                            <option value="pending_office_verification">Pending Office</option>
                            <option value="verified">Verified Artist</option>
                            <option value="rejected">Rejected / Suspended</option>
                          </select>
                        </label>
                        <label className="block text-xs text-[#A8A6B3]">
                          Experience
                          <select
                            value={editExpTier}
                            onChange={(e) => setEditExpTier(e.target.value as ExperienceTier)}
                            className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-2 py-2 text-xs text-[#F7F3E8]"
                          >
                            <option value="Fresh">Fresh Talent</option>
                            <option value="Senior">Senior Talent</option>
                          </select>
                        </label>
                        <label className="block text-xs text-[#A8A6B3]">
                          Growth Tier
                          <select
                            value={editGrowthTier}
                            onChange={(e) => setEditGrowthTier(e.target.value as GrowthTier)}
                            className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-2 py-2 text-xs text-[#F7F3E8]"
                          >
                            <option value="Rising">Rising</option>
                            <option value="Established">Established</option>
                            <option value="Featured">Featured</option>
                            <option value="Star">Star</option>
                          </select>
                        </label>
                      </div>

                      {/* Performance Tags / Skill Badges (Reflected in Casting Directory) */}
                      <div className="bg-[#070709] border border-[#D4AF37]/25 p-3 space-y-2.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-[#D4AF37] flex items-center gap-1.5">
                            <Tag className="w-3.5 h-3.5" /> Performance Tags / Skill Badges
                          </span>
                          <span className="font-mono text-[10px] text-[#A8A6B3]">
                            {editPerformanceTags.length}/15 · Syncs to Casting Directory
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {PERFORMANCE_TAGS.map((tag) => {
                            const active = editPerformanceTags.includes(tag);
                            return (
                              <button
                                key={tag}
                                type="button"
                                onClick={() => togglePerformanceTag(tag)}
                                className={`px-2 py-1 text-[11px] border cursor-pointer transition-colors ${
                                  active
                                    ? 'bkta-gold-gradient text-[#070709] border-[#D4AF37] font-bold'
                                    : 'bg-[#111116] text-[#A8A6B3] border-[#D4AF37]/25 hover:border-[#D4AF37]'
                                }`}
                              >
                                {tag}
                              </button>
                            );
                          })}
                        </div>
                        <div className="flex gap-2">
                          <input
                            value={customTagInput}
                            onChange={(e) => setCustomTagInput(e.target.value)}
                            maxLength={40}
                            placeholder="Custom badge (e.g. Period Drama)..."
                            className="flex-1 bg-[#111116] border border-[#D4AF37]/30 px-2.5 py-1.5 text-xs text-[#F7F3E8]"
                          />
                          <button
                            type="button"
                            onClick={addCustomPerformanceTag}
                            className="border border-[#D4AF37]/40 px-3 py-1.5 text-xs text-[#F3E5AB] cursor-pointer hover:border-[#D4AF37]"
                          >
                            + Add Tag
                          </button>
                        </div>
                      </div>
                    </>
                  )}

                  {/* 4-Criteria Structured Internal Talent Rating Rubric */}
                  {(!isReceptionist || superAdmin || owner) && (
                    <div className="bg-[#070709] border border-[#D4AF37]/25 p-3 space-y-3">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-[#D4AF37] flex items-center gap-1.5">
                          <Star className="w-3.5 h-3.5" /> Internal Talent Rating Rubric (Private)
                        </span>
                        <span className="font-mono font-bold text-[#F3E5AB]">
                          Overall:{' '}
                          {computeOverallRubric({
                            actingSkill: rubricActing,
                            cameraConfidence: rubricCamera,
                            punctuality: rubricPunctuality,
                            professionalism: rubricProfessionalism,
                          }).toFixed(1)}{' '}
                          / 5.0
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-2.5 text-[11px]">
                        {(
                          [
                            ['Acting Skill', rubricActing, setRubricActing],
                            ['Camera Confidence', rubricCamera, setRubricCamera],
                            ['Punctuality', rubricPunctuality, setRubricPunctuality],
                            ['Professionalism', rubricProfessionalism, setRubricProfessionalism],
                          ] as const
                        ).map(([label, val, setter]) => (
                          <div key={label} className="space-y-1">
                            <div className="flex justify-between text-[#A8A6B3]">
                              <span>{label}</span>
                              <span className="font-mono text-[#F3E5AB]">{val}★</span>
                            </div>
                            <div className="flex gap-1">
                              {[1, 2, 3, 4, 5].map((num) => (
                                <button
                                  key={num}
                                  type="button"
                                  onClick={() => setter(num)}
                                  className={`flex-1 py-1 border text-[10px] font-mono cursor-pointer ${
                                    num <= val
                                      ? 'border-[#D4AF37] bg-[#D4AF37]/25 text-[#F3E5AB] font-bold'
                                      : 'border-[#D4AF37]/20 bg-[#111116] text-[#A8A6B3]'
                                  }`}
                                >
                                  {num}
                                </button>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                      <input
                        value={rubricNotes}
                        onChange={(e) => setRubricNotes(e.target.value)}
                        maxLength={500}
                        placeholder="Confidential rubric notes (hidden from artist portal)..."
                        className="w-full bg-[#111116] border border-[#D4AF37]/30 px-2.5 py-1.5 text-xs text-[#F7F3E8]"
                      />
                    </div>
                  )}

                  {(!isTalentMgr || superAdmin || owner || isAgencyManager || isRegOfficer) && (
                    <div className="grid grid-cols-1 gap-3">
                      <label className="block text-xs text-[#A8A6B3]">
                        Scheduled Audition Date
                        <input
                          type="date"
                          value={editAuditionDate}
                          onChange={(e) => setEditAuditionDate(e.target.value)}
                          className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-2.5 py-2 text-xs text-[#F7F3E8]"
                        />
                      </label>
                      <label className="block text-xs text-[#A8A6B3]">
                        Audition &amp; Director Notes
                        <textarea
                          rows={2}
                          value={editAuditionNotes}
                          onChange={(e) => setEditAuditionNotes(e.target.value)}
                          className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-2.5 py-2 text-xs text-[#F7F3E8]"
                        />
                      </label>
                    </div>
                  )}

                  <div className="space-y-2">
                    <button
                      type="submit"
                      className="w-full min-h-[42px] bkta-gold-gradient text-[#070709] font-bold py-2.5 text-xs cursor-pointer hover:brightness-110"
                    >
                      Save Verification, Tags &amp; Rating
                    </button>
                    {(superAdmin || owner || isAgencyManager || isRegOfficer) &&
                      selectedArtist.verificationStatus !== 'verified' && (
                        <button
                          type="button"
                          onClick={handleVerifyNowAndTriggerPopup}
                          className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 bg-emerald-500 text-[#070709] font-bold py-2.5 text-xs cursor-pointer hover:bg-emerald-400"
                        >
                          <Sparkles className="w-4 h-4" />
                          Verify Now &amp; Trigger Live Artist Popup
                        </button>
                      )}
                  </div>
                </form>

                {/* Studio Audition Camera / Lighting / Clip Delivery Panel */}
                {(superAdmin || owner || isAgencyManager || isRegOfficer || isReceptionist) && (
                  <div className="border-t border-[#D4AF37]/20 pt-4 space-y-2.5 text-xs">
                    <div className="font-semibold text-[#D4AF37] flex items-center gap-1.5">
                      <Video className="w-4 h-4" /> Studio Audition &amp; Video Clip Log
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={studioStatus}
                        onChange={(e) =>
                          setStudioStatus(e.target.value as AuditionRecord['status'])
                        }
                        className="bg-[#070709] border border-[#D4AF37]/30 px-2.5 py-2 text-xs text-[#F7F3E8]"
                      >
                        <option value="scheduled">Scheduled (Lighting/Slot)</option>
                        <option value="recorded">Recorded on Camera/Sound</option>
                        <option value="edited">Edited Audition Clip</option>
                        <option value="delivered">Delivered / Uploaded</option>
                        <option value="cancelled">Cancelled</option>
                      </select>
                      <input
                        value={studioTime}
                        onChange={(e) => setStudioTime(e.target.value)}
                        placeholder="Slot Time (e.g. 02:30 PM)"
                        className="bg-[#070709] border border-[#D4AF37]/30 px-2.5 py-2 text-xs font-mono text-[#F7F3E8]"
                      />
                    </div>
                    <input
                      value={studioVideoUrl}
                      onChange={(e) => setStudioVideoUrl(e.target.value)}
                      placeholder="Delivered Audition Clip URL (YouTube / Drive)"
                      className="w-full bg-[#070709] border border-[#D4AF37]/30 px-2.5 py-2 text-xs text-[#F7F3E8]"
                    />
                    <input
                      value={studioNotes}
                      onChange={(e) => setStudioNotes(e.target.value)}
                      placeholder="Lighting / sound setup or delivery recipient notes..."
                      className="w-full bg-[#070709] border border-[#D4AF37]/30 px-2.5 py-2 text-xs text-[#F7F3E8]"
                    />
                    <button
                      type="button"
                      onClick={handleSaveStudioAudition}
                      className="w-full border border-[#D4AF37]/40 text-[#F3E5AB] font-semibold py-2 text-xs cursor-pointer hover:bg-[#D4AF37]/10"
                    >
                      Save Studio Audition Record
                    </button>
                  </div>
                )}

                {(canCast || isReceptionist) && selectedArtist.id && (
                  <div className="border-t border-[#D4AF37]/20 pt-4 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#D4AF37]">
                        Communication History (
                        {communications.filter((c) => c.artistId === selectedArtist.id).length})
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setAlertPreselectArtistId(selectedArtist.id || null);
                          setTab('audition_alerts');
                        }}
                        className="text-[11px] font-semibold text-[#F3E5AB] hover:underline cursor-pointer"
                      >
                        Send Audition Alert &rarr;
                      </button>
                    </div>
                    {communications.filter((c) => c.artistId === selectedArtist.id).length === 0 ? (
                      <p className="text-[11px] text-[#A8A6B3]">
                        No WhatsApp or SMS notifications logged for this artist yet.
                      </p>
                    ) : (
                      <div className="space-y-2 max-h-44 overflow-y-auto">
                        {communications
                          .filter((c) => c.artistId === selectedArtist.id)
                          .map((c) => (
                            <div
                              key={c.commRef}
                              className="bg-[#070709] border border-[#D4AF37]/25 p-2.5 text-[11px] space-y-1"
                            >
                              <div className="flex justify-between font-mono text-[#D4AF37]">
                                <span>
                                  {c.channel} · {c.sentAtLabel}
                                </span>
                                <span
                                  className={
                                    c.deliveryStatus === 'sent'
                                      ? 'text-emerald-400'
                                      : 'text-[#F3E5AB]'
                                  }
                                >
                                  {c.deliveryStatus.toUpperCase()}
                                </span>
                              </div>
                              <p className="text-[#F7F3E8]">{c.messageBody}</p>
                            </div>
                          ))}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: CASTING & 30% SENIOR / 70% FRESH RATIO ENGINE */}
      {tab === 'casting' && canCast && (
        <div className="space-y-8">
          <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
            <form
              onSubmit={handleOpenProject}
              className="lg:col-span-3 bkta-glass border border-[#D4AF37]/25 p-6 space-y-4"
            >
              <h3 className="font-display text-2xl font-bold text-[#F7F3E8]">
                Open Production Project
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="text-xs text-[#A8A6B3]">
                  Project Code
                  <input
                    required
                    value={newProjCode}
                    onChange={(e) => setNewProjCode(e.target.value)}
                    className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs font-mono text-[#F3E5AB]"
                  />
                </label>
                <label className="text-xs text-[#A8A6B3] sm:col-span-2">
                  Project / Serial Title *
                  <input
                    required
                    value={newProjTitle}
                    onChange={(e) => setNewProjTitle(e.target.value)}
                    placeholder="e.g. Geo Serial Ep 14"
                    className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
                  />
                </label>
                <label className="text-xs text-[#A8A6B3]">
                  Production House *
                  <input
                    required
                    value={newProjHouse}
                    onChange={(e) => setNewProjHouse(e.target.value)}
                    placeholder="e.g. 7th Sky Entertainment"
                    className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
                  />
                </label>
                <label className="text-xs text-[#A8A6B3]">
                  Shoot City
                  <select
                    value={newProjCity}
                    onChange={(e) => setNewProjCity(e.target.value)}
                    className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
                  >
                    {PAKISTAN_CITIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-xs text-[#A8A6B3]">
                  Shoot Date *
                  <input
                    type="date"
                    required
                    value={newProjDate}
                    onChange={(e) => setNewProjDate(e.target.value)}
                    className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
                  />
                </label>
                <label className="text-xs text-[#A8A6B3]">
                  Required Cast Size
                  <input
                    type="number"
                    min={1}
                    max={2000}
                    value={newProjCount}
                    onChange={(e) => setNewProjCount(Number(e.target.value))}
                    className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs font-mono text-[#F7F3E8] tabular-nums"
                  />
                </label>
                <label className="text-xs text-[#A8A6B3]">
                  Senior Mix %
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={newSeniorPct}
                    onChange={(e) => setNewSeniorPct(Number(e.target.value))}
                    className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs font-mono text-[#F3E5AB] tabular-nums"
                  />
                </label>
                <label className="text-xs text-[#A8A6B3]">
                  Prod Rate / Artist (PKR)
                  <input
                    type="number"
                    min={0}
                    value={newProdRate}
                    onChange={(e) => setNewProdRate(Number(e.target.value))}
                    className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs font-mono text-[#F7F3E8] tabular-nums"
                  />
                </label>
                <label className="text-xs text-[#A8A6B3]">
                  Artist Payout Rate (PKR)
                  <input
                    type="number"
                    min={0}
                    value={newArtistRate}
                    onChange={(e) => setNewArtistRate(Number(e.target.value))}
                    className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs font-mono text-[#F7F3E8] tabular-nums"
                  />
                </label>
              </div>
              <button
                type="submit"
                className="bkta-gold-gradient text-[#070709] font-bold px-5 py-2.5 text-xs cursor-pointer hover:brightness-110"
              >
                Open Project &amp; Load Casting Selector
              </button>
            </form>

            <div className="lg:col-span-2 bkta-glass border border-[#D4AF37]/25 p-6 space-y-3">
              <h3 className="font-display text-2xl font-bold text-[#F7F3E8]">
                Incoming Production Briefs ({leads.filter((l) => l.status === 'new').length})
              </h3>
              <div className="space-y-2.5 max-h-72 overflow-y-auto">
                {leads.length === 0 ? (
                  <p className="text-xs text-[#A8A6B3]">No website briefs awaiting project opening.</p>
                ) : (
                  leads.map((lead) => (
                    <div key={lead.id} className="bg-[#070709] border border-[#D4AF37]/25 p-3 text-xs">
                      <div className="flex justify-between font-mono text-[#D4AF37]">
                        <span>{lead.productionHouse}</span>
                        <span>{lead.status}</span>
                      </div>
                      <div className="font-semibold text-[#F7F3E8] mt-0.5">{lead.projectTitle}</div>
                      <div className="text-[#A8A6B3] mt-0.5">
                        {lead.city} · {lead.requiredCount} talent · {lead.contactPhone}
                      </div>
                      {lead.status === 'new' && (
                        <button
                          type="button"
                          onClick={() => {
                            setNewProjTitle(lead.projectTitle);
                            setNewProjHouse(lead.productionHouse);
                            setNewProjCity(lead.city);
                            setNewProjCount(lead.requiredCount);
                            setSourceLeadId(lead.id || null);
                          }}
                          className="mt-2 text-[#F3E5AB] underline cursor-pointer"
                        >
                          Pre-fill Open Project Form
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* 30% Senior / 70% Fresh Auto-Ratio Engine */}
          <div className="bkta-glass border border-[#D4AF37]/25 border-t-2 border-t-[#D4AF37] p-6 space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <h3 className="font-display text-2xl font-bold text-[#F3E5AB] flex items-center gap-2">
                  <SlidersHorizontal className="w-5 h-5 shrink-0 text-[#D4AF37]" />
                  Smart Talent Auto-Filter &amp; Casting Engine
                </h3>
                <p className="text-xs text-[#A8A6B3]">
                  Filters verified &amp; available talent by city, age, skills, languages and
                  rating, then automatically shortlists balanced project quotas.
                </p>
              </div>
              <select
                value={activeProjectId}
                onChange={(e) => {
                  const id = e.target.value;
                  setActiveProjectId(id);
                  const found = projects.find((p) => p.id === id);
                  if (found) {
                    setFilterRequiredCount(found.requiredCount);
                    setFilterSeniorPct(found.seniorRatioPct);
                    setFilterCity(found.city);
                  }
                }}
                className="w-full lg:w-auto max-w-full bg-[#070709] border border-[#D4AF37] px-3 py-2.5 text-xs text-[#F7F3E8]"
              >
                <option value="">-- Select Target Project --</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.projectCode} · {p.title} ({p.requiredCount} cast · {p.status})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 bg-[#070709] border border-[#D4AF37]/25 p-4">
              <label className="text-xs text-[#A8A6B3]">
                Location / City
                <select
                  value={filterCity}
                  onChange={(e) => setFilterCity(e.target.value)}
                  className="mt-1 w-full bg-[#111116] border border-[#D4AF37]/30 px-2 py-1.5 text-xs text-[#F7F3E8]"
                >
                  <option value="All Cities">All Cities</option>
                  {PAKISTAN_CITIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs text-[#A8A6B3]">
                Age Min
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={filterAgeMin}
                  onChange={(e) => setFilterAgeMin(Number(e.target.value))}
                  className="mt-1 w-full bg-[#111116] border border-[#D4AF37]/30 px-2 py-1.5 text-xs text-[#F7F3E8] tabular-nums"
                />
              </label>
              <label className="text-xs text-[#A8A6B3]">
                Age Max
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={filterAgeMax}
                  onChange={(e) => setFilterAgeMax(Number(e.target.value))}
                  className="mt-1 w-full bg-[#111116] border border-[#D4AF37]/30 px-2 py-1.5 text-xs text-[#F7F3E8] tabular-nums"
                />
              </label>
              <label className="text-xs text-[#A8A6B3]">
                Gender
                <select
                  value={filterGender}
                  onChange={(e) => setFilterGender(e.target.value as GenderType | 'Any')}
                  className="mt-1 w-full bg-[#111116] border border-[#D4AF37]/30 px-2 py-1.5 text-xs text-[#F7F3E8]"
                >
                  <option value="Any">Any</option>
                  <option value="Male">Male</option>
                  <option value="Female">Female</option>
                  <option value="Other">Other</option>
                </select>
              </label>
              <label className="text-xs text-[#A8A6B3]">
                Category
                <select
                  value={filterCategory}
                  onChange={(e) => setFilterCategory(e.target.value)}
                  className="mt-1 w-full bg-[#111116] border border-[#D4AF37]/30 px-2 py-1.5 text-xs text-[#F7F3E8]"
                >
                  <option value="All Categories">All Categories</option>
                  {activeCategories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs text-[#A8A6B3]">
                Talky / Mute
                <select
                  value={filterDialogue}
                  onChange={(e) => setFilterDialogue(e.target.value as DialogueType | 'Any')}
                  className="mt-1 w-full bg-[#111116] border border-[#D4AF37]/30 px-2 py-1.5 text-xs text-[#F7F3E8]"
                >
                  <option value="Any">Any</option>
                  <option value="Talky">Talky</option>
                  <option value="Mute">Mute</option>
                </select>
              </label>
              <label className="text-xs text-[#A8A6B3]">
                Target Cast Size
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={filterRequiredCount}
                  onChange={(e) => setFilterRequiredCount(Number(e.target.value))}
                  className="mt-1 w-full bg-[#111116] border border-[#D4AF37] px-2 py-1.5 text-xs font-mono text-[#F3E5AB] tabular-nums"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs">
              <label className="flex items-center gap-2 text-[#F7F3E8]">
                Senior %:
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={filterSeniorPct}
                  onChange={(e) => setFilterSeniorPct(Number(e.target.value))}
                  className="w-16 bg-[#070709] border border-[#D4AF37]/30 px-2 py-1 font-mono text-[#F3E5AB] tabular-nums"
                />
                <span className="text-[#A8A6B3]">Fresh: {100 - filterSeniorPct}%</span>
              </label>
              <label className="flex items-center gap-2 text-[#F7F3E8]">
                Min Rating:
                <input
                  type="number"
                  step="0.5"
                  min={0}
                  max={5}
                  value={filterMinRating}
                  onChange={(e) => setFilterMinRating(Number(e.target.value))}
                  className="w-16 bg-[#070709] border border-[#D4AF37]/30 px-2 py-1 font-mono text-[#F3E5AB]"
                />
              </label>
              <label className="flex items-center gap-1.5 text-[#A8A6B3] cursor-pointer">
                <input
                  type="checkbox"
                  checked={filterVerifiedOnly}
                  onChange={(e) => setFilterVerifiedOnly(e.target.checked)}
                  className="accent-[#D4AF37]"
                />
                Verified Only
              </label>
              <label className="flex items-center gap-1.5 text-[#A8A6B3] cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowBackfill}
                  onChange={(e) => setAllowBackfill(e.target.checked)}
                  className="accent-[#D4AF37]"
                />
                Backfill shortfall from eligible pool
              </label>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {activeSkills.slice(0, 8).map((sk) => {
                const active = filterSkills.includes(sk);
                return (
                  <button
                    key={sk}
                    type="button"
                    onClick={() =>
                      setFilterSkills(
                        active ? filterSkills.filter((x) => x !== sk) : [...filterSkills, sk]
                      )
                    }
                    className={`px-2.5 py-1 text-[11px] border cursor-pointer ${
                      active
                        ? 'bkta-gold-gradient text-[#070709] border-[#D4AF37] font-bold'
                        : 'bg-[#070709] text-[#A8A6B3] border-[#D4AF37]/25'
                    }`}
                  >
                    Skill: {sk}
                  </button>
                );
              })}
              {COMMON_LANGUAGES.slice(0, 4).map((ln) => {
                const active = filterLanguages.includes(ln);
                return (
                  <button
                    key={ln}
                    type="button"
                    onClick={() =>
                      setFilterLanguages(
                        active ? filterLanguages.filter((x) => x !== ln) : [...filterLanguages, ln]
                      )
                    }
                    className={`px-2.5 py-1 text-[11px] border cursor-pointer ${
                      active
                        ? 'bkta-gold-gradient text-[#070709] border-[#D4AF37] font-bold'
                        : 'bg-[#070709] text-[#A8A6B3] border-[#D4AF37]/25'
                    }`}
                  >
                    Lang: {ln}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-[#070709] border border-[#D4AF37]/25 p-4 text-xs">
              <div>
                <div className="text-[#A8A6B3]">Target Shortlist</div>
                <div className="font-mono text-base font-bold text-[#F3E5AB] tabular-nums mt-0.5">
                  {filterRequiredCount} Artists
                </div>
              </div>
              <div>
                <div className="text-[#A8A6B3]">Auto-Picked Now</div>
                <div className="font-mono text-base font-bold text-emerald-400 tabular-nums mt-0.5">
                  {ratioResult.selectedCast.length} Matched
                </div>
              </div>
              <div>
                <div className="text-[#A8A6B3]">Eligible Pool</div>
                <div className="font-mono text-base font-bold text-[#F7F3E8] tabular-nums mt-0.5">
                  {ratioResult.eligibleTotal} Artists ({ratioResult.excludedConflictsCount} busy)
                </div>
              </div>
              <div className="col-span-2 sm:col-span-1 flex items-center sm:justify-end">
                <button
                  type="button"
                  disabled={!activeProject || ratioResult.selectedCast.length === 0}
                  onClick={dispatchAutoSelectedCast}
                  className="w-full sm:w-auto min-h-[44px] bkta-gold-gradient text-[#070709] font-bold px-4 py-2.5 text-xs cursor-pointer hover:brightness-110 disabled:opacity-45"
                >
                  Dispatch {ratioResult.selectedCast.length} Casting Offers
                </button>
              </div>
            </div>

            {ratioResult.selectedCast.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {ratioResult.selectedCast.slice(0, 12).map((a) => (
                  <div
                    key={a.id}
                    className="bg-[#070709] border border-[#D4AF37]/25 p-3 text-xs flex justify-between items-center"
                  >
                    <div>
                      <div className="font-semibold text-[#F7F3E8]">
                        {a.fullName}{' '}
                        <span className="font-mono text-[#D4AF37]">({a.experienceTier})</span>
                      </div>
                      <div className="text-[#A8A6B3]">
                        {a.city} · Age {a.age} · {a.dialogueType} · ★ {a.rating.toFixed(1)}
                      </div>
                    </div>
                    <a
                      href={`https://wa.me/${settings.whatsappRaw}?text=${encodeURIComponent(
                        `BKTA Casting Call: ${activeProject?.title || 'Upcoming Shoot'} (${activeProject?.shootDate || ''}) for ${a.fullName} (${a.artistCode})`
                      )}`}
                      target="_blank"
                      rel="noreferrer"
                      title="Dispatch via WhatsApp"
                      className="text-[#F3E5AB] hover:text-emerald-400"
                    >
                      <MessageCircle className="w-4 h-4" />
                    </a>
                  </div>
                ))}
              </div>
            )}

            {/* Gemini Decisions AI Casting Ranker */}
            <div className="bg-[#070709] border border-[#D4AF37]/30 p-4 sm:p-5 space-y-4">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div>
                  <h4 className="font-display text-xl font-bold text-[#F3E5AB] flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-[#D4AF37]" />
                    AI Casting Fit Ranker (Calibrated Brief Scoring)
                  </h4>
                  <p className="text-xs text-[#A8A6B3]">
                    Scores up to 15 shortlisted verified talent profiles against custom character/wardrobe notes.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={aiMatchLoading}
                  onClick={() => void runAiCastingMatch()}
                  className="min-h-[40px] inline-flex items-center justify-center gap-1.5 border border-[#D4AF37] bg-[#111116] text-[#F3E5AB] font-bold px-4 py-2 text-xs cursor-pointer hover:bg-[#D4AF37]/15 disabled:opacity-55 shrink-0"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#D4AF37]" />
                  {aiMatchLoading ? 'Scoring Candidates...' : 'AI Rank Top Matches'}
                </button>
              </div>

              <input
                value={aiMatchBrief}
                onChange={(e) => setAiMatchBrief(e.target.value)}
                maxLength={400}
                placeholder="Casting role brief (e.g. Urdu-speaking corporate mother figure in Karachi, confident dialogue delivery)..."
                className="w-full bg-[#111116] border border-[#D4AF37]/25 px-3 py-2 text-xs text-[#F7F3E8]"
              />

              {aiMatchError && (
                <div className="border border-[#E11D48]/60 bg-[#E11D48]/10 px-3 py-2 text-xs text-rose-200">
                  {aiMatchError}
                </div>
              )}

              {aiMatchResults.length > 0 && (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {aiMatchResults.slice(0, 9).map((rank) => (
                    <div
                      key={rank.artistId}
                      className="bg-[#111116] border border-[#D4AF37]/30 p-3 text-xs space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#F7F3E8] truncate">
                          {rank.fullName}
                        </span>
                        <span className="font-mono font-bold text-[#070709] bkta-gold-gradient px-2 py-0.5 text-[11px] shrink-0">
                          {rank.matchScorePct}% Fit
                        </span>
                      </div>
                      <div className="font-mono text-[11px] text-[#D4AF37]">
                        {rank.artistCode} · Confidence {rank.confidencePct}%
                      </div>
                      <p className="text-[11px] text-[#A8A6B3] leading-snug">
                        {rank.rubricSummary}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Active Project Shoot City & Location Map */}
            {activeProject && (
              <div className="bg-[#070709] border border-[#D4AF37]/25 p-4 sm:p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[#F3E5AB] inline-flex items-center gap-1.5">
                    <MapPin className="w-4 h-4 text-[#D4AF37]" />
                    Shoot Location Map — {activeProject.title} ({activeProject.city})
                  </span>
                  <span className="text-[#A8A6B3]">
                    {activeProject.locationAddress || settings.headOfficeAddress}
                  </span>
                </div>
                <BktaLocationMap
                  title={`${activeProject.projectCode} · ${activeProject.title}`}
                  address={activeProject.locationAddress || settings.headOfficeAddress}
                  city={activeProject.city}
                  heightClass="h-[260px]"
                  enableRoutePlanner={true}
                />
              </div>
            )}
          </div>

          <form
            onSubmit={handlePublishCastingCall}
            className="bkta-glass border border-[#D4AF37]/25 p-6 space-y-4"
          >
            <h3 className="font-display text-2xl font-bold text-[#F7F3E8] flex items-center gap-2">
              <Megaphone className="w-5 h-5 text-[#D4AF37]" /> Publish Public Website Casting Call
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                required
                value={callTitle}
                onChange={(e) => setCallTitle(e.target.value)}
                placeholder="Call Title (e.g. Supporting Doctors Needed)"
                className="bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
              />
              <input
                required
                value={callProdHouse}
                onChange={(e) => setCallProdHouse(e.target.value)}
                placeholder="Production House"
                className="bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={callType}
                  onChange={(e) => setCallType(e.target.value as ProjectType)}
                  className="bg-[#070709] border border-[#D4AF37]/30 px-2 py-2 text-xs text-[#F7F3E8]"
                >
                  <option value="Television Drama">TV Drama</option>
                  <option value="Feature Film">Feature Film</option>
                  <option value="Commercial / TVC">TVC</option>
                  <option value="Music Video">Music Video</option>
                  <option value="Digital Series">Digital Series</option>
                </select>
                <select
                  value={callRoleType}
                  onChange={(e) => setCallRoleType(e.target.value as DialogueType)}
                  className="bg-[#070709] border border-[#D4AF37]/30 px-2 py-2 text-xs text-[#F7F3E8]"
                >
                  <option value="Talky">Talky</option>
                  <option value="Mute">Mute</option>
                  <option value="Both">Both</option>
                </select>
              </div>
            </div>
            <div className="flex flex-col sm:flex-row sm:flex-wrap gap-3">
              <input
                value={callCity}
                onChange={(e) => setCallCity(e.target.value)}
                placeholder="City"
                className="bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
              />
              <input
                type="number"
                min={1}
                value={callCount}
                onChange={(e) => setCallCount(Number(e.target.value))}
                placeholder="Count"
                className="w-full sm:w-24 bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
              />
              <input
                value={callDesc}
                onChange={(e) => setCallDesc(e.target.value)}
                placeholder="Brief role & wardrobe requirements"
                className="flex-1 bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
              />
              <button
                type="submit"
                className="w-full sm:w-auto min-h-[44px] bkta-gold-gradient text-[#070709] font-bold px-5 py-2 text-xs cursor-pointer hover:brightness-110"
              >
                Publish Call
              </button>
            </div>
          </form>
        </div>
      )}

      {/* TAB 3: TALENT MANAGER ON-SET ATTENDANCE & PACK-UP */}
      {tab === 'attendance' && canAttendance && (
        <div className="bkta-glass border border-[#D4AF37]/25 p-4 sm:p-6 space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <h3 className="font-display text-2xl font-bold text-[#F3E5AB] flex items-center gap-2">
                <ClipboardCheck className="w-5 h-5 shrink-0 text-[#D4AF37]" /> Talent Manager · On-Set Attendance &amp; Pack-Up
              </h3>
              <p className="text-xs text-[#A8A6B3]">
                Follow up on shoot reporting times, scan Artist QR Code or select dispatched cast to
                mark Reached / Late / Absent and coordinate pack-up.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2 w-full lg:w-auto">
              <select
                value={adProjectId}
                onChange={(e) => setAdProjectId(e.target.value)}
                className="w-full sm:w-auto max-w-full min-h-[42px] bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.projectCode} · {p.title} ({p.status})
                  </option>
                ))}
              </select>
              {adProjectId &&
                projects.find((p) => p.id === adProjectId)?.status !== 'closed' &&
                projects.find((p) => p.id === adProjectId)?.status !== 'pending_closure' && (
                  <button
                    type="button"
                    onClick={() => markProjectPackUp(adProjectId)}
                    className="w-full sm:w-auto min-h-[42px] bkta-gold-gradient text-[#070709] font-bold px-4 py-2 text-xs cursor-pointer hover:brightness-110"
                  >
                    Mark Pack-Up (Pending Closure)
                  </button>
                )}
            </div>
          </div>

          <input
            value={adQrLookup}
            onChange={(e) => setAdQrLookup(e.target.value)}
            placeholder="Scan / Type Artist Code (BKTA-2026-...) or Name for rapid check-in..."
            className="w-full bg-[#070709] border border-[#D4AF37]/50 px-4 py-2.5 text-xs font-mono text-[#F7F3E8]"
          />

          <div className="divide-y divide-[#D4AF37]/20 border border-[#D4AF37]/25">
            {adAssignments.length === 0 ? (
              <div className="p-6 text-xs text-[#A8A6B3]">
                No cast dispatched for this project yet.
              </div>
            ) : (
              adAssignments.map((a) => (
                <div
                  key={a.id}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 text-xs bg-[#070709]/60"
                >
                  <div>
                    <div className="font-semibold text-[#F7F3E8]">
                      {a.artistName}{' '}
                      <span className="font-mono text-[#D4AF37]">({a.artistCode})</span>
                    </div>
                    <div className="text-[#A8A6B3]">
                      Offer: {a.offerStatus} · Attendance:{' '}
                      <span className="text-[#F3E5AB] font-semibold">
                        {a.attendanceStatus.toUpperCase()}
                      </span>{' '}
                      · Rate: {formatPkr(a.artistRatePkr)}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2 w-full sm:w-auto">
                    <button
                      type="button"
                      onClick={() => markAttendance(a, 'reached', 5)}
                      className="flex-1 sm:flex-none min-h-[42px] bg-emerald-600 text-white px-3 py-1.5 font-semibold cursor-pointer hover:bg-emerald-500"
                    >
                      Reached OK (5★)
                    </button>
                    <button
                      type="button"
                      onClick={() => markAttendance(a, 'late', 4)}
                      className="flex-1 sm:flex-none min-h-[42px] border border-[#D4AF37] text-[#F3E5AB] px-3 py-1.5 cursor-pointer"
                    >
                      Late (4★)
                    </button>
                    <button
                      type="button"
                      onClick={() => markAttendance(a, 'absent', 2)}
                      className="flex-1 sm:flex-none min-h-[42px] border border-[#E11D48]/60 text-rose-200 px-3 py-1.5 cursor-pointer"
                    >
                      Absent
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 4: OWNER / SUPER ADMIN APPROVALS (PRODUCTION HOUSES, TALENT HIRE REQUESTS & CLOSURE) */}
      {tab === 'approvals' && canApprovals && (
        <div className="space-y-8">
          {/* 4A: Production House & Coordinator Onboarding Queue */}
          <div className="space-y-3">
            <h3 className="font-display text-2xl font-bold text-[#F3E5AB] flex items-center gap-2">
              <Building2 className="w-5 h-5 text-[#D4AF37]" /> Production House &amp; Coordinator
              Onboarding ({prodRegistrations.length})
            </h3>
            {prodRegistrations.length === 0 ? (
              <div className="bkta-glass border border-[#D4AF37]/25 p-5 text-xs text-[#A8A6B3]">
                No production house onboarding applications submitted yet.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {prodRegistrations.map((reg) => (
                  <div
                    key={reg.uid}
                    className="bkta-glass border border-[#D4AF37]/30 p-5 space-y-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono uppercase text-[10px] px-2 py-0.5 border border-[#D4AF37]/40 text-[#D4AF37]">
                        {reg.entityType.replace(/_/g, ' ')}
                      </span>
                      <span
                        className={`font-mono text-[10px] font-bold uppercase ${
                          reg.status === 'approved'
                            ? 'text-emerald-400'
                            : reg.status === 'rejected'
                              ? 'text-rose-400'
                              : 'text-[#F3E5AB]'
                        }`}
                      >
                        {reg.status.replace(/_/g, ' ')}
                      </span>
                    </div>
                    <div>
                      <div className="font-display text-xl font-bold text-[#F7F3E8]">
                        {reg.companyName}
                      </div>
                      <div className="text-[#A8A6B3] mt-0.5">
                        Contact: {reg.contactPerson} · {reg.contactPhone} · {reg.city}
                      </div>
                      <div className="font-mono text-[11px] text-[#D4AF37] mt-0.5">
                        {reg.contactEmail}
                      </div>
                    </div>
                    {reg.bio && <p className="text-[#A8A6B3] leading-relaxed">{reg.bio}</p>}
                    {reg.status === 'pending_approval' && (
                      <div className="flex gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => handleApproveProductionRegistration(reg, true)}
                          className="flex-1 min-h-[38px] bg-emerald-500 text-[#070709] font-bold px-3 py-2 cursor-pointer hover:bg-emerald-400"
                        >
                          Approve &amp; Unlock Directory
                        </button>
                        <button
                          type="button"
                          onClick={() => handleApproveProductionRegistration(reg, false)}
                          className="min-h-[38px] border border-rose-500/50 text-rose-300 px-3 py-2 cursor-pointer hover:bg-rose-950/30"
                        >
                          Reject
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 4B: Owner Talent Hire Requests Queue (Privacy-Protected Line-Up Desk) */}
          <div className="space-y-3">
            <h3 className="font-display text-2xl font-bold text-[#F3E5AB] flex items-center gap-2">
              <Send className="w-5 h-5 text-[#D4AF37]" /> Production Talent Hire Requests to Owner (
              {talentRequests.length})
            </h3>
            {talentRequests.length === 0 ? (
              <div className="bkta-glass border border-[#D4AF37]/25 p-5 text-xs text-[#A8A6B3]">
                No production house hire requests pending review. When producers select an artist
                in the Private Casting Directory, their request routes exclusively here for Owner
                line-up confirmation.
              </div>
            ) : (
              <div className="space-y-3">
                {talentRequests.map((req) => (
                  <div
                    key={req.id || req.requestRef}
                    className="bkta-glass border border-[#D4AF37]/40 p-5 space-y-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-mono text-[#D4AF37]">
                        {req.requestRef} · {req.productionHouseName} ({req.coordinatorName})
                      </div>
                      <span
                        className={`font-mono text-[10px] font-bold uppercase px-2 py-0.5 border ${
                          req.status === 'approved_lined_up'
                            ? 'border-emerald-500/60 text-emerald-300 bg-emerald-950/30'
                            : req.status === 'declined'
                              ? 'border-rose-500/60 text-rose-300 bg-rose-950/30'
                              : 'border-[#D4AF37] text-[#F3E5AB] bg-[#D4AF37]/15'
                        }`}
                      >
                        {req.status.replace(/_/g, ' ')}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <div>
                        <div className="text-[#A8A6B3]">Requested Talent</div>
                        <div className="font-display text-lg font-bold text-[#F7F3E8]">
                          {req.requestedArtistName}
                        </div>
                        <div className="font-mono text-[#D4AF37]">{req.requestedArtistCode}</div>
                      </div>
                      <div>
                        <div className="text-[#A8A6B3]">Project &amp; Shoot Dates</div>
                        <div className="font-semibold text-[#F7F3E8]">{req.projectTitle}</div>
                        <div className="text-[#A8A6B3]">
                          {req.city} · {req.shootDates || 'Dates TBD'}
                        </div>
                      </div>
                      <div>
                        <div className="text-[#A8A6B3]">Offered Day Budget &amp; Notes</div>
                        <div className="font-mono text-[#F3E5AB]">
                          {typeof req.offeredBudgetPkr === 'number'
                            ? formatPkr(req.offeredBudgetPkr)
                            : 'Negotiable'}
                        </div>
                        <div className="text-[#A8A6B3] line-clamp-2">{req.roleNotes}</div>
                      </div>
                    </div>

                    {req.status === 'pending_owner_review' && req.id && (
                      <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-[#D4AF37]/20">
                        <input
                          value={ownerRequestNotes[req.id] || ''}
                          onChange={(e) =>
                            setOwnerRequestNotes((prev) => ({
                              ...prev,
                              [req.id!]: e.target.value,
                            }))
                          }
                          placeholder="Owner line-up note (shared with production partner)..."
                          className="flex-1 bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-[#F7F3E8]"
                        />
                        <button
                          type="button"
                          onClick={() => handleDecisionTalentRequest(req, 'approved_lined_up')}
                          className="min-h-[38px] bkta-gold-gradient text-[#070709] font-bold px-4 py-2 cursor-pointer hover:brightness-110 whitespace-nowrap"
                        >
                          Approve &amp; Line Up Talent
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDecisionTalentRequest(req, 'declined')}
                          className="min-h-[38px] border border-rose-500/50 text-rose-300 px-3 py-2 cursor-pointer hover:bg-rose-950/30 whitespace-nowrap"
                        >
                          Decline
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 4C: Shoot Closure Queue */}
          <div className="space-y-4">
            <h3 className="font-display text-2xl font-bold text-[#F3E5AB]">
              Owner Final Closure Approval Queue
            </h3>
            {pendingClosureProjects.length === 0 ? (
              <div className="bkta-glass border border-[#D4AF37]/25 p-6 text-xs text-[#A8A6B3]">
                No projects are currently awaiting Owner closure approval. When a Talent Manager
                marks Pack-Up, it appears here for final review and automatic posting to Accounts
                &amp; Artist Ledgers.
              </div>
            ) : (
              pendingClosureProjects.map((proj) => {
                const reachedCast = assignments.filter(
                  (a) =>
                    a.projectId === proj.id &&
                    (a.attendanceStatus === 'reached' || a.attendanceStatus === 'late')
                );
                const totalBill = reachedCast.reduce((s, a) => s + a.productionRatePkr, 0);
                const totalPayable = reachedCast.reduce((s, a) => s + a.artistRatePkr, 0);
                const commission = totalBill - totalPayable;

                return (
                  <div
                    key={proj.id}
                    className="bkta-glass border border-[#D4AF37] p-6 space-y-4 text-xs"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div>
                        <div className="font-mono text-[#D4AF37]">
                          {proj.projectCode} · {proj.shootDate}
                        </div>
                        <h4 className="font-display text-2xl font-bold text-[#F7F3E8]">
                          {proj.title} — {proj.productionHouse}
                        </h4>
                      </div>
                      <button
                        type="button"
                        onClick={() => approveProjectClosure(proj)}
                        className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 bkta-gold-gradient text-[#070709] font-bold px-5 py-2.5 cursor-pointer hover:brightness-110"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        Approve Closure &amp; Post to Accounts
                      </button>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-[#070709] border border-[#D4AF37]/25 p-4 tabular-nums">
                      <div>
                        <div className="text-[#A8A6B3]">Confirmed Attended</div>
                        <div className="font-mono text-base font-bold text-[#F7F3E8]">
                          {reachedCast.length} Artists
                        </div>
                      </div>
                      <div>
                        <div className="text-[#A8A6B3]">Production Receivable</div>
                        <div className="font-mono text-base font-bold text-emerald-400">
                          {formatPkr(totalBill)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[#A8A6B3]">Artist Payables</div>
                        <div className="font-mono text-base font-bold text-[#F7F3E8]">
                          {formatPkr(totalPayable)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[#A8A6B3]">Agency Gross Margin</div>
                        <div className="font-mono text-base font-bold text-[#F3E5AB]">
                          {formatPkr(commission)}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* TAB 5: DAILY ACCOUNTS */}
      {tab === 'accounts' && canViewAccounts && (
        <DailyAccountsModule
          currentUserUid={user.uid}
          currentUserEmail={user.email || undefined}
          isSuperAdmin={superAdmin}
          isOwner={owner}
          canWriteAccounts={canWriteAccounts}
          transactions={transactions}
          projects={projects}
          assignments={assignments}
          artists={artists}
          onRefresh={loadWorkspaceData}
        />
      )}

      {/* TAB 5B: MANUAL CASH PAYMENT LOG (INTEGRATED WITH DAILY ACCOUNTS) */}
      {tab === 'cash_log' && canWriteAccounts && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bkta-glass border border-[#D4AF37]/25 border-t-2 border-t-[#D4AF37] p-4">
              <div className="text-xs text-[#A8A6B3]">Total Physical Cash Collected</div>
              <div className="font-display text-3xl font-bold text-emerald-400 tabular-nums mt-1">
                {formatPkr(completedCashTotal)}
              </div>
              <div className="text-[11px] text-[#A8A6B3] mt-1">
                Synced directly to Daily Accounts · Petty Cash
              </div>
            </div>
            <div className="bkta-glass border border-[#D4AF37]/25 p-4">
              <div className="text-xs text-[#A8A6B3]">Confirmed Cash Entries</div>
              <div className="font-display text-3xl font-bold text-[#F3E5AB] tabular-nums mt-1">
                {cashLogTransactions.filter((t) => t.status === 'completed').length}
              </div>
              <div className="text-[11px] text-[#A8A6B3] mt-1">Artist &amp; office cash receipts</div>
            </div>
            <div className="bkta-glass border border-[#D4AF37]/25 p-4 flex flex-col justify-between">
              <div>
                <div className="text-xs text-[#A8A6B3]">Pending Cash Slips</div>
                <div className="font-display text-3xl font-bold text-[#F7F3E8] tabular-nums mt-1">
                  {pendingCashSlips.length}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setTab('accounts')}
                className="mt-2 text-left text-xs font-semibold text-[#F3E5AB] hover:underline cursor-pointer"
              >
                Open Daily Accounts Cashbook &rarr;
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
            <form
              onSubmit={handleRecordManualCashPayment}
              className="lg:col-span-2 bkta-glass border border-[#D4AF37]/25 border-t-2 border-t-[#D4AF37] p-5 sm:p-6 space-y-4 h-fit"
            >
              <div className="flex items-center gap-2 text-[#F3E5AB]">
                <Banknote className="w-5 h-5 shrink-0 text-[#D4AF37]" />
                <h3 className="font-display text-2xl font-bold text-[#F7F3E8]">
                  Record Physical Cash Payment
                </h3>
              </div>
              <p className="text-xs text-[#A8A6B3]">
                Log physical cash received from an artist at the office. Posts to Petty Cash and
                marks registration fee paid (eligible referrals can be approved via Pay Referral).
              </p>

              <label className="block text-xs text-[#A8A6B3]">
                Filter Artist Roster
                <input
                  value={cashArtistSearch}
                  onChange={(e) => setCashArtistSearch(e.target.value)}
                  placeholder="Search artist name, BKTA code, or city..."
                  className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
                />
              </label>

              <label className="block text-xs text-[#A8A6B3]">
                Select Registered Artist
                <select
                  value={cashArtistId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setCashArtistId(id);
                    const found = artists.find((a) => a.id === id);
                    if (found) {
                      setCashPartyName(found.fullName);
                      if (
                        cashCategory === 'registration_fee' &&
                        typeof found.registrationFeeAmount === 'number' &&
                        found.registrationFeeAmount > 0
                      ) {
                        setCashAmount(found.registrationFeeAmount);
                      }
                    }
                  }}
                  className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
                >
                  <option value="">-- Walk-in / Manual Artist Name Below --</option>
                  {cashArtistOptions.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.fullName} · {a.artistCode} ({a.registrationFeeStatus.replace(/_/g, ' ')})
                    </option>
                  ))}
                </select>
              </label>

              <label className="block text-xs text-[#A8A6B3]">
                Artist / Payer Name *
                <input
                  required
                  value={cashPartyName}
                  onChange={(e) => setCashPartyName(e.target.value)}
                  placeholder="Full name of artist paying cash"
                  maxLength={160}
                  className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block text-xs text-[#A8A6B3]">
                  Payment Purpose *
                  <select
                    value={cashCategory}
                    onChange={(e) => {
                      const nextCat = e.target.value as
                        | 'registration_fee'
                        | 'certificate_fee'
                        | 'audition_fee';
                      setCashCategory(nextCat);
                      if (nextCat === 'certificate_fee') setCashAmount(BKTA_AGENCY_INFO.certificateFeePkr);
                      else if (nextCat === 'registration_fee') setCashAmount(pricing.activeFeePkr);
                    }}
                    className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
                  >
                    <option value="registration_fee">Artist Registration Fee</option>
                    <option value="certificate_fee">Experience Certificate Fee</option>
                    <option value="audition_fee">Audition / Portfolio Fee</option>
                  </select>
                </label>

                <label className="block text-xs text-[#A8A6B3]">
                  Date Received *
                  <input
                    required
                    type="date"
                    value={cashDate}
                    onChange={(e) => setCashDate(e.target.value)}
                    className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
                  />
                </label>
              </div>

              <div>
                <div className="text-xs text-[#A8A6B3] mb-1.5">
                  Cash Amount (PKR) * · Active Reg Fee: {formatPkr(pricing.activeFeePkr)}
                </div>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {[1250, 2500, 300].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setCashAmount(preset)}
                      className={`px-2.5 py-1 text-[11px] font-mono border cursor-pointer ${
                        cashAmount === preset
                          ? 'bkta-gold-gradient text-[#070709] border-[#D4AF37] font-bold'
                          : 'bg-[#070709] text-[#A8A6B3] border-[#D4AF37]/25 hover:border-[#D4AF37]'
                      }`}
                    >
                      Rs {preset.toLocaleString()}
                    </button>
                  ))}
                </div>
                <input
                  required
                  type="number"
                  min={1}
                  max={500000}
                  value={cashAmount}
                  onChange={(e) => setCashAmount(Number(e.target.value))}
                  className="w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-sm font-mono text-[#F3E5AB] tabular-nums"
                />
              </div>

              {superAdmin && cashCategory === 'registration_fee' && cashAmount < pricing.standardFeePkr && (
                <label className="block text-xs text-[#F3E5AB]">
                  Super Admin Discount Approval Note
                  <input
                    value={cashDiscountNote}
                    onChange={(e) => setCashDiscountNote(e.target.value)}
                    placeholder="e.g. New Year Offer / Zubair Ansari Concession"
                    maxLength={200}
                    className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/40 px-3 py-2 text-xs text-[#F7F3E8]"
                  />
                </label>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block text-xs text-[#A8A6B3]">
                  Contact Mobile
                  <input
                    type="tel"
                    value={cashMobile}
                    onChange={(e) => setCashMobile(e.target.value)}
                    placeholder="03XXXXXXXXX"
                    maxLength={30}
                    className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs font-mono text-[#F7F3E8]"
                  />
                </label>
                <label className="block text-xs text-[#A8A6B3]">
                  Receipt / Voucher Ref
                  <input
                    value={cashRefInput}
                    onChange={(e) => setCashRefInput(e.target.value)}
                    placeholder="Auto BKTA-CASH-..."
                    maxLength={80}
                    className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs font-mono text-[#F7F3E8]"
                  />
                </label>
              </div>

              <label className="block text-xs text-[#A8A6B3]">
                Receipt Notes
                <input
                  value={cashNotes}
                  onChange={(e) => setCashNotes(e.target.value)}
                  placeholder="e.g. Received cash in hand at Karachi office"
                  maxLength={500}
                  className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
                />
              </label>

              <button
                type="submit"
                disabled={cashBusy}
                className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 bkta-gold-gradient text-[#070709] font-bold px-5 py-3 text-xs cursor-pointer hover:brightness-110 disabled:opacity-50"
              >
                <Banknote className="w-4 h-4" />
                {cashBusy
                  ? 'Posting to Petty Cash...'
                  : 'Record Cash Payment & Post to Daily Accounts'}
              </button>
            </form>

            <div className="lg:col-span-3 space-y-5">
              {pendingCashSlips.length > 0 && (
                <div className="bkta-glass border border-[#D4AF37] p-5 space-y-3">
                  <div className="text-xs uppercase tracking-[0.18em] text-[#F3E5AB] font-semibold">
                    Awaiting Cash Handover ({pendingCashSlips.length})
                  </div>
                  <div className="divide-y divide-[#D4AF37]/20 border border-[#D4AF37]/25">
                    {pendingCashSlips.map((tx) => (
                      <div
                        key={tx.txRef}
                        className="p-3 bg-[#070709] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                      >
                        <div>
                          <div className="font-semibold text-[#F7F3E8]">
                            {tx.partyName}{' '}
                            <span className="font-mono text-[#D4AF37]">({tx.txRef})</span>
                          </div>
                          <div className="text-[#A8A6B3] mt-0.5">
                            {tx.txDate} · {tx.category.replace(/_/g, ' ')} ·{' '}
                            <span className="font-mono text-[#F3E5AB]">
                              {formatPkr(tx.amountPkr)}
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={cashBusy}
                          onClick={() => handleConfirmPendingCashSlip(tx)}
                          className="w-full sm:w-auto min-h-[40px] bg-emerald-500 text-[#070709] font-bold px-4 py-2 text-xs cursor-pointer hover:bg-emerald-400 disabled:opacity-50"
                        >
                          Confirm Payment
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <OfficePaymentQrUtility
                linkedAmountPkr={cashAmount}
                linkedPurpose={cashCategory}
                linkedPartyName={cashPartyName}
                linkedRef={cashRefInput}
                onApplyAmountToForm={(amt) => setCashAmount(amt)}
              />

              <div className="bkta-glass border border-[#D4AF37]/25">
                <div className="p-4 sm:p-5 border-b border-[#D4AF37]/20 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display text-2xl font-bold text-[#F7F3E8]">
                      Physical Cash Payment Log
                    </h3>
                    <p className="text-xs text-[#A8A6B3]">
                      All Petty Cash inflows integrated with Daily Accounts (Kia Aya / Kia Gaya).
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={exportCashLogCsv}
                    className="min-h-[38px] inline-flex items-center gap-1.5 border border-[#D4AF37]/35 bg-[#111116] text-[#F3E5AB] px-3 py-1.5 text-xs font-semibold cursor-pointer hover:border-[#D4AF37]"
                  >
                    <Download className="w-3.5 h-3.5 text-[#D4AF37]" /> Export Cash Log CSV
                  </button>
                </div>

                {/* Mobile Cards */}
                <div className="md:hidden divide-y divide-[#D4AF37]/15">
                  {cashLogTransactions.length === 0 ? (
                    <div className="p-6 text-center text-xs text-[#A8A6B3]">
                      No physical cash payments recorded yet.
                    </div>
                  ) : (
                    cashLogTransactions.map((tx) => (
                      <div key={tx.txRef} className="p-4 text-xs space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[#D4AF37] truncate">
                            {tx.txDate} · {tx.txRef}
                          </span>
                          <span
                            className={`font-mono font-bold tabular-nums shrink-0 ${
                              tx.status === 'voided'
                                ? 'line-through text-rose-400'
                                : 'text-emerald-400'
                            }`}
                          >
                            + {formatPkr(tx.amountPkr)}
                          </span>
                        </div>
                        <div className="font-semibold text-[#F7F3E8]">{tx.partyName}</div>
                        <div className="flex items-center justify-between text-[11px] text-[#A8A6B3]">
                          <span>{tx.category.replace(/_/g, ' ')}</span>
                          <span
                            className={
                              tx.status === 'completed'
                                ? 'text-emerald-400'
                                : tx.status === 'voided'
                                  ? 'text-rose-400'
                                  : 'text-[#F3E5AB]'
                            }
                          >
                            {tx.status.toUpperCase()}
                          </span>
                        </div>
                        {tx.notes && <div className="text-[11px] text-[#A8A6B3]">{tx.notes}</div>}
                      </div>
                    ))
                  )}
                </div>

                {/* Desktop Table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[#D4AF37]/25 text-[#A8A6B3] uppercase tracking-wider">
                      <tr>
                        <th className="p-3">Date</th>
                        <th className="p-3">Ref</th>
                        <th className="p-3">Artist / Party</th>
                        <th className="p-3">Purpose</th>
                        <th className="p-3">Status</th>
                        <th className="p-3 text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#D4AF37]/15">
                      {cashLogTransactions.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="p-6 text-center text-[#A8A6B3]">
                            No physical cash payments recorded yet.
                          </td>
                        </tr>
                      ) : (
                        cashLogTransactions.map((tx) => (
                          <tr key={tx.txRef} className="hover:bg-[#070709]/60">
                            <td className="p-3 font-mono whitespace-nowrap">{tx.txDate}</td>
                            <td className="p-3 font-mono text-[#D4AF37] whitespace-nowrap">
                              {tx.txRef}
                            </td>
                            <td className="p-3">
                              <div className="font-medium text-[#F7F3E8]">{tx.partyName}</div>
                              {tx.notes && (
                                <div className="text-[11px] text-[#A8A6B3]">{tx.notes}</div>
                              )}
                            </td>
                            <td className="p-3 whitespace-nowrap">
                              {tx.category.replace(/_/g, ' ')}
                            </td>
                            <td className="p-3 whitespace-nowrap">
                              <span
                                className={`font-mono text-[11px] ${
                                  tx.status === 'completed'
                                    ? 'text-emerald-400'
                                    : tx.status === 'voided'
                                      ? 'text-rose-400'
                                      : 'text-[#F3E5AB]'
                                }`}
                              >
                                {tx.status.toUpperCase()}
                              </span>
                            </td>
                            <td
                              className={`p-3 text-right font-mono font-bold tabular-nums whitespace-nowrap ${
                                tx.status === 'voided'
                                  ? 'line-through text-rose-400'
                                  : 'text-emerald-400'
                              }`}
                            >
                              + {formatPkr(tx.amountPkr)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5C: MONTHLY AUDIT & DAILY ACCOUNT BALANCING */}
      {tab === 'monthly_audit' && canViewAccounts && (
        <div className="space-y-6">
          <div className="no-print bkta-glass border border-[#D4AF37]/25 border-t-2 border-t-[#D4AF37] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <p className="text-xs uppercase tracking-[0.2em] text-[#D4AF37] font-semibold flex items-center gap-1.5">
                <CalendarRange className="w-4 h-4" /> Monthly Audit &amp; Daily Balancing
              </p>
              <h3 className="font-display text-2xl sm:text-3xl font-bold text-[#F7F3E8] mt-1">
                Monthly Audit (Cash · Easypaisa · JazzCash)
              </h3>
              <p className="text-xs text-[#A8A6B3] mt-1">
                Consolidated revenue summary pulled from active payment logs (voided entries
                excluded) for{' '}
                <span className="font-mono text-[#F3E5AB]">{reportMonth || 'All Months'}</span>.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2.5">
              <input
                type="month"
                aria-label="Filter audit month"
                value={reportMonth}
                onChange={(e) => setReportMonth(e.target.value)}
                className="min-h-[42px] bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs font-mono text-[#F7F3E8]"
              />
              <button
                type="button"
                onClick={() => setReportMonth(new Date().toISOString().slice(0, 7))}
                className={`min-h-[42px] px-3 py-2 text-xs border whitespace-nowrap cursor-pointer ${
                  reportMonth === new Date().toISOString().slice(0, 7)
                    ? 'bkta-gold-gradient text-[#070709] border-[#D4AF37] font-bold'
                    : 'bg-[#070709] text-[#A8A6B3] border-[#D4AF37]/25 hover:border-[#D4AF37]'
                }`}
              >
                Current Month
              </button>
              <button
                type="button"
                onClick={() => setReportMonth('')}
                className={`min-h-[42px] px-3 py-2 text-xs border whitespace-nowrap cursor-pointer ${
                  reportMonth === ''
                    ? 'bkta-gold-gradient text-[#070709] border-[#D4AF37] font-bold'
                    : 'bg-[#070709] text-[#A8A6B3] border-[#D4AF37]/25 hover:border-[#D4AF37]'
                }`}
              >
                All Months
              </button>
              <button
                type="button"
                onClick={exportMonthlyReportCsv}
                className="min-h-[42px] inline-flex items-center justify-center gap-1.5 border border-[#D4AF37]/30 bg-[#111116] text-[#F7F3E8] px-3.5 py-2 text-xs whitespace-nowrap cursor-pointer hover:border-[#D4AF37]"
              >
                <Download className="w-3.5 h-3.5 text-[#D4AF37]" /> Export Audit CSV
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="min-h-[42px] inline-flex items-center justify-center gap-1.5 border border-[#D4AF37]/30 bg-[#111116] text-[#F7F3E8] px-3.5 py-2 text-xs whitespace-nowrap cursor-pointer hover:border-[#D4AF37]"
              >
                <Printer className="w-3.5 h-3.5 text-[#D4AF37]" /> Print Audit
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              {
                label: 'Cash (Petty Cash)',
                inflow: monthlyReportData.activeSummary.cashIn,
                outflow: monthlyReportData.activeSummary.cashOut,
                count: monthlyReportData.activeSummary.cashCount,
              },
              {
                label: 'Easypaisa Merchant',
                inflow: monthlyReportData.activeSummary.easypaisaIn,
                outflow: monthlyReportData.activeSummary.easypaisaOut,
                count: monthlyReportData.activeSummary.easypaisaCount,
              },
              {
                label: 'JazzCash Merchant',
                inflow: monthlyReportData.activeSummary.jazzcashIn,
                outflow: monthlyReportData.activeSummary.jazzcashOut,
                count: monthlyReportData.activeSummary.jazzcashCount,
              },
            ].map((ch) => {
              const sharePct =
                monthlyReportData.primaryChannelsTotal > 0
                  ? Math.round((ch.inflow / monthlyReportData.primaryChannelsTotal) * 100)
                  : 0;
              return (
                <div
                  key={ch.label}
                  className="bkta-glass border border-[#D4AF37]/25 border-t-2 border-t-[#D4AF37] p-5 space-y-2"
                >
                  <div className="flex items-center justify-between text-xs text-[#A8A6B3]">
                    <span>{ch.label}</span>
                    <span className="font-mono text-[#D4AF37]">{sharePct}% share</span>
                  </div>
                  <div className="font-display text-3xl font-bold text-emerald-400 tabular-nums">
                    {formatPkr(ch.inflow)}
                  </div>
                  <div className="text-[11px] font-mono text-[#A8A6B3] tabular-nums">
                    {ch.count} receipts · Out {formatPkr(ch.outflow)} · Net{' '}
                    <span className="text-[#F7F3E8]">{formatPkr(ch.inflow - ch.outflow)}</span>
                  </div>
                </div>
              );
            })}

            <div className="bg-[#070709] border border-[#D4AF37] p-5 space-y-2">
              <div className="flex items-center justify-between text-xs text-[#F3E5AB] font-semibold">
                <span>{reportMonth ? `Audit Total (${reportMonth})` : 'All-Time Total'}</span>
                <span className="font-mono text-[11px] text-[#A8A6B3]">
                  Today: {formatPkr(monthlyReportData.todayBucket.totalIn)}
                </span>
              </div>
              <div className="font-display text-3xl font-bold text-[#F3E5AB] tabular-nums">
                {formatPkr(monthlyReportData.activeSummary.totalIn)}
              </div>
              <div className="text-[11px] font-mono text-[#A8A6B3] tabular-nums">
                Outflow {formatPkr(monthlyReportData.activeSummary.totalOut)} · Net{' '}
                <span
                  className={
                    monthlyReportData.activeSummary.netBalance >= 0
                      ? 'text-emerald-400 font-bold'
                      : 'text-rose-400 font-bold'
                  }
                >
                  {formatPkr(monthlyReportData.activeSummary.netBalance)}
                </span>
              </div>
            </div>
          </div>

          <div className="bkta-glass border border-[#D4AF37]/25">
            <div className="p-4 sm:p-5 border-b border-[#D4AF37]/20 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h4 className="font-display text-xl font-bold text-[#F7F3E8]">
                  Consolidated Revenue Summary ({reportMonth || 'All Months'})
                </h4>
                <p className="text-xs text-[#A8A6B3]">
                  Channel-wise audit totals across Cash, Easypaisa, JazzCash and Bank transfers.
                </p>
              </div>
              {monthlyReportData.pendingCashCount > 0 && (
                <div className="text-xs font-mono text-[#F3E5AB]">
                  Pending Cash Slips: {monthlyReportData.pendingCashCount} (
                  {formatPkr(monthlyReportData.pendingCashPkr)})
                </div>
              )}
            </div>

            <div className="md:hidden divide-y divide-[#D4AF37]/15">
              {monthlyReportData.channelAuditRows.map((row) => (
                <div key={row.id} className="p-4 text-xs space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#F7F3E8]">{row.label}</span>
                    <span className="font-mono font-bold text-emerald-400 tabular-nums">
                      {formatPkr(row.revenue)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] font-mono text-[#A8A6B3] tabular-nums">
                    <span>
                      {row.receipts} receipts · {row.sharePct}% share
                    </span>
                    <span>
                      Out {formatPkr(row.outflow)} · Net {formatPkr(row.net)}
                    </span>
                  </div>
                </div>
              ))}
              <div className="p-4 bg-[#070709] text-xs flex items-center justify-between font-mono font-bold">
                <span className="text-[#F3E5AB]">TOTAL CONSOLIDATED REVENUE</span>
                <span className="text-emerald-400 tabular-nums">
                  {formatPkr(monthlyReportData.activeSummary.totalIn)}
                </span>
              </div>
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#D4AF37]/25 text-[#A8A6B3] uppercase tracking-wider">
                  <tr>
                    <th className="p-3">Payment Channel</th>
                    <th className="p-3 text-right">Receipts</th>
                    <th className="p-3 text-right">Revenue Share</th>
                    <th className="p-3 text-right">Total Revenue (Inflow)</th>
                    <th className="p-3 text-right">Outflow / Payouts</th>
                    <th className="p-3 text-right">Net Channel Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#D4AF37]/15">
                  {monthlyReportData.channelAuditRows.map((row) => (
                    <tr key={row.id} className="hover:bg-[#070709]/60">
                      <td className="p-3">
                        <div className="font-semibold text-[#F7F3E8]">{row.label}</div>
                        <div className="text-[11px] text-[#A8A6B3]">{row.note}</div>
                      </td>
                      <td className="p-3 text-right font-mono tabular-nums text-[#F7F3E8]">
                        {row.receipts}
                      </td>
                      <td className="p-3 text-right font-mono tabular-nums text-[#D4AF37]">
                        {row.sharePct}%
                      </td>
                      <td className="p-3 text-right font-mono font-bold text-emerald-400 tabular-nums">
                        {formatPkr(row.revenue)}
                      </td>
                      <td className="p-3 text-right font-mono text-rose-300 tabular-nums">
                        {formatPkr(row.outflow)}
                      </td>
                      <td
                        className={`p-3 text-right font-mono font-bold tabular-nums ${
                          row.net >= 0 ? 'text-[#F3E5AB]' : 'text-rose-400'
                        }`}
                      >
                        {formatPkr(row.net)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="border-t-2 border-[#D4AF37] bg-[#070709]">
                  <tr className="font-mono font-bold">
                    <td className="p-3 text-[#F3E5AB]">
                      CONSOLIDATED TOTAL ({reportMonth || 'ALL MONTHS'})
                    </td>
                    <td className="p-3 text-right text-[#F7F3E8] tabular-nums">
                      {monthlyReportData.channelAuditRows.reduce((s, r) => s + r.receipts, 0)}
                    </td>
                    <td className="p-3 text-right text-[#D4AF37] tabular-nums">100%</td>
                    <td className="p-3 text-right text-emerald-400 tabular-nums">
                      {formatPkr(monthlyReportData.activeSummary.totalIn)}
                    </td>
                    <td className="p-3 text-right text-rose-300 tabular-nums">
                      {formatPkr(monthlyReportData.activeSummary.totalOut)}
                    </td>
                    <td className="p-3 text-right text-[#F3E5AB] tabular-nums">
                      {formatPkr(monthlyReportData.activeSummary.netBalance)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          <div className="bkta-glass border border-[#D4AF37]/25">
            <div className="p-4 sm:p-5 border-b border-[#D4AF37]/20">
              <h4 className="font-display text-xl font-bold text-[#F7F3E8]">
                Daily Account Balancing Breakdown ({reportMonth || 'All Months'})
              </h4>
            </div>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#D4AF37]/25 text-[#A8A6B3] uppercase tracking-wider">
                  <tr>
                    <th className="p-3">Date</th>
                    <th className="p-3 text-right">Easypaisa</th>
                    <th className="p-3 text-right">JazzCash</th>
                    <th className="p-3 text-right">Cash</th>
                    <th className="p-3 text-right">Bank</th>
                    <th className="p-3 text-right">Day Inflow</th>
                    <th className="p-3 text-right">Day Outflow</th>
                    <th className="p-3 text-right">Day Net</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#D4AF37]/15">
                  {monthlyReportData.dailyRows.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="p-6 text-center text-[#A8A6B3]">
                        No completed transactions recorded for {reportMonth || 'this period'}.
                      </td>
                    </tr>
                  ) : (
                    monthlyReportData.dailyRows.map((d) => (
                      <tr key={d.key} className="hover:bg-[#070709]/60">
                        <td className="p-3 font-mono text-[#D4AF37]">{d.key}</td>
                        <td className="p-3 text-right font-mono tabular-nums">
                          {formatPkr(d.easypaisaIn)}
                        </td>
                        <td className="p-3 text-right font-mono tabular-nums">
                          {formatPkr(d.jazzcashIn)}
                        </td>
                        <td className="p-3 text-right font-mono tabular-nums text-emerald-300">
                          {formatPkr(d.cashIn)}
                        </td>
                        <td className="p-3 text-right font-mono tabular-nums">
                          {formatPkr(d.bankIn)}
                        </td>
                        <td className="p-3 text-right font-mono font-bold text-emerald-400 tabular-nums">
                          {formatPkr(d.totalIn)}
                        </td>
                        <td className="p-3 text-right font-mono text-rose-300 tabular-nums">
                          {formatPkr(d.totalOut)}
                        </td>
                        <td
                          className={`p-3 text-right font-mono font-bold tabular-nums ${
                            d.netBalance >= 0 ? 'text-[#F3E5AB]' : 'text-rose-400'
                          }`}
                        >
                          {formatPkr(d.netBalance)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2B: BULK AUDITION NOTIFICATIONS (WHATSAPP / SMS) */}
      {tab === 'audition_alerts' && (canCast || isReceptionist) && (
        <BulkAuditionNotifier
          currentUserUid={user.uid}
          artists={artists}
          communications={communications}
          preselectedArtistId={alertPreselectArtistId}
          onRefresh={loadWorkspaceData}
        />
      )}

      {/* TAB 7: PRODUCTION LEDGERS, PER-HEAD COORDINATION EXPENSE & REMINDERS */}
      {tab === 'prod_billing' && canProdBilling && (
        <ProductionBillingModule
          currentUserUid={user.uid}
          isSuperAdmin={superAdmin}
          isOwner={owner}
          isAccountsManager={isAccountsRole}
          isAgencyManager={isAgencyManager}
          projects={projects}
          onRefreshAccounts={loadWorkspaceData}
        />
      )}

      {/* TAB 8: HR MODULE (EMPLOYEE JOINING FORMS & EMPLOYMENT AGREEMENTS) */}
      {tab === 'hr' && canHr && (
        <HrModulePanel
          currentUserUid={user.uid}
          isSuperAdmin={superAdmin}
          isOwner={owner}
          isAgencyManager={isAgencyManager}
        />
      )}

      {/* TAB 8B: TALENT VIDEO TESTIMONIALS MODERATION */}
      {tab === 'testimonials' && canTestimonials && (
        <div className="space-y-5">
          <div className="bkta-glass border border-[#D4AF37]/30 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <p className="text-[11px] uppercase tracking-[0.2em] text-[#D4AF37] font-semibold">
                Social Proof &amp; Artist Stories
              </p>
              <h3 className="font-display text-2xl sm:text-3xl font-bold text-[#F3E5AB] flex items-center gap-2">
                <Video className="w-5 h-5 text-[#D4AF37]" /> Talent Testimonials Queue (
                {testimonials.length})
              </h3>
              <p className="text-xs text-[#A8A6B3] mt-0.5">
                Review video stories submitted by verified artists before publishing on the home page.
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(['all', 'pending', 'approved', 'rejected'] as const).map((statusKey) => (
                <button
                  key={statusKey}
                  type="button"
                  onClick={() => setTestimonialFilter(statusKey)}
                  className={`min-h-[36px] px-3 py-1.5 text-xs font-semibold border cursor-pointer capitalize ${
                    testimonialFilter === statusKey
                      ? 'bkta-gold-gradient text-[#070709] border-[#D4AF37] font-bold'
                      : 'bg-[#070709] text-[#A8A6B3] border-[#D4AF37]/25 hover:border-[#D4AF37]'
                  }`}
                >
                  {statusKey}
                </button>
              ))}
            </div>
          </div>

          {testimonials.filter((t) => testimonialFilter === 'all' || t.status === testimonialFilter)
            .length === 0 ? (
            <div className="bkta-glass border border-[#D4AF37]/25 p-6 text-xs text-[#A8A6B3]">
              No testimonials in this queue yet.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {testimonials
                .filter((t) => testimonialFilter === 'all' || t.status === testimonialFilter)
                .map((item) => (
                  <div
                    key={item.id}
                    className="bkta-glass border border-[#D4AF37]/30 p-5 space-y-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="font-display text-xl font-bold text-[#F7F3E8]">
                          {item.artistName}
                        </div>
                        <div className="font-mono text-[11px] text-[#D4AF37]">
                          {item.artistCode}
                          {item.city ? ` · ${item.city}` : ''}
                          {item.roleTitle ? ` · ${item.roleTitle}` : ''}
                        </div>
                      </div>
                      <span
                        className={`font-mono text-[10px] font-bold uppercase px-2 py-0.5 border ${
                          item.status === 'approved'
                            ? 'border-emerald-500/60 text-emerald-300 bg-emerald-950/30'
                            : item.status === 'rejected'
                              ? 'border-rose-500/60 text-rose-300 bg-rose-950/30'
                              : 'border-[#D4AF37] text-[#F3E5AB] bg-[#D4AF37]/15'
                        }`}
                      >
                        {item.status}
                      </span>
                    </div>

                    <p className="text-sm text-[#F7F3E8]/90 italic leading-relaxed">
                      &ldquo;{item.quote}&rdquo;
                    </p>

                    {item.videoUrl && (
                      <div className="bg-[#070709] border border-[#D4AF37]/25 p-2">
                        {item.videoUrl.startsWith('data:video/') ||
                        /\.(mp4|webm|ogg)(\?.*)?$/i.test(item.videoUrl) ? (
                          <video
                            controls
                            preload="metadata"
                            src={item.videoUrl}
                            className="w-full max-h-52 bg-black"
                          />
                        ) : (
                          <a
                            href={item.videoUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="text-xs font-mono text-[#F3E5AB] hover:underline break-all"
                          >
                            Open Video Clip: {item.videoUrl}
                          </a>
                        )}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {item.status !== 'approved' ? (
                        <button
                          type="button"
                          onClick={() => void handleModerateTestimonial(item, 'approved')}
                          className="flex-1 min-h-[38px] bg-emerald-500 text-[#070709] font-bold px-3 py-1.5 cursor-pointer hover:bg-emerald-400"
                        >
                          Approve &amp; Publish
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleModerateTestimonial(item, 'pending')}
                          className="flex-1 min-h-[38px] border border-[#D4AF37]/50 text-[#F3E5AB] font-semibold px-3 py-1.5 cursor-pointer hover:bg-[#D4AF37]/10"
                        >
                          Unpublish (Revert to Pending)
                        </button>
                      )}
                      {item.status !== 'rejected' && (
                        <button
                          type="button"
                          onClick={() => void handleModerateTestimonial(item, 'rejected')}
                          className="min-h-[38px] border border-amber-500/50 text-amber-200 px-3 py-1.5 cursor-pointer hover:bg-amber-950/30"
                        >
                          Reject
                        </button>
                      )}
                      {(superAdmin || owner) && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteTestimonial(item)}
                          aria-label={`Delete testimonial by ${item.artistName}`}
                          className="min-h-[38px] border border-rose-500/50 text-rose-300 px-3 py-1.5 inline-flex items-center gap-1 cursor-pointer hover:bg-rose-950/30"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Delete
                        </button>
                      )}
                    </div>
                  </div>
                ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 8B-II: GROWTH INTELLIGENCE & SOCIAL MEDIA CENTER */}
      {tab === 'growth_social' && canGrowthSocial && (
        <GrowthSocialCenter
          user={user}
          canWriteOperations={superAdmin || owner || isAgencyManager || isSocialRole || isAccountsRole}
          canDeleteRecords={superAdmin || owner}
          artists={artists}
          transactions={transactions}
          prodBillings={prodBillings}
          staffList={staffList}
          onJumpToArtist={(artistId) => {
            const found = artists.find((a) => a.id === artistId || a.uid === artistId);
            if (found) {
              setTab('talent');
              setTalentSearch(found.artistCode);
              void inspectArtist(found);
            }
          }}
          onNotifyBanner={(msg) => setBannerMsg(msg)}
        />
      )}

      {/* TAB 8C: CENTRALIZED COMPANY PROFILE & SETTINGS MODULE */}
      {tab === 'company_settings' && canCompanySettings && (
        <CompanySettingsModule
          currentUserUid={user.uid}
          currentUserEmail={user.email || ''}
          isSuperAdmin={superAdmin}
          isOwner={owner}
          isAccountsRole={isAccountsRole}
          isAgencyManager={isAgencyManager}
          artists={artists}
          projects={projects}
          auditions={auditions}
          assignments={assignments}
          productionHousesCount={prodLedgers.length}
        />
      )}

      {/* TAB 9: CMS & STAFF ROLES */}
      {tab === 'cms_roles' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {canCms && (
            <form
              onSubmit={handlePublishUpdate}
              className="bkta-glass border border-[#D4AF37]/25 p-6 space-y-4"
            >
              <h3 className="font-display text-2xl font-bold text-[#F7F3E8]">
                Publish Public Website Update / Audition News ({updates.length})
              </h3>
              <input
                required
                value={updTitle}
                onChange={(e) => setUpdTitle(e.target.value)}
                placeholder="Headline (e.g. Open Auditions February 2027)"
                className="w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <select
                  value={updCategory}
                  onChange={(e) =>
                    setUpdCategory(e.target.value as SiteUpdateRecord['category'])
                  }
                  className="bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
                >
                  <option value="News">News</option>
                  <option value="Audition">Audition</option>
                  <option value="Past Work">Past Work</option>
                  <option value="Success Story">Success Story</option>
                </select>
                <input
                  required
                  value={updDateLabel}
                  onChange={(e) => setUpdDateLabel(e.target.value)}
                  placeholder="Date Label"
                  className="bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
                />
              </div>
              <textarea
                required
                rows={3}
                value={updSummary}
                onChange={(e) => setUpdSummary(e.target.value)}
                placeholder="Update summary displayed on Home & Updates pages..."
                className="w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
              />
              <button
                type="submit"
                className="w-full sm:w-auto min-h-[44px] bkta-gold-gradient text-[#070709] font-bold px-5 py-2.5 text-xs cursor-pointer hover:brightness-110"
              >
                Publish Update
              </button>
            </form>
          )}

          {(canManageRoles || owner || isAgencyManager) && (
            <div className="bkta-glass border border-[#D4AF37]/25 p-6 space-y-5">
              {canManageRoles ? (
                <>
                  <form
                    onSubmit={handleCreateStaffAccount}
                    className="bg-[#070709] border border-[#D4AF37]/40 p-4 space-y-3"
                  >
                    <h3 className="font-display text-xl font-bold text-[#F3E5AB] flex items-center gap-2">
                      <UserPlus className="w-4 h-4 text-[#D4AF37]" /> Create Staff / Admin Login Account
                    </h3>
                    <p className="text-[11px] text-[#A8A6B3]">
                      Provision an Email &amp; Password portal login directly with assigned role permissions without interrupting your active Super Admin session.
                    </p>
                    {newStaffError && (
                      <div className="border border-[#E11D48]/60 bg-[#E11D48]/15 px-3 py-2 text-xs text-rose-200">
                        {newStaffError}
                      </div>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                      <input
                        required
                        value={newStaffName}
                        onChange={(e) => setNewStaffName(e.target.value)}
                        placeholder="Staff Full Name *"
                        className="bg-[#111116] border border-[#D4AF37]/30 px-3 py-2 text-[#F7F3E8]"
                      />
                      <input
                        required
                        type="email"
                        value={newStaffEmail}
                        onChange={(e) => setNewStaffEmail(e.target.value)}
                        placeholder="Staff Login Email *"
                        className="bg-[#111116] border border-[#D4AF37]/30 px-3 py-2 text-[#F7F3E8]"
                      />
                      <input
                        required
                        type="password"
                        minLength={6}
                        value={newStaffPassword}
                        onChange={(e) => setNewStaffPassword(e.target.value)}
                        placeholder="Initial Password (min 6 chars) *"
                        className="bg-[#111116] border border-[#D4AF37]/30 px-3 py-2 text-[#F7F3E8]"
                      />
                      <select
                        value={newStaffRole}
                        onChange={(e) => setNewStaffRole(e.target.value as StaffRoleType)}
                        className="bg-[#111116] border border-[#D4AF37]/30 px-3 py-2 text-[#F7F3E8]"
                      >
                        {ASSIGNABLE_ROLES.map((roleKey) => (
                          <option key={roleKey} value={roleKey}>
                            {getStaffRoleLabel(roleKey)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <label className="inline-flex items-center gap-2 text-xs text-[#F3E5AB] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={newStaffMakeSuperAdmin}
                        onChange={(e) => setNewStaffMakeSuperAdmin(e.target.checked)}
                        className="accent-[#D4AF37] w-4 h-4"
                      />
                      Grant Super Admin full system clearance
                    </label>
                    <div>
                      <button
                        type="submit"
                        disabled={newStaffBusy}
                        className="min-h-[40px] bkta-gold-gradient text-[#070709] font-bold px-4 py-2 text-xs cursor-pointer hover:brightness-110 disabled:opacity-55"
                      >
                        {newStaffBusy ? 'Creating Account...' : 'Create Staff Login & Assign Role'}
                      </button>
                    </div>
                  </form>

                  <form onSubmit={handleAssignStaffRole} className="space-y-3 border-t border-[#D4AF37]/20 pt-4">
                    <h3 className="font-display text-2xl font-bold text-[#F7F3E8] flex items-center gap-2">
                      <UserCog className="w-5 h-5 text-[#D4AF37]" /> Assign Staff, Owner &amp;
                      Production Roles
                    </h3>
                    <p className="text-xs text-[#A8A6B3]">
                      Super Admin ({settings.superAdminName}) governance: select a signed-in user
                      below or enter their Firebase UID to assign official BKTA designations and
                      duties.
                    </p>

                    <div>
                      <label className="block text-[11px] uppercase tracking-wider text-[#D4AF37] mb-1">
                        Pick Signed-In User ({registeredUsers.length})
                      </label>
                      <select
                        value={registeredUsers.some((u) => u.uid === staffUidInput) ? staffUidInput : ''}
                        onChange={(e) => {
                          const picked = registeredUsers.find((u) => u.uid === e.target.value);
                          setStaffFormError(null);
                          if (picked) {
                            setStaffUidInput(picked.uid);
                            setStaffEmailInput(picked.email);
                            setStaffNameInput(picked.displayName);
                          }
                        }}
                        className="w-full bg-[#070709] border border-[#D4AF37]/40 px-3 py-2 text-xs text-[#F7F3E8]"
                      >
                        <option value="">-- Select a signed-in user to auto-fill UID --</option>
                        {registeredUsers.map((u) => (
                          <option key={u.uid} value={u.uid}>
                            {u.displayName} {u.email ? `— ${u.email}` : ''} ({u.uid})
                          </option>
                        ))}
                      </select>
                    </div>

                    {staffFormError && (
                      <div className="border border-[#E11D48]/60 bg-[#E11D48]/15 px-3 py-2 text-xs text-rose-200">
                        {staffFormError}
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input
                        required
                        value={staffUidInput}
                        onChange={(e) => {
                          setStaffUidInput(e.target.value);
                          if (staffFormError) setStaffFormError(null);
                        }}
                        placeholder="Firebase User UID (no spaces) *"
                        className="bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs font-mono text-[#F7F3E8]"
                      />
                      <input
                        required
                        type="email"
                        value={staffEmailInput}
                        onChange={(e) => {
                          setStaffEmailInput(e.target.value);
                          if (staffFormError) setStaffFormError(null);
                        }}
                        placeholder="Email *"
                        className="bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
                      />
                      <input
                        value={staffNameInput}
                        onChange={(e) => setStaffNameInput(e.target.value)}
                        placeholder="Full Name"
                        className="bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
                      />
                      <select
                        value={staffRoleInput}
                        onChange={(e) => setStaffRoleInput(e.target.value as StaffRoleType)}
                        className="bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
                      >
                        {ASSIGNABLE_ROLES.map((roleKey) => (
                          <option key={roleKey} value={roleKey}>
                            {getStaffRoleLabel(roleKey)}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="bg-[#070709] border border-[#D4AF37]/20 p-3 text-[11px] text-[#A8A6B3]">
                      <span className="text-[#F3E5AB] font-semibold block mb-0.5">
                        Assigned Duties ({getStaffRoleLabel(staffRoleInput)}):
                      </span>
                      {STAFF_ROLE_DEFINITIONS[staffRoleInput]?.duties}
                    </div>

                    <button
                      type="submit"
                      className="w-full sm:w-auto min-h-[44px] bkta-gold-gradient text-[#070709] font-bold px-5 py-2.5 text-xs cursor-pointer hover:brightness-110"
                    >
                      Save Staff Designation
                    </button>
                  </form>
                </>
              ) : (
                <div className="bg-[#070709] border border-[#D4AF37]/25 p-4 text-xs text-[#A8A6B3]">
                  <div className="font-semibold text-[#F3E5AB] mb-1 flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-[#D4AF37]" /> Role Governance Protected
                  </div>
                  Creating, editing or revoking staff &amp; owner designations is reserved for
                  Super Admin ({settings.superAdminName}).
                </div>
              )}

              <div className="border-t border-[#D4AF37]/20 pt-4 space-y-2">
                <div className="text-xs font-semibold text-[#D4AF37] flex items-center gap-1.5">
                  <Briefcase className="w-3.5 h-3.5" /> Provisioned Staff &amp; Partners (
                  {staffList.length})
                </div>
                {staffList.map((s) => (
                  <div
                    key={s.uid}
                    className="bg-[#070709] border border-[#D4AF37]/25 p-3 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-[#F7F3E8] flex items-center gap-2">
                        <span>{s.displayName}</span>
                        <span className="text-[10px] font-mono px-1.5 py-0.5 border border-[#D4AF37]/30 text-[#F3E5AB]">
                          {getStaffRoleLabel(s.role)}
                        </span>
                      </div>
                      <div className="text-[#A8A6B3] font-mono break-all mt-0.5">{s.email}</div>
                      {STAFF_ROLE_DEFINITIONS[s.role]?.duties && (
                        <div className="text-[11px] text-[#A8A6B3] mt-1 line-clamp-2">
                          {STAFF_ROLE_DEFINITIONS[s.role].duties}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className={s.active ? 'text-emerald-400' : 'text-rose-400'}>
                        {s.active ? 'Active' : 'Disabled'}
                      </span>
                      {canManageRoles && (
                        <button
                          type="button"
                          onClick={() => handleToggleStaffActive(s)}
                          className="border border-[#D4AF37]/30 px-2.5 py-1 text-[11px] text-[#F3E5AB] cursor-pointer hover:border-[#D4AF37]"
                        >
                          {s.active ? 'Disable' : 'Activate'}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 10: ANDROID APP LIVE PREVIEW & AUTO-SYNC */}
      {tab === 'android_app' && (
        <AndroidAppCompanionPanel
          defaultPreviewHash="#home"
          portalLabel="Admin & Staff Studio"
          isAdminOrStaff
        />
      )}
    </section>
  );
}
