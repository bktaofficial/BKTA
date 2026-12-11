export {
  KARACHI_AREA_OPTIONS,
  KARACHI_ZONE_AREAS,
  cmToFeetDisplay,
  computeCampaignPerformance,
  deduplicateCompletedRevenuePkr,
  extractUtmFromLocation,
  formatHeightDisplay,
  formatMetricOrNa,
  getKarachiZone,
  isDuplicateLeadPhone,
  parseHeightFeetInput,
  type KarachiZone,
  type UtmAttribution,
} from '../utils/growthMetrics';

export type PortalRole = 'artist' | 'staff' | 'admin' | 'production_house';
export type StaffRoleType =
  | 'owner'
  | 'agency_manager'
  | 'receptionist'
  | 'registration_officer'
  | 'talent_manager'
  | 'social_media'
  | 'production_house'
  | 'casting_manager'
  | 'accounts_manager'
  | 'ad_coordinator'
  | 'content_editor';

export type GenderType = 'Male' | 'Female' | 'Other';
export type DialogueType = 'Talky' | 'Mute' | 'Both';
export type ExperienceTier = 'Fresh' | 'Senior';
export type GrowthTier = 'Rising' | 'Established' | 'Featured' | 'Star';
export type VerificationStatus =
  | 'pending_payment'
  | 'pending_office_verification'
  | 'verified'
  | 'rejected';
export type FeeStatus = 'unpaid' | 'pending_confirmation' | 'paid';
export type PaymentMethod = 'JazzCash' | 'Easypaisa' | 'Bank' | 'Cash' | 'Pending';
export type ProjectType =
  | 'Television Drama'
  | 'Feature Film'
  | 'Commercial / TVC'
  | 'Music Video'
  | 'Digital Series';
export type ProjectStatus = 'open' | 'active' | 'pending_closure' | 'closed';
export type InvoiceStatus = 'unbilled' | 'billed' | 'paid';
export type OfferStatus = 'sent' | 'accepted' | 'declined';
export type AttendanceStatus = 'pending' | 'reached' | 'late' | 'absent';
export type PayoutStatus = 'pending_closure' | 'earned_unpaid' | 'paid';
export type WhatsappStatus = 'queued' | 'sent' | 'delivered' | 'read' | 'failed';
export type TransactionDirection = 'inflow' | 'outflow';
export type TransactionStatus = 'pending' | 'completed' | 'failed' | 'voided';
export type TransactionCategory =
  | 'registration_fee'
  | 'certificate_fee'
  | 'audition_fee'
  | 'production_receivable'
  | 'artist_payout'
  | 'referral_commission'
  | 'production_coordination_expense'
  | 'office_rent'
  | 'staff_salary'
  | 'utilities'
  | 'marketing'
  | 'onset_conveyance_food'
  | 'studio_equipment'
  | 'misc_expense';
export type FinancialAccount =
  | 'JazzCash Merchant'
  | 'Easypaisa Merchant'
  | 'Meezan Bank'
  | 'HBL'
  | 'Petty Cash';

export type BillPaymentStatus = 'pending' | 'partially_paid' | 'cleared' | 'paid';
export type CoordinationPayoutStatus =
  | 'locked_until_bill_cleared'
  | 'eligible_payable'
  | 'paid';

export const BKTA_AGENCY_INFO = {
  name: 'Bushra Khan Talent Agency (BKTA)',
  shortName: 'BKTA',
  proprietor: 'Bushra Khan',
  superAdminName: 'Super Admin',
  superAdminEmail: 'bushrakhantalentagency@gmail.com',
  ntn: 'K642021-6',
  foundedYear: 2022,
  whatsappRaw: '923112937869',
  phoneDisplay: '+92-311-2937869',
  domain: 'www.bktalentagency.com',
  address: 'SI-07, 6th Floor, Mateen Shopping Galaxy, Block 10-A, Gulshan-e-Iqbal, Karachi',
  footerCopyright: '© Bushra Khan Talent Agency (BKTA), Karachi. Rights Reserved 2026-27',
  officeCoords: {
    lat: 24.9180,
    lng: 67.0971,
  },
  androidPackage: 'com.aistudio.bkta.kqzmrt',
  registrationFeePkr: 2500,
  standardFeePkr: 2500,
  promoFeePkr: 1250,
  promoEndDate: '2027-01-15',
  referralCommissionPkr: 100,
  certificateFeePkr: 300,
  clientsServed: [
    'BJ Production',
    'Big Bang Entertainment',
    'Six Sigma Plus',
    'MD Productions',
    'Green TV Entertainment',
    'TNI Production',
    'iDream Entertainment',
    '7th Sky Entertainment',
    'Master Mind / Usmani Studio',
    'Digital Units',
  ],
  verifiedStats: {
    callSheets60d: 97,
    placements60d: 596,
    peakSingleDay: 33,
    augCallSheets: 46,
    augArtists: 191,
    sepCallSheets: 51,
    sepArtists: 405,
  },
  overallCastingProgress: {
    base2022To2026Total: 11410,
    year2025Total: 2700,
    year2026Total: 3710,
    monthly2026: [
      { month: 'Jan', count: 305 },
      { month: 'Feb', count: 210 },
      { month: 'Mar', count: 400 },
      { month: 'Apr', count: 375 },
      { month: 'May', count: 250 },
      { month: 'Jun', count: 170 },
      { month: 'Jul', count: 270 },
      { month: 'Aug', count: 249 },
      { month: 'Sep', count: 491 },
      { month: 'Oct', count: 350 },
      { month: 'Nov', count: 270 },
      { month: 'Dec', count: 370 },
    ],
  },
} as const;

export interface PublicCastingStatsRecord {
  id?: string;
  total2027Plus: number;
  monthlyCountsJson: string;
  lastUpdatedDate?: string;
  updatedAt?: unknown;
}

export interface ActiveRegistrationPricing {
  standardFeePkr: number;
  activeFeePkr: number;
  isNewYearOffer: boolean;
  promoEndDate: string;
  switchDate: string;
  discountPct: number;
}

export function getActiveRegistrationPricing(now: Date = new Date()): ActiveRegistrationPricing {
  // Format YYYY-MM-DD in Asia/Karachi timezone so pricing switches cleanly at midnight PKT on 2027-01-16
  let dateKey = '';
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Karachi',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
    dateKey = parts;
  } catch {
    dateKey = now.toISOString().slice(0, 10);
  }
  const isNewYearOffer = dateKey <= BKTA_AGENCY_INFO.promoEndDate;
  return {
    standardFeePkr: BKTA_AGENCY_INFO.standardFeePkr,
    activeFeePkr: isNewYearOffer
      ? BKTA_AGENCY_INFO.promoFeePkr
      : BKTA_AGENCY_INFO.standardFeePkr,
    isNewYearOffer,
    promoEndDate: BKTA_AGENCY_INFO.promoEndDate,
    switchDate: '2027-01-16',
    discountPct: isNewYearOffer ? 50 : 0,
  };
}

export const STAFF_ROLE_DEFINITIONS: Record<
  StaffRoleType,
  {
    label: string;
    shortLabel: string;
    duties: string;
    tier: 'executive' | 'staff' | 'partner';
  }
> = {
  owner: {
    label: 'Owner (Bushra Khan)',
    shortLabel: 'Owner',
    duties:
      'Executive casting approvals, production house coordination, outdoor meetings, on-set talent management and final talent approval (financial ledger locks & voiding reserved for Super Admin).',
    tier: 'executive',
  },
  agency_manager: {
    label: 'Agency Manager',
    shortLabel: 'Agency Manager',
    duties:
      'Manage overall office operations, supervise staff, review daily performance and coordinate with production houses.',
    tier: 'staff',
  },
  receptionist: {
    label: 'Receptionist',
    shortLabel: 'Receptionist',
    duties:
      'Greet/handle walk-in and incoming artists, manage phone and WhatsApp calls, schedule meetings and guide registration.',
    tier: 'staff',
  },
  registration_officer: {
    label: 'Artist Registration Officer',
    shortLabel: 'Registration Officer',
    duties:
      'Collect CNIC, photos and profile info; record and upload audition videos; maintain artist database; manage studio lighting, camera and sound for auditions; edit audition clips; and deliver/upload videos to the relevant person or talent.',
    tier: 'staff',
  },
  talent_manager: {
    label: 'Talent Manager',
    shortLabel: 'Talent Manager',
    duties:
      'After a shoot is created, mark on-set attendance, follow up repeatedly on shoot dates and times, ensure shoot reporting and coordinate pack-up.',
    tier: 'staff',
  },
  social_media: {
    label: 'Social Media',
    shortLabel: 'Social Media',
    duties:
      'Manage official social media accounts, edit and publish reels, BTS, casting posts and promotional creatives while driving digital outreach.',
    tier: 'staff',
  },
  production_house: {
    label: 'Production House Partner',
    shortLabel: 'Production House',
    duties:
      'Submit casting briefs, filter Casting Directory talent, review call sheets, rate on-set artists and track project billing status.',
    tier: 'partner',
  },
  casting_manager: {
    label: 'Casting & Registration Lead (Legacy)',
    shortLabel: 'Casting Lead',
    duties:
      'Verify talent profiles, coordinate auditions and assemble balanced project shortlists.',
    tier: 'staff',
  },
  accounts_manager: {
    label: 'Accounts Officer (Legacy)',
    shortLabel: 'Accounts',
    duties:
      'Record daily cash/bank/wallet receipts and monitor monthly revenue audits.',
    tier: 'staff',
  },
  ad_coordinator: {
    label: 'Talent Manager / On-Set Lead',
    shortLabel: 'Talent Manager',
    duties:
      'Mark on-set attendance, follow up repeatedly on shoot dates and times, ensure shoot reporting and coordinate pack-up.',
    tier: 'staff',
  },
  content_editor: {
    label: 'Social Media & CMS Editor',
    shortLabel: 'Social Media',
    duties:
      'Manage official social media accounts, edit and publish reels, BTS, casting posts and promotional creatives.',
    tier: 'staff',
  },
};

export function getStaffRoleLabel(role?: StaffRoleType | null): string {
  if (!role) return 'Staff';
  return STAFF_ROLE_DEFINITIONS[role]?.label || role;
}

export const VALIDATION_PATTERNS = {
  id: /^[a-zA-Z0-9_-]+$/,
  artistCode: /^BKTA-[0-9]{4}-[0-9]{5}$/,
  cnic: /^[0-9]{5}-[0-9]{7}-[0-9]$/,
  pkMobile: /^03[0-9]{9}$/,
} as const;

export const MAX_LENGTHS = {
  fullName: 120,
  city: 80,
  complexion: 60,
  eyeColor: 40,
  build: 40,
  hair: 40,
  auditionDate: 40,
  auditionNotes: 500,
  photoUrl: 120000,
  socialUrl: 200,
  bio: 1000,
  residentialAddress: 300,
  notes: 1500,
  messageBody: 1000,
} as const;

export const APP_RATING_BONUS_POINTS = 25;

export const ARTIST_CATEGORIES = [
  'Artist / Actor',
  'Artist / Actress',
  'Character Artist',
  'Junior Artist Male',
  'Jr. Artist Female',
  'Child Artist',
  'Model',
  'Voice Artist',
  'Dancer / Performer',
  'Ensemble / Continuity',
] as const;

export const PERFORMANCE_TAGS = [
  'Commercial Model',
  'Voiceover',
  'Extra',
  'Lead Actor',
  'Character Artist',
  'Ramp Model',
  'Host / Anchor',
  'Comedian',
  'Action / Stunt',
  'Child Star',
  'Print / Brand Model',
] as const;

export const COMMON_SKILLS = [
  'Drama Acting',
  'Comedy Timing',
  'Commercial Modeling',
  'Ramp Walk',
  'Urdu Diction',
  'Voiceover / Dubbing',
  'Horse Riding',
  'Martial Arts / Action',
  'Singing',
  'Dancing',
  'Driving',
  'Swimming',
] as const;

export const COMMON_LANGUAGES = [
  'Urdu',
  'English',
  'Punjabi',
  'Sindhi',
  'Pashto',
  'Balochi',
  'Siraiki',
] as const;

export const PAKISTAN_CITIES = [
  'Karachi',
  'Lahore',
  'Islamabad',
  'Rawalpindi',
  'Hyderabad',
  'Multan',
  'Faisalabad',
  'Peshawar',
  'Quetta',
] as const;

export const FINANCIAL_ACCOUNTS: FinancialAccount[] = [
  'JazzCash Merchant',
  'Easypaisa Merchant',
  'Meezan Bank',
  'HBL',
  'Petty Cash',
];

export interface InternalRatingRubric {
  actingSkill: number;
  cameraConfidence: number;
  punctuality: number;
  professionalism: number;
  overall: number;
  notes?: string;
  ratedBy?: string;
  ratedByRole?: string;
  updatedAtLabel?: string;
}

export interface UserProfile {
  id?: string;
  uid: string;
  displayName: string;
  email: string;
  portalRole: PortalRole;
  artistId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StaffRoleRecord {
  id?: string;
  uid: string;
  email: string;
  displayName: string;
  role: StaffRoleType;
  organization?: string;
  dutiesNote?: string;
  active: boolean;
  assignedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ArtistProfile {
  id?: string;
  uid: string;
  artistCode: string;
  fullName: string;
  city: string;
  area?: string;
  age: number;
  gender: GenderType;
  heightCm?: number;
  heightFeet?: string;
  weightKg?: number;
  complexion?: string;
  eyeColor?: string;
  build?: string;
  hair?: string;
  categories: string[];
  dialogueType: DialogueType;
  experienceTier: ExperienceTier;
  growthTier: GrowthTier;
  experienceYears?: number;
  skills: string[];
  performanceTags?: string[];
  languages: string[];
  rating: number;
  ratingCount?: number;
  internalRating?: InternalRatingRubric;
  shootsCompleted: number;
  offersReceived?: number;
  offersAccepted?: number;
  verificationStatus: VerificationStatus;
  registrationFeeStatus: FeeStatus;
  registrationFeeAmount?: number;
  paymentMethod?: PaymentMethod;
  discountAppliedPkr?: number;
  discountApprovedBy?: string;
  discountReason?: string;
  referredByCode?: string;
  referredByUid?: string;
  referralRewardPaid?: boolean;
  referralEarningsPkr?: number;
  referredCount?: number;
  auditionDate?: string;
  auditionNotes?: string;
  photoUrl?: string;
  isMinor: boolean;
  available: boolean;
  totalEarned: number;
  totalPaid: number;
  socialInstagram?: string;
  socialTiktok?: string;
  socialFacebook?: string;
  socialYoutube?: string;
  bio?: string;
  utmSource?: string;
  utmCampaign?: string;
  appRated?: boolean;
  appRatingScore?: number;
  appRatingPoints?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ArtistPIIRecord {
  uid: string;
  fatherOrHusbandName: string;
  dob?: string;
  nationality?: string;
  cnic?: string;
  maskedCnic?: string;
  residentialAddress?: string;
  postalCode?: string;
  email: string;
  mobile1: string;
  mobile1Whatsapp: boolean;
  mobile2?: string;
  guardianName?: string;
  guardianCnic?: string;
  childBForm?: string;
  guardianConsent?: boolean;
  cnicFrontUploaded?: boolean;
  cnicBackUploaded?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PublicVerificationRecord {
  id?: string;
  uid: string;
  artistId: string;
  artistCode: string;
  fullName: string;
  city?: string;
  categories?: string[];
  performanceTags?: string[];
  photoUrl?: string;
  experienceTier: ExperienceTier;
  growthTier: GrowthTier;
  rating: number;
  shootsCompleted: number;
  verificationStatus: VerificationStatus;
  certificateIssued: boolean;
  updatedAt?: unknown;
}

export interface CastingCallRecord {
  id?: string;
  title: string;
  productionHouse: string;
  projectType: ProjectType;
  city: string;
  roleType: DialogueType;
  ageMin?: number;
  ageMax?: number;
  requiredSkills?: string[];
  requiredCount: number;
  shootDate?: string;
  description?: string;
  visibility: 'public' | 'internal';
  status: 'open' | 'closed';
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ProjectRecord {
  id?: string;
  projectCode: string;
  title: string;
  productionHouse: string;
  productionHouseUid?: string;
  city: string;
  locationAddress?: string;
  shootDate: string;
  callTime?: string;
  requiredCount: number;
  seniorRatioPct: number;
  freshRatioPct: number;
  productionRatePkr: number;
  artistRatePkr: number;
  status: ProjectStatus;
  assignedAdUid?: string;
  notes?: string;
  invoiceStatus: InvoiceStatus;
  totalBilledPkr?: number;
  totalReceivedPkr?: number;
  createdBy: string;
  approvedBy?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ProjectAssignmentRecord {
  id?: string;
  projectId: string;
  projectTitle: string;
  productionHouse: string;
  shootDate: string;
  artistId: string;
  artistUid: string;
  artistCode?: string;
  artistName: string;
  experienceTier: ExperienceTier;
  roleLabel?: string;
  offerStatus: OfferStatus;
  attendanceStatus: AttendanceStatus;
  adNotes?: string;
  adRating?: number;
  artistRatePkr: number;
  productionRatePkr: number;
  payoutStatus: PayoutStatus;
  payoutRef?: string;
  payoutMode?: string;
  whatsappStatus?: WhatsappStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ProjectMessageRecord {
  id?: string;
  projectId: string;
  senderUid: string;
  senderName: string;
  senderRole: string;
  body: string;
  createdAt?: unknown;
}

export interface TransactionRecord {
  id?: string;
  txRef: string;
  direction: TransactionDirection;
  category: TransactionCategory;
  account: FinancialAccount;
  amountPkr: number;
  status: TransactionStatus;
  artistId?: string;
  artistUid?: string;
  referredArtistUid?: string;
  projectId?: string;
  productionHouseId?: string;
  partyName: string;
  mobileAccount?: string;
  notes?: string;
  txDate: string;
  recordedBy: string;
  voidReason?: string;
  voidedBy?: string;
  voidedAtLabel?: string;
  reversedFromRef?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ProductionLeadRecord {
  id?: string;
  productionHouse: string;
  contactName: string;
  contactPhone: string;
  projectTitle: string;
  city: string;
  roleSummary: string;
  requiredCount: number;
  shootDates?: string;
  status: 'new' | 'project_opened' | 'archived';
  submittedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SiteUpdateRecord {
  id?: string;
  title: string;
  category: 'News' | 'Audition' | 'Past Work' | 'Success Story';
  summary: string;
  dateLabel: string;
  published: boolean;
  authorUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type NotificationChannel = 'WhatsApp' | 'SMS';
export type CommunicationCategory =
  | 'audition_invite'
  | 'audition_reminder'
  | 'verification_update'
  | 'payment_reminder';
export type CommunicationDeliveryStatus = 'sent' | 'queued' | 'failed';

export interface ArtistCommunicationRecord {
  id?: string;
  commRef: string;
  artistId: string;
  artistUid: string;
  artistCode: string;
  artistName: string;
  channel: NotificationChannel;
  category: CommunicationCategory;
  auditionDate?: string;
  auditionTime?: string;
  recipientMobile: string;
  messageBody: string;
  deliveryStatus: CommunicationDeliveryStatus;
  dispatchBatchId?: string;
  sentAtLabel: string;
  sentBy: string;
  createdAt?: unknown;
}

export interface AuditionRecord {
  id?: string;
  artistId: string;
  artistUid: string;
  artistCode: string;
  artistName: string;
  auditionDate: string;
  auditionTime?: string;
  studioLocation: string;
  officerUid: string;
  officerName: string;
  status: 'scheduled' | 'recorded' | 'edited' | 'delivered' | 'cancelled';
  videoClipUrl?: string;
  notes?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AppNotificationRecord {
  id?: string;
  recipientUid: string;
  title: string;
  body: string;
  type: 'audition' | 'referral' | 'verification' | 'shoot' | 'billing' | 'system';
  read: boolean;
  linkHash?: string;
  createdBy: string;
  createdAt?: unknown;
}

export type HrEmploymentStatus = 'pending_signature' | 'signed' | 'active' | 'inactive';

export interface HrRecord {
  id?: string;
  employeeCode: string;
  fullName: string;
  fatherOrGuardianName: string;
  cnic: string;
  contactWhatsapp: string;
  email: string;
  designation: StaffRoleType;
  joiningDate: string;
  monthlySalaryPkr: number;
  emergencyContact: string;
  dutiesSummary: string;
  termsNotes?: string;
  agreementStatus: HrEmploymentStatus;
  signedAtLabel?: string;
  staffUid?: string;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ProductionLedgerRecord {
  id?: string;
  entityType: 'production_house' | 'coordinator';
  name: string;
  contactPerson: string;
  contactPhone: string;
  contactEmail?: string;
  city: string;
  ownerUid?: string;
  defaultPerHeadCoordPkr: number;
  totalBilledPkr: number;
  totalClearedPkr: number;
  totalCoordExpensePkr: number;
  totalCoordPaidPkr: number;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ProductionBillingRecord {
  id?: string;
  billRef: string;
  ledgerId: string;
  productionHouseName: string;
  coordinatorName?: string;
  projectTitle: string;
  projectId?: string;
  headCount: number;
  perHeadCoordRatePkr: number;
  totalCoordExpensePkr: number;
  totalBillAmountPkr: number;
  clearedAmountPkr: number;
  billPaymentStatus: BillPaymentStatus;
  coordinationPayoutStatus: CoordinationPayoutStatus;
  dueDate: string;
  clearedAtLabel?: string;
  coordPaidAtLabel?: string;
  reminderCount: number;
  lastReminderAtLabel?: string;
  lastReminderChannel?: 'WhatsApp' | 'Email' | 'In-App';
  notes?: string;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type ProductionRegistrationStatus = 'pending_approval' | 'approved' | 'rejected';

export interface ProductionRegistrationRecord {
  id?: string;
  uid: string;
  entityType: 'production_house' | 'coordinator';
  companyName: string;
  contactPerson: string;
  contactPhone: string;
  contactEmail: string;
  city: string;
  ntnOrPortfolio?: string;
  bio?: string;
  status: ProductionRegistrationStatus;
  reviewedBy?: string;
  reviewedAtLabel?: string;
  rejectionReason?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type TalentHireRequestStatus = 'pending_owner_review' | 'approved_lined_up' | 'declined';

export interface TalentHireRequestRecord {
  id?: string;
  requestRef: string;
  productionHouseUid: string;
  productionHouseName: string;
  coordinatorName: string;
  projectTitle: string;
  shootDates: string;
  city: string;
  roleNotes: string;
  offeredBudgetPkr?: number;
  requestedArtistId: string;
  requestedArtistCode: string;
  requestedArtistName: string;
  requestedArtistCity?: string;
  status: TalentHireRequestStatus;
  ownerNotes?: string;
  approvedBy?: string;
  linedUpProjectId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type ShowcaseMediaType =
  | 'Photo'
  | 'Video Reel'
  | 'Drama Clip'
  | 'Commercial'
  | 'Editorial';

export const SHOWCASE_MEDIA_TYPES: ShowcaseMediaType[] = [
  'Photo',
  'Video Reel',
  'Drama Clip',
  'Commercial',
  'Editorial',
];

export interface ShowcaseWorkItem {
  id: string;
  title: string;
  mediaType: ShowcaseMediaType;
  role?: string;
  production?: string;
  year: string;
  imageUrl?: string;
  videoUrl?: string;
  caption?: string;
}

export interface ArtistShowcaseRecord {
  id?: string;
  uid: string;
  artistId: string;
  artistCode: string;
  fullName: string;
  headline: string;
  bio?: string;
  city: string;
  age: number;
  gender: GenderType;
  heightCm?: number;
  heightFeet?: string;
  dialogueType: DialogueType;
  growthTier: GrowthTier;
  categories: string[];
  skills: string[];
  performanceTags?: string[];
  languages: string[];
  rating: number;
  shootsCompleted: number;
  available: boolean;
  coverPhotoUrl?: string;
  showreelUrl?: string;
  socialInstagram?: string;
  socialYoutube?: string;
  socialTiktok?: string;
  items: ShowcaseWorkItem[];
  published: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export function formatPkr(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return `PKR ${safe.toLocaleString('en-PK')}`;
}

export function maskCnic(cnic: string): string {
  const clean = cnic.trim();
  if (clean.length >= 13) {
    const lastChar = clean.slice(-1);
    return `XXXXX-XXXXXXX-${lastChar}`;
  }
  return 'XXXXX-XXXXXXX-X';
}

export function generateArtistCode(): string {
  const year = new Date().getFullYear();
  const num = String(Math.floor(10000 + Math.random() * 89999));
  return `BKTA-${year}-${num}`;
}

export function safeTruncate(value: string, maxLen: number): string {
  return value.trim().slice(0, maxLen);
}

export function computeOverallRubric(rubric: {
  actingSkill: number;
  cameraConfidence: number;
  punctuality: number;
  professionalism: number;
}): number {
  const sum =
    Number(rubric.actingSkill || 0) +
    Number(rubric.cameraConfidence || 0) +
    Number(rubric.punctuality || 0) +
    Number(rubric.professionalism || 0);
  return Math.round((sum / 4) * 10) / 10;
}

export function getMissingProfileFields(
  artist: ArtistProfile,
  pii?: ArtistPIIRecord | null
): string[] {
  const missing: string[] = [];
  if (!artist.photoUrl || artist.photoUrl.trim().length < 20) {
    missing.push('Profile Headshot Photo');
  }
  if (!pii?.dob || pii.dob.trim().length < 4) {
    missing.push('Date of Birth');
  }
  if (
    (!artist.heightCm || artist.heightCm < 40) &&
    !String(artist.heightFeet ?? '').trim()
  ) {
    missing.push('Height (ft)');
  }
  if (!artist.weightKg || artist.weightKg < 5) {
    missing.push('Weight (kg)');
  }
  if (!pii?.residentialAddress || pii.residentialAddress.trim().length < 4) {
    missing.push('Residential Address');
  }
  if (!artist.bio || artist.bio.trim().length < 5) {
    missing.push('Short Bio / Experience Summary');
  }
  if (artist.isMinor) {
    if (!pii?.guardianName || pii.guardianName.trim().length < 2) {
      missing.push('Guardian Full Name');
    }
    if (!pii?.guardianCnic || !VALIDATION_PATTERNS.cnic.test(pii.guardianCnic.trim())) {
      missing.push('Guardian CNIC');
    }
    if (!pii?.guardianConsent) {
      missing.push('Guardian Consent');
    }
  }
  return missing;
}

export function isArtistProfileComplete(
  artist: ArtistProfile,
  pii?: ArtistPIIRecord | null
): boolean {
  return getMissingProfileFields(artist, pii).length === 0;
}

export function formatCnicInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 13);
  if (digits.length <= 5) return digits;
  if (digits.length <= 12) return `${digits.slice(0, 5)}-${digits.slice(5)}`;
  return `${digits.slice(0, 5)}-${digits.slice(5, 12)}-${digits.slice(12, 13)}`;
}

export function normalizePkMobile(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.startsWith('92') && digits.length >= 12) {
    return `0${digits.slice(2, 12)}`;
  }
  if (digits.startsWith('3') && digits.length === 10) {
    return `0${digits}`;
  }
  return digits.slice(0, 11);
}

export interface CompanyBranchInfo {
  id: string;
  city: string;
  label: string;
  address: string;
  phone?: string;
  hours?: string;
}

export function parseCompanyBranches(branchesJson?: string): CompanyBranchInfo[] {
  if (!branchesJson || !branchesJson.trim()) return [];
  try {
    const parsed = JSON.parse(branchesJson) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is CompanyBranchInfo =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as CompanyBranchInfo).city === 'string' &&
        typeof (item as CompanyBranchInfo).address === 'string'
    );
  } catch {
    return [];
  }
}

export interface CompanySettingsPublic {
  agencyName: string;
  shortName: string;
  tagline?: string;
  foundedYear?: number;
  proprietorName: string;
  superAdminName?: string;
  superAdminEmail: string;
  ntn: string;
  sstNumber?: string;
  secpOrRegistrationNo?: string;
  phoneDisplay: string;
  whatsappRaw: string;
  supportEmail?: string;
  castingEmail?: string;
  accountsEmail?: string;
  careersEmail?: string;
  websiteDomain?: string;
  headOfficeAddress: string;
  karachiStudioHours?: string;
  branchesJson?: string;
  socialInstagram?: string;
  socialInstagramEnabled?: boolean;
  socialFacebook?: string;
  socialFacebookEnabled?: boolean;
  socialYoutube?: string;
  socialYoutubeEnabled?: boolean;
  socialTiktok?: string;
  socialTiktokEnabled?: boolean;
  socialLinkedin?: string;
  socialLinkedinEnabled?: boolean;
  footerCopyright: string;
  footerNoticeEn?: string;
  footerNoticeUr?: string;
  refundPolicySummary?: string;
  privacySummary?: string;
  categoriesListJson?: string;
  skillsListJson?: string;
  updatedBy?: string;
  updatedAtLabel?: string;
  updatedAt?: unknown;
}

export function parseCatalogList(
  rawJson: string | undefined,
  fallback: readonly string[]
): string[] {
  if (!rawJson || !rawJson.trim()) return [...fallback];
  try {
    const parsed = JSON.parse(rawJson) as unknown;
    if (!Array.isArray(parsed)) return [...fallback];
    const cleaned = parsed
      .map((item) => (typeof item === 'string' ? item.trim().slice(0, 60) : ''))
      .filter((item) => item.length >= 2);
    if (cleaned.length === 0) return [...fallback];
    return Array.from(new Set(cleaned));
  } catch {
    return [...fallback];
  }
}

export function getActiveCategories(settings?: CompanySettingsPublic | null): string[] {
  return parseCatalogList(settings?.categoriesListJson, ARTIST_CATEGORIES);
}

export function getActiveSkills(settings?: CompanySettingsPublic | null): string[] {
  return parseCatalogList(settings?.skillsListJson, COMMON_SKILLS);
}

export async function hashCnicSha256(rawCnic: string): Promise<string> {
  const digits = rawCnic.replace(/\D/g, '').slice(0, 13);
  const encoded = new TextEncoder().encode(`bkta-cnic-v1:${digits}`);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export const DEFAULT_COMPANY_SETTINGS_PUBLIC: CompanySettingsPublic = {
  agencyName: 'Bushra Khan Talent Agency (BKTA)',
  shortName: 'BKTA',
  tagline: 'Verified Talent Discovery, Studio Screenings & Casting Operations',
  foundedYear: 2022,
  proprietorName: 'Bushra Khan',
  superAdminName: 'Bushra Khan',
  superAdminEmail: 'bushrakhantalentagency@gmail.com',
  ntn: 'K642021-6',
  sstNumber: '',
  secpOrRegistrationNo: '',
  phoneDisplay: '+92-311-2937869',
  whatsappRaw: '923112937869',
  supportEmail: 'bushrakhantalentagency@gmail.com',
  castingEmail: 'bushrakhantalentagency@gmail.com',
  accountsEmail: 'bushrakhantalentagency@gmail.com',
  careersEmail: 'bushrakhantalentagency@gmail.com',
  websiteDomain: 'www.bktalentagency.com',
  headOfficeAddress: 'SI-07, 6th Floor, Mateen Shopping Galaxy, Block 10-A, Gulshan-e-Iqbal, Karachi',
  karachiStudioHours: 'Mon–Sat · 10:00 AM – 7:00 PM PKT',
  branchesJson: '[]',
  socialInstagram: '',
  socialInstagramEnabled: false,
  socialFacebook: '',
  socialFacebookEnabled: false,
  socialYoutube: '',
  socialYoutubeEnabled: false,
  socialTiktok: '',
  socialTiktokEnabled: false,
  socialLinkedin: '',
  socialLinkedinEnabled: false,
  footerCopyright: '© Bushra Khan Talent Agency (BKTA), Karachi. Rights Reserved 2026-27',
  footerNoticeEn:
    'Official Notice: Registration and Experience certificate fees strictly cover digital database listing, studio screening and administrative verification at Bushra Khan Talent Agency (BKTA). Payment does not guarantee casting, selection or paid roles. BKTA never charges artists for role selection.',
  footerNoticeUr:
    'اہم اعلان: رجسٹریشن اور سرٹیفکیٹ فیس بشریٰ خان ٹیلنٹ ایجنسی (BKTA) کے ڈیجیٹل ڈیٹا بیس اندراج، اسٹوڈیو اسکریننگ اور دفتری تصدیق کے لیے ہے۔ یہ فیس کسی ڈرامے، فلم یا اشتہار میں کام یا سلیکشن کی ضمانت نہیں دیتی۔ BKTA کسی بھی کردار کے بدلے فنکاروں سے کوئی رقم طلب نہیں کرتا۔',
  refundPolicySummary:
    'Registration and certificate fees are strictly non-refundable once processed, except duplicate technical charges verified within 7 days.',
  privacySummary:
    'CNIC, mobile and residential records are stored privately and never exposed on public QR verification pages or external corporate profiles.',
  categoriesListJson: JSON.stringify(ARTIST_CATEGORIES),
  skillsListJson: JSON.stringify(COMMON_SKILLS),
  updatedAtLabel: 'Default Canonical Record',
};

export interface CompanySettingsPrivate {
  bankName?: string;
  bankAccountTitle?: string;
  bankAccountNumber?: string;
  bankIban?: string;
  jazzcashAccountName?: string;
  jazzcashNumber?: string;
  jazzcashMerchantNote?: string;
  easypaisaAccountName?: string;
  easypaisaNumber?: string;
  easypaisaMerchantNote?: string;
  internalComplianceNotes?: string;
  updatedBy?: string;
  updatedAtLabel?: string;
  updatedAt?: unknown;
}

export const DEFAULT_COMPANY_SETTINGS_PRIVATE: CompanySettingsPrivate = {
  bankName: 'Meezan Bank',
  bankAccountTitle: 'Bushra Khan Talent Agency',
  bankAccountNumber: '',
  bankIban: '',
  jazzcashAccountName: 'Bushra Khan Talent Agency',
  jazzcashNumber: '+92-311-2937869',
  jazzcashMerchantNote: 'Accounts Desk verifies every JazzCash TID prior to ledger clearance.',
  easypaisaAccountName: 'Bushra Khan Talent Agency',
  easypaisaNumber: '+92-311-2937869',
  easypaisaMerchantNote: 'Accounts Desk verifies every Easypaisa TID prior to ledger clearance.',
  internalComplianceNotes: 'Restricted finance configuration accessible only to Super Admin, Owner & Accounts roles.',
};

export type CompanyDocumentCategory =
  | 'ntn'
  | 'sst'
  | 'registration'
  | 'bank'
  | 'agreement'
  | 'letterhead'
  | 'other';

export interface CompanyDocumentRecord {
  id?: string;
  title: string;
  category: CompanyDocumentCategory;
  fileName: string;
  mimeType?: string;
  fileUrlOrData: string;
  notes?: string;
  isPublicSafe?: boolean;
  uploadedBy: string;
  uploadedByEmail?: string;
  uploadedAtLabel?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CompanyAuditRecord {
  id?: string;
  category: string;
  summary: string;
  changedByUid: string;
  changedByEmail?: string;
  changedAtLabel: string;
  previousJson?: string;
  nextJson?: string;
  createdAt?: unknown;
}

export interface CorporateProfileVersionRecord {
  id?: string;
  versionLabel: string;
  format: 'pdf' | 'docx';
  agencyName?: string;
  generatedByUid: string;
  generatedByEmail?: string;
  generatedAtLabel: string;
  settingsUpdatedAtLabel?: string;
  metricsSnapshotJson?: string;
  createdAt?: unknown;
}

export type VideoTestimonialStatus = 'pending' | 'approved' | 'rejected';

export interface VideoTestimonialRecord {
  id?: string;
  artistId: string;
  artistUid: string;
  artistCode: string;
  artistName: string;
  city?: string;
  roleTitle?: string;
  quote: string;
  videoUrl: string;
  thumbnailUrl?: string;
  status: VideoTestimonialStatus;
  reviewedBy?: string;
  reviewedAtLabel?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AppRatingRecord {
  id?: string;
  uid: string;
  artistId?: string;
  artistCode?: string;
  reviewerName: string;
  stars: number;
  feedback?: string;
  pointsAwarded: number;
  platform: 'web' | 'pwa';
  createdAt?: unknown;
  updatedAt?: unknown;
}

// --- Growth Intelligence & Social Media Center Types ---

export type SocialPlatform = 'instagram' | 'facebook' | 'tiktok';
export type SocialAccountStatus =
  | 'connected'
  | 'pending_oauth'
  | 'token_expired'
  | 'disconnected';
export type GrowthLeadStatus =
  | 'New'
  | 'Contacted'
  | 'Interested'
  | 'Follow-up'
  | 'Registered'
  | 'Not Interested';
export type TrafficEventType =
  | 'page_view'
  | 'registration_started'
  | 'registration_completed'
  | 'whatsapp_click'
  | 'paid_registration';

export interface SiteTrafficEventRecord {
  id?: string;
  sessionId: string;
  eventType: TrafficEventType;
  pageHash?: string;
  source: string;
  campaign?: string;
  city?: string;
  area?: string;
  dateKey: string;
  createdAt?: unknown;
}

export interface SocialLeadRecord {
  id?: string;
  fullName: string;
  phone: string;
  whatsappOptIn: boolean;
  platform: string;
  utmSource?: string;
  utmCampaign?: string;
  city: string;
  area?: string;
  category?: string;
  status: GrowthLeadStatus;
  assignedStaffUid?: string;
  assignedStaffName?: string;
  followUpDate?: string;
  notes?: string;
  linkedArtistUid?: string;
  linkedArtistCode?: string;
  paymentStatus?: string;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SocialCampaignRecord {
  id?: string;
  name: string;
  platform: 'Instagram' | 'Facebook' | 'TikTok' | 'Google' | 'WhatsApp' | 'Offline';
  utmSource: string;
  utmCampaign: string;
  targetZone?: string;
  budgetPkr: number;
  spentPkr: number;
  startDate: string;
  endDate?: string;
  status: 'draft' | 'active' | 'paused' | 'completed';
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MarketingExpenseRecord {
  id?: string;
  title: string;
  category: 'paid_ads' | 'content_boost' | 'software' | 'staff_salary' | 'gateway_fee' | 'other';
  platform?: string;
  campaignId?: string;
  area?: string;
  amountPkr: number;
  expenseDate: string;
  notes?: string;
  recordedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SocialAccountRecord {
  id?: string;
  platform: SocialPlatform;
  handle: string;
  displayName: string;
  accountUrl?: string;
  connectionStatus: SocialAccountStatus;
  permissionsScope?: string;
  tokenExpiresAtLabel?: string;
  followersCount?: number;
  lastSyncedAtLabel?: string;
  connectedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SocialDailyInsightRecord {
  id?: string;
  platform: SocialPlatform;
  dateKey: string;
  followers?: number;
  views?: number;
  reach?: number;
  impressions?: number;
  engagements?: number;
  profileVisits?: number;
  linkClicks?: number;
  organicSharePct?: number;
  paidSharePct?: number;
  topContentTitle?: string;
  sourceMode: 'api_sync' | 'manual_verified';
  recordedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SocialContentRecord {
  id?: string;
  title: string;
  platform: SocialPlatform | 'multi';
  format: 'Reel' | 'Video' | 'Carousel' | 'Story' | 'Post';
  caption?: string;
  hashtags?: string;
  scheduledFor?: string;
  status: 'draft' | 'scheduled' | 'published' | 'manual_publish' | 'failed';
  mediaNote?: string;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SocialMessageRecord {
  id?: string;
  platform: SocialPlatform;
  messageType: 'DM' | 'Comment' | 'Enquiry';
  senderHandle: string;
  senderPhone?: string;
  area?: string;
  body: string;
  replyStatus: 'open' | 'replied' | 'converted_lead' | 'archived';
  assignedToName?: string;
  convertedLeadId?: string;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SocialSyncLogRecord {
  id?: string;
  platform: SocialPlatform | 'all';
  status: 'success' | 'pending_oauth' | 'error';
  message: string;
  triggeredBy: string;
  triggeredAtLabel: string;
  createdAt?: unknown;
}

export interface AiRecommendationRecord {
  id?: string;
  horizon: 'daily' | 'weekly' | 'monthly';
  title: string;
  summary: string;
  evidenceMetrics?: string;
  dateRange?: string;
  confidence: 'high' | 'medium' | 'low';
  expectedOutcome?: string;
  status: 'pending_review' | 'approved' | 'dismissed' | 'implemented';
  reviewedBy?: string;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CompetitorWatchRecord {
  id?: string;
  competitorName: string;
  primaryChannel: string;
  estimatedFollowers?: string;
  positioningNote?: string;
  lastReviewedDate?: string;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}



