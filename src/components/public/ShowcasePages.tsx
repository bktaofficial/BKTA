import { useEffect, useState, type FormEvent } from 'react';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import {
  ArrowRight,
  BarChart3,
  Calendar,
  CheckCircle2,
  ChevronDown,
  Clapperboard,
  Download,
  HelpCircle,
  MapPin,
  MessageCircle,
  Phone,
  ShieldCheck,
  Smartphone,
  Sparkles,
  TrendingUp,
  Video,
  X,
} from 'lucide-react';
import { auth, db, handleFirestoreError, OperationType, signInWithGoogle } from '../../firebase';
import { BILINGUAL_COPY, type AppLang } from '../../data/bilingualCopy';
import { useCompanySettings } from '../../context/CompanySettingsContext';
import {
  BKTA_AGENCY_INFO,
  MAX_LENGTHS,
  PAKISTAN_CITIES,
  formatPkr,
  getActiveRegistrationPricing,
  parseCompanyBranches,
  safeTruncate,
  type CastingCallRecord,
  type PublicCastingStatsRecord,
  type SiteUpdateRecord,
  type VideoTestimonialRecord,
} from '../../types/bkta';
import { BktaIdCard } from '../common/BktaIdCard';
import { BktaLocationMap } from '../common/BktaLocationMap';
import heroActressImg from '../../assets/images/hero_actress_portrait_1796720472568.jpg';

export type PublicRoute =
  | 'home'
  | 'about'
  | 'services'
  | 'casting'
  | 'production'
  | 'updates'
  | 'faq'
  | 'contact'
  | 'refund'
  | 'terms'
  | 'privacy';

interface ShowcasePagesProps {
  route: PublicRoute;
  lang: AppLang;
  onNavigate: (hash: string) => void;
  onOpenMobileApp?: () => void;
  prefillRoleSummary?: string;
}

const DEFAULT_UPDATES: Omit<SiteUpdateRecord, 'authorUid'>[] = [
  {
    title: 'Auditions: January 15 to January 31, 2027',
    category: 'Audition',
    summary:
      'Registered artists will be informed of their office audition slot, Karachi by phone or WhatsApp.',
    dateLabel: 'Jan 15 – Jan 31, 2027',
    published: true,
  },
  {
    title: 'New Year Registration Offer — 50% Off (PKR 1,250)',
    category: 'News',
    summary:
      'Standard artist registration charges are PKR 2,500 per head, discounted under the New Year Offer to PKR 1,250 through January 15, 2027 (automatically switching back to PKR 2,500 on January 16, 2027).',
    dateLabel: 'Through Jan 15, 2027',
    published: true,
  },
  {
    title: 'Record 596 Placements Across 97 Call-Sheets',
    category: 'Past Work',
    summary:
      'Between August and September 2026, BKTA mobilized 596 verified artist placements across 97 drama, commercial and digital call-sheets, peaking at 33 artists on a single set.',
    dateLabel: 'Aug – Sep 2026',
    published: true,
  },
];

function isDirectVideoMediaUrl(url: string): boolean {
  const clean = url.trim().toLowerCase();
  return clean.startsWith('data:video/') || /\.(mp4|webm|ogg|mov)(\?|$)/i.test(clean);
}

export function ShowcasePages({
  route,
  lang,
  onNavigate,
  onOpenMobileApp,
  prefillRoleSummary = '',
}: ShowcasePagesProps) {
  const t = BILINGUAL_COPY[lang];
  const { settings, buildWhatsAppUrl, buildTelUrl } = useCompanySettings();
  const pricing = getActiveRegistrationPricing();
  const [publicCalls, setPublicCalls] = useState<CastingCallRecord[]>([]);
  const [siteUpdates, setSiteUpdates] = useState<SiteUpdateRecord[]>([]);
  const [approvedTestimonials, setApprovedTestimonials] = useState<VideoTestimonialRecord[]>([]);
  const [castingProgress, setCastingProgress] = useState<PublicCastingStatsRecord>({
    total2027Plus: 0,
    monthlyCountsJson: '{}',
  });
  const [progressTab, setProgressTab] = useState<'2026' | '2027+'>('2026');
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);
  const [loadingPublic, setLoadingPublic] = useState(false);
  const [showOfferPopup, setShowOfferPopup] = useState(false);

  const [prodHouse, setProdHouse] = useState('');
  const [contactName, setContactName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [projectTitle, setProjectTitle] = useState('');
  const [city, setCity] = useState('Karachi');
  const [requiredCount, setRequiredCount] = useState(20);
  const [shootDates, setShootDates] = useState('');
  const [roleSummary, setRoleSummary] = useState(prefillRoleSummary);
  const [leadBusy, setLeadBusy] = useState(false);
  const [leadSubmittedId, setLeadSubmittedId] = useState<string | null>(null);
  const [leadError, setLeadError] = useState<string | null>(null);

  useEffect(() => {
    if (route !== 'home') return;
    try {
      const seen = sessionStorage.getItem('bkta_offer_popup_seen');
      if (seen) return;
      const timer = window.setTimeout(() => {
        setShowOfferPopup(true);
        sessionStorage.setItem('bkta_offer_popup_seen', '1');
      }, 650);
      return () => window.clearTimeout(timer);
    } catch {
      return undefined;
    }
  }, [route]);

  useEffect(() => {
    if (prefillRoleSummary) {
      setRoleSummary(prefillRoleSummary);
    }
  }, [prefillRoleSummary]);

  const faqItems: { q: string; a: string }[] = [
    {
      q: 'How much is the BKTA Artist Registration fee and how long is the PKR 1,250 offer valid?',
      a: 'The standard BKTA registration fee is PKR 2,500 per artist. Under our New Year Special Offer through January 15, 2027, the discounted fee is PKR 1,250 via Easypaisa, JazzCash TID or Karachi office cash slip. From January 16, 2027, the registration fee automatically switches back to PKR 2,500.',
    },
    {
      q: 'Why does the signup form ask for basic identity details first? How do I finish my profile?',
      a: 'Registration stays quick with just your Name, Father/Husband Name, Gender, CNIC No., Category, City and Mobile No. Right after payment and signing into your BKTA Artist Portal / Android App, you fill in your Headshot Photo, DOB, Height, Weight, Bio, Dialogue Preference and Skills to unlock casting offers, your downloadable official ID card and portfolio publishing.',
    },
    {
      q: 'How do Easypaisa, JazzCash TID and Karachi office cash payments get verified?',
      a: `All fee submissions—whether wallet TID receipts to ${settings.phoneDisplay} or Karachi office cash slips—enter the BKTA Accounts Desk queue for official verification, ensuring 100% transparent ledger tracking.`,
    },
    {
      q: 'How do I earn PKR 100 from the Artist Referral Program?',
      a: 'Every registered artist receives a unique BKTA Artist ID (e.g. BKTA-2026-XXXXX) that acts as a Referral Code. When another artist registers using your code and Accounts Desk confirms their fee, PKR 100 is approved directly into your live Artist Ledger.',
    },
    {
      q: 'Can I download my official BKTA Artist ID Card?',
      a: 'Yes! Once your profile is completed, payment confirmed and physical CNIC/audition verified at our Karachi office, your barcode-free QR Artist ID Card can be downloaded as a high-resolution card or printed cleanly.',
    },
    {
      q: 'Are in-house Karachi studio auditions and video clips extra paid?',
      a: `No. Registered BKTA artists receive free in-house studio auditions at our office (${settings.headOfficeAddress}) with lighting, camera, sound and edited audition clip delivery at zero extra charge.`,
    },
  ];

  useEffect(() => {
    let active = true;
    async function loadPublicFeeds() {
      if (route !== 'casting' && route !== 'updates' && route !== 'home') return;
      setLoadingPublic(true);
      try {
        if (route === 'casting' || route === 'home') {
          const callsSnap = await getDocs(
            query(
              collection(db, 'casting_calls'),
              where('visibility', '==', 'public'),
              limit(20)
            )
          );
          if (active) {
            const rows = callsSnap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as CastingCallRecord),
            }));
            setPublicCalls(rows.filter((c) => c.status === 'open'));
          }
        }
        if (route === 'updates' || route === 'home') {
          const updatesSnap = await getDocs(
            query(collection(db, 'updates'), where('published', '==', true), limit(20))
          );
          if (active) {
            const rows = updatesSnap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as SiteUpdateRecord),
            }));
            setSiteUpdates(rows);
          }
        }
        if (route === 'home') {
          const [statsSnap, testSnap] = await Promise.all([
            getDoc(doc(db, 'public_stats', 'casting_progress')).catch(() => null),
            getDocs(
              query(
                collection(db, 'video_testimonials'),
                where('status', '==', 'approved'),
                limit(12)
              )
            ).catch(() => null),
          ]);
          if (active && statsSnap?.exists()) {
            const raw = statsSnap.data() as Partial<PublicCastingStatsRecord>;
            setCastingProgress({
              total2027Plus: Number(raw.total2027Plus) || 0,
              monthlyCountsJson:
                typeof raw.monthlyCountsJson === 'string' ? raw.monthlyCountsJson : '{}',
              lastUpdatedDate: raw.lastUpdatedDate,
            });
          }
          if (active && testSnap) {
            setApprovedTestimonials(
              testSnap.docs.map((d) => ({
                id: d.id,
                ...(d.data() as VideoTestimonialRecord),
              }))
            );
          }
        }
      } catch {
        // Fallback cleanly to built-in editorial updates if offline
      } finally {
        if (active) setLoadingPublic(false);
      }
    }
    void loadPublicFeeds();
    return () => {
      active = false;
    };
  }, [route]);

  async function handleSubmitBrief(e: FormEvent) {
    e.preventDefault();
    setLeadError(null);
    if (!prodHouse.trim() || !contactName.trim() || !contactPhone.trim() || !projectTitle.trim()) {
      setLeadError('Please complete production house name, contact person, phone and project title.');
      return;
    }

    setLeadBusy(true);
    try {
      let currentUser = auth.currentUser;
      if (!currentUser) {
        currentUser = await signInWithGoogle();
      }
      const ref = await addDoc(collection(db, 'production_leads'), {
        productionHouse: safeTruncate(prodHouse, 140),
        contactName: safeTruncate(contactName, 120),
        contactPhone: safeTruncate(contactPhone, 30),
        projectTitle: safeTruncate(projectTitle, 160),
        city: safeTruncate(city, 80),
        roleSummary: safeTruncate(roleSummary || 'Casting requirement submitted via website.', 1500),
        requiredCount: Math.min(2000, Math.max(1, Number(requiredCount) || 1)),
        shootDates: safeTruncate(shootDates, 80),
        status: 'new',
        submittedBy: currentUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setLeadSubmittedId(ref.id);
      setProdHouse('');
      setContactName('');
      setContactPhone('');
      setProjectTitle('');
      setShootDates('');
      setRoleSummary('');
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'production_leads');
    } finally {
      setLeadBusy(false);
    }
  }

  if (route === 'home') {
    const updatesToShow = siteUpdates.length > 0 ? siteUpdates.slice(0, 3) : DEFAULT_UPDATES;
    return (
      <div dir={t.dir}>
        {/* Cinema Obsidian Hero Section */}
        <section className="max-w-6xl mx-auto px-4 sm:px-5 pt-6 sm:pt-10 pb-8 sm:pb-12">
          <div className="relative overflow-hidden bkta-glass border-t-2 border-t-[#D4AF37] px-4 sm:px-10 py-8 sm:py-14">
            <svg
              className="absolute inset-0 w-full h-full pointer-events-none opacity-25 sm:opacity-80"
              viewBox="0 0 800 520"
              aria-hidden="true"
              preserveAspectRatio="xMaxYMid slice"
            >
              <defs>
                <linearGradient id="bkta-sp" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor="#F3E5AB" stopOpacity="0.28" />
                  <stop offset="1" stopColor="#D4AF37" stopOpacity="0" />
                </linearGradient>
              </defs>
              <polygon points="560,0 640,0 760,520 420,520" fill="url(#bkta-sp)" />
              <polygon points="700,0 760,0 800,420 610,420" fill="url(#bkta-sp)" opacity="0.55" />
              <g fill="none" stroke="#D4AF37" strokeWidth="2.5" opacity="0.45">
                <g transform="translate(440 250)">
                  <rect x="0" y="20" width="150" height="100" rx="10" />
                  <circle cx="75" cy="70" r="30" />
                  <circle cx="75" cy="70" r="14" />
                  <rect x="100" y="4" width="36" height="16" rx="3" />
                </g>
                <g transform="translate(620 118) rotate(-8)">
                  <rect x="0" y="26" width="130" height="90" rx="4" />
                  <path d="M0 26 L130 26 L130 4 L0 4 Z" />
                  <path d="M22 4 L36 26 M54 4 L68 26 M86 4 L100 26 M118 4 L130 20" />
                </g>
                <g transform="translate(520 405)">
                  <circle cx="28" cy="28" r="28" />
                  <circle cx="28" cy="28" r="8" />
                  <circle cx="92" cy="28" r="28" />
                  <circle cx="92" cy="28" r="8" />
                  <path d="M28 0 L92 0 M28 56 L92 56" />
                </g>
                <path d="M0 500 H800" strokeDasharray="18 12" strokeWidth="14" opacity="0.3" />
              </g>
              <g fill="#D4AF37" opacity="0.72">
                <path d="M405 68 l9 22 24 2 -18 16 6 24 -21 -13 -21 13 6 -24 -18 -16 24 -2z" />
              </g>
            </svg>

            <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-6 items-center">
              <div className="lg:col-span-7">
                <img
                  src="/bkta-logo.png"
                  alt="Bushra Khan Talent Agency"
                  className="w-40 sm:w-64 h-auto mb-4 sm:mb-5"
                />
                <h1 className="font-display text-2xl sm:text-3xl lg:text-[2.35rem] font-bold text-[#F7F3E8] leading-[1.18] mb-3">
                  {t.hero.title}
                </h1>
                <p className="text-[#A8A6B3] text-sm sm:text-base leading-relaxed mb-6 max-w-xl">
                  {t.hero.subtitle}
                </p>

                <div className="flex flex-col sm:flex-row sm:flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={() => onNavigate('#register')}
                    className="w-full sm:w-auto min-h-[46px] bkta-gold-gradient font-bold px-5 py-3 text-sm cursor-pointer hover:brightness-110 transition-all inline-flex items-center justify-center gap-2"
                  >
                    {t.hero.ctaPrimary}
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('#casting')}
                    className="w-full sm:w-auto min-h-[46px] border border-[#D4AF37]/60 text-[#F3E5AB] font-semibold px-5 py-3 text-sm cursor-pointer hover:bg-[#D4AF37]/10 transition-colors inline-flex items-center justify-center"
                  >
                    {t.hero.ctaSecondary}
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('#production')}
                    className="w-full sm:w-auto min-h-[46px] border border-[#D4AF37]/25 bg-[#0B0B0F]/75 text-[#F7F3E8] font-medium px-4 py-3 text-sm cursor-pointer hover:border-[#D4AF37] transition-colors inline-flex items-center justify-center"
                  >
                    {t.hero.ctaHire}
                  </button>
                  {onOpenMobileApp && (
                    <button
                      type="button"
                      onClick={onOpenMobileApp}
                      className="w-full sm:w-auto min-h-[46px] border border-[#D4AF37]/50 bg-[#14141c]/90 text-[#F3E5AB] font-semibold px-4 py-3 text-sm cursor-pointer hover:border-[#D4AF37] hover:bg-[#D4AF37]/10 transition-colors inline-flex items-center justify-center gap-2"
                    >
                      <Smartphone className="w-4 h-4 text-[#D4AF37]" />
                      Download Mobile App
                    </button>
                  )}
                </div>
              </div>

              {/* Official Verified BKTA Digital ID Card Showcase */}
              <div className="lg:col-span-5 flex justify-center lg:justify-end">
                <BktaIdCard
                  artistCode="BKTA-2026-10842"
                  fullName="Mehwish Tariq"
                  categories={['Actress']}
                  city="Karachi"
                  age={24}
                  gender="Female"
                  maskedCnic="42101-XXXXXXX-2"
                  dialogueType="Both"
                  experienceTier="Senior"
                  growthTier="Featured"
                  rating={4.9}
                  shootsCompleted={24}
                  verificationStatus="verified"
                  photoUrl={heroActressImg}
                  finish="noir"
                  isSample={true}
                  showDownloadButton={true}
                />
              </div>
            </div>
          </div>
        </section>

        {/* Graphical Overall Talent Casting & Auto-Updating 2027+ Track Record */}
        {(() => {
          const progressCfg = BKTA_AGENCY_INFO.overallCastingProgress;
          const totalToDate = progressCfg.base2022To2026Total + (castingProgress.total2027Plus || 0);
          let parsed2027Map: Record<string, number> = {};
          try {
            const rawParsed = JSON.parse(castingProgress.monthlyCountsJson || '{}');
            if (rawParsed && typeof rawParsed === 'object') {
              parsed2027Map = rawParsed as Record<string, number>;
            }
          } catch {
            parsed2027Map = {};
          }
          const monthLabels2027 = [
            'Jan',
            'Feb',
            'Mar',
            'Apr',
            'May',
            'Jun',
            'Jul',
            'Aug',
            'Sep',
            'Oct',
            'Nov',
            'Dec',
          ].map((m, idx) => {
            const key = `2027-${String(idx + 1).padStart(2, '0')}`;
            return { month: m, count: Number(parsed2027Map[key] || 0) };
          });
          const extraYearEntries = Object.entries(parsed2027Map)
            .filter(([k]) => !k.startsWith('2027-'))
            .sort(([a], [b]) => a.localeCompare(b));

          const activeBars =
            progressTab === '2026'
              ? progressCfg.monthly2026
              : [
                  ...monthLabels2027,
                  ...extraYearEntries.map(([k, v]) => ({ month: k, count: Number(v || 0) })),
                ];
          const maxBarVal = Math.max(10, ...activeBars.map((b) => b.count));

          return (
            <section className="max-w-6xl mx-auto px-4 sm:px-5 pb-8 sm:pb-10">
              <div className="bkta-glass border border-[#D4AF37]/35 border-t-2 border-t-[#D4AF37] p-5 sm:p-8 space-y-6">
                <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
                  <div>
                    <div className="text-[11px] uppercase tracking-[0.2em] text-[#D4AF37] font-semibold inline-flex items-center gap-1.5 mb-1">
                      <BarChart3 className="w-4 h-4" /> Agency Growth &amp; Placement Record
                    </div>
                    <h2 className="font-display text-3xl sm:text-4xl font-bold text-[#F3E5AB]">
                      Overall Talent Casting
                    </h2>
                    <p className="text-xs sm:text-sm text-[#A8A6B3] mt-1">
                      Verified on-set talent placements since 2022 to date.
                    </p>
                  </div>
                  <div className="inline-flex border border-[#D4AF37]/30 bg-[#070709] p-1 gap-1 shrink-0 self-start md:self-auto">
                    <button
                      type="button"
                      onClick={() => setProgressTab('2026')}
                      className={`px-3 py-1.5 text-xs font-semibold cursor-pointer transition-colors ${
                        progressTab === '2026'
                          ? 'bkta-gold-gradient font-bold'
                          : 'text-[#A8A6B3] hover:text-[#F7F3E8]'
                      }`}
                    >
                      Current Year (3,710)
                    </button>
                    <button
                      type="button"
                      onClick={() => setProgressTab('2027+')}
                      className={`px-3 py-1.5 text-xs font-semibold cursor-pointer transition-colors ${
                        progressTab === '2027+'
                          ? 'bkta-gold-gradient font-bold'
                          : 'text-[#A8A6B3] hover:text-[#F7F3E8]'
                      }`}
                    >
                      Live Tracker ({castingProgress.total2027Plus})
                    </button>
                  </div>
                </div>

                {/* Summary KPI Cards */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="bg-[#070709] border border-[#D4AF37]/40 p-5 space-y-1.5">
                    <div className="text-xs uppercase tracking-wider text-[#A8A6B3]">
                      Progress from 2022 to date
                    </div>
                    <div className="font-mono text-3xl sm:text-4xl font-bold text-[#F3E5AB] tabular-nums">
                      {totalToDate.toLocaleString('en-PK')}
                    </div>
                    <div className="text-[11px] text-emerald-400 inline-flex items-center gap-1">
                      <TrendingUp className="w-3.5 h-3.5" />
                      {castingProgress.total2027Plus > 0
                        ? `Includes +${castingProgress.total2027Plus.toLocaleString('en-PK')} new verified placements`
                        : 'Cumulative verified placements updated live'}
                    </div>
                  </div>
                  <div className="bg-[#070709] border border-[#D4AF37]/25 p-5 space-y-1.5">
                    <div className="text-xs uppercase tracking-wider text-[#A8A6B3]">
                      Last Year Progress
                    </div>
                    <div className="font-mono text-3xl sm:text-4xl font-bold text-[#F7F3E8] tabular-nums">
                      {progressCfg.year2025Total.toLocaleString('en-PK')}
                    </div>
                    <div className="text-[11px] text-[#A8A6B3]">
                      Dramas, films, commercials &amp; digital sets
                    </div>
                  </div>
                  <div className="bg-[#070709] border border-[#D4AF37]/25 p-5 space-y-1.5">
                    <div className="text-xs uppercase tracking-wider text-[#A8A6B3]">
                      Current Year Progress
                    </div>
                    <div className="font-mono text-3xl sm:text-4xl font-bold text-emerald-400 tabular-nums">
                      {progressCfg.year2026Total.toLocaleString('en-PK')}
                    </div>
                    <div className="text-[11px] text-[#A8A6B3]">
                      Current year total talent cast (+37.4% YoY)
                    </div>
                  </div>
                </div>

                {/* Graphical Monthly Chart */}
                <div className="bg-[#070709] border border-[#D4AF37]/25 p-4 sm:p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[#F7F3E8]">
                      {progressTab === '2026'
                        ? 'Current Year Progress — Monthly Talent Dispatched (Total: 3,710)'
                        : 'Live Auto-Updating Placement Tracker'}
                    </span>
                    <span className="font-mono text-[11px] text-[#D4AF37]">
                      {progressTab === '2026'
                        ? 'Peak Month: Sep (491 Artists)'
                        : castingProgress.lastUpdatedDate
                          ? `Last Live Sync: ${castingProgress.lastUpdatedDate}`
                          : 'Auto-updates live as BKTA projects close'}
                    </span>
                  </div>

                  <div className="overflow-x-auto pb-1">
                    <div className="min-w-[620px] grid grid-cols-12 gap-2 sm:gap-3 items-end h-52 pt-6 border-b border-[#D4AF37]/25 px-1">
                      {activeBars.slice(0, 12).map((bar) => {
                        const heightPct =
                          bar.count > 0 ? Math.max(8, Math.round((bar.count / maxBarVal) * 100)) : 2;
                        const isPeak = progressTab === '2026' && bar.count >= 400;
                        return (
                          <div
                            key={bar.month}
                            className="h-full flex flex-col items-center justify-end gap-1.5 group"
                          >
                            <span className="font-mono text-[10px] sm:text-[11px] font-bold text-[#F3E5AB] tabular-nums">
                              {bar.count}
                            </span>
                            <div
                              className={`w-full transition-all duration-300 ${
                                bar.count === 0
                                  ? 'bg-[#D4AF37]/15'
                                  : isPeak
                                    ? 'bg-gradient-to-t from-[#D4AF37] to-emerald-400 shadow-[0_0_16px_rgba(212,175,55,0.28)]'
                                    : 'bkta-gold-gradient opacity-90 group-hover:opacity-100'
                              }`}
                              style={{ height: `${heightPct}%` }}
                              title={`${bar.month}: ${bar.count} talent placements`}
                            />
                            <span className="font-mono text-[10px] text-[#A8A6B3] pb-1">
                              {bar.month}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            </section>
          );
        })()}

        {/* What We Do */}
        <section className="max-w-6xl mx-auto px-5 py-8">
          <h2 className="font-display text-3xl sm:text-4xl font-bold text-[#F3E5AB] mb-6">
            {lang === 'en' ? 'What we do' : 'ہماری خدمات'}
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <div className="bkta-glass border-t-2 border-t-[#D4AF37] p-6">
              <h3 className="font-display text-xl sm:text-2xl font-bold text-[#F7F3E8] mb-2">
                {lang === 'en'
                  ? '🎬 Step 1: Register & Get Your BKTA Artist ID'
                  : '🎬 مرحلہ 1: رجسٹریشن اور BKTA آرٹسٹ آئی ڈی'}
              </h3>
              <p className="text-sm text-[#A8A6B3] leading-relaxed">
                {lang === 'en'
                  ? `Set up your profile with your headshot, skills and CNIC (verified at our Karachi office). Complete your ${formatPkr(pricing.activeFeePkr)} payment via Easypaisa, JazzCash TID or cash slip to get your official QR-verified Artist ID.`
                  : `اپنی تصویر، مہارتوں اور شناختی کارڈ (کراچی آفس میں تصدیق) کے ساتھ پروفائل بنائیں۔ ایزی پیسہ، جیز کیش TID یا کیش سلپ کے ذریعے ${formatPkr(pricing.activeFeePkr)} ادا کر کے اپنی QR تصدیق شدہ آرٹسٹ آئی ڈی حاصل کریں۔`}
              </p>
            </div>
            <div className="bkta-glass border-t-2 border-t-[#D4AF37] p-6">
              <h3 className="font-display text-xl sm:text-2xl font-bold text-[#F7F3E8] mb-2">
                {lang === 'en'
                  ? '🎥 Step 2: Direct On-Set Casting & Work'
                  : '🎥 مرحلہ 2: براہ راست کاسٹنگ اور سیٹ پر کام'}
              </h3>
              <p className="text-sm text-[#A8A6B3] leading-relaxed">
                {lang === 'en'
                  ? 'As new casting offers arrive, we match our registered talent by city, Talky/Mute skills and performance tags—connecting you directly with production houses and getting you on set to perform.'
                  : 'نئی کاسٹنگ کالز موصول ہونے پر ہم شہر، ٹاکی/میوٹ مہارتوں اور پرفارمنس ٹیگز کے مطابق رجسٹرڈ ٹیلنٹ کو پروڈکشن ہاؤسز سے جوڑ کر سیٹ پر بھیجتے ہیں۔'}
              </p>
            </div>
            <div className="bkta-glass border-t-2 border-t-[#D4AF37] p-6">
              <h3 className="font-display text-xl sm:text-2xl font-bold text-[#F7F3E8] mb-2">
                {lang === 'en'
                  ? '💸 Step 3: Work on Set & Track Every Rupee'
                  : '💸 مرحلہ 3: سیٹ پر کام اور ہر روپے کا حساب'}
              </h3>
              <p className="text-sm text-[#A8A6B3] leading-relaxed">
                {lang === 'en'
                  ? 'Accept casting offers, check in on set with Talent Managers and track your payments in real time via your live ledger—including PKR 100 referral rewards once confirmed by Accounts!'
                  : 'کاسٹنگ آفر قبول کریں، ٹیلنٹ مینیجر کے ساتھ سیٹ پر حاضری لگوائیں، اور لائیو لیجر میں اپنی ادائیگیاں و اکاؤنٹس سے تصدیق شدہ 100 روپے ریفرل انعامات دیکھیں۔'}
              </p>
            </div>
          </div>
        </section>

        {/* Production Partners Strip */}
        <section className="max-w-6xl mx-auto px-5 py-8">
          <div className="border-t border-b border-[#D4AF37]/25 py-7">
            <div className="text-xs uppercase tracking-[0.2em] text-[#D4AF37] font-semibold mb-4">
              Production Houses &amp; Networks Served
            </div>
            <div className="flex flex-wrap gap-x-8 gap-y-3 text-sm text-[#F7F3E8]/90 font-medium">
              {BKTA_AGENCY_INFO.clientsServed.map((client) => (
                <span key={client}>{client}</span>
              ))}
            </div>
          </div>
        </section>

        {/* Updates & Notices */}
        <section className="max-w-6xl mx-auto px-5 py-8">
          <div className="flex items-end justify-between gap-4 mb-6">
            <div>
              <h2 className="font-display text-3xl font-bold text-[#F3E5AB]">
                Latest Agency Updates
              </h2>
              <p className="text-sm text-[#A8A6B3]">
                Audition schedules, announcements and past-work milestones.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('#updates')}
              className="text-sm text-[#F3E5AB] hover:underline cursor-pointer shrink-0"
            >
              View all updates
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {updatesToShow.map((u, idx) => (
              <article
                key={u.title + idx}
                className="bkta-glass p-6 flex flex-col justify-between"
              >
                <div>
                  <div className="text-xs font-mono text-[#D4AF37] mb-2">
                    {u.category} · {u.dateLabel}
                  </div>
                  <h3 className="font-display text-2xl font-bold text-[#F7F3E8] mb-2">
                    {u.title}
                  </h3>
                  <p className="text-sm text-[#A8A6B3] leading-relaxed">{u.summary}</p>
                </div>
              </article>
            ))}
          </div>

          <div className="mt-10 grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="lg:col-span-2 bkta-glass border border-[#D4AF37]/45 border-t-2 border-t-[#D4AF37] p-5 sm:p-6 flex flex-col justify-between gap-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <span className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.18em] text-[#D4AF37] mb-1">
                    <Sparkles className="w-3.5 h-3.5" /> Limited-Time Registration Privilege
                  </span>
                  <p className="text-sm font-semibold text-[#F3E5AB]">{t.pricingNotice}</p>
                </div>
                <div className="flex flex-wrap gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowOfferPopup(true)}
                    className="min-h-[40px] px-4 py-2 text-xs font-bold bkta-gold-gradient cursor-pointer hover:brightness-110 whitespace-nowrap"
                  >
                    View Offer Popup
                  </button>
                </div>
              </div>
              <p className="text-xs text-[#A8A6B3] leading-relaxed border-t border-[#D4AF37]/20 pt-3">
                {t.disclaimer}
              </p>
            </div>

            {onOpenMobileApp && (
              <div className="bkta-glass border border-[#D4AF37]/40 p-5 sm:p-6 flex flex-col justify-between gap-4 bg-gradient-to-br from-[#12121a] to-[#1a1508]">
                <div>
                  <div className="flex items-center gap-2 text-[#D4AF37] text-xs font-mono uppercase tracking-[0.16em] mb-1">
                    <Smartphone className="w-4 h-4" /> Android &amp; Mobile App
                  </div>
                  <h3 className="font-display text-2xl font-bold text-[#F7F3E8]">
                    Install Official BKTA App
                  </h3>
                  <p className="text-xs text-[#A8A6B3] mt-1.5 leading-relaxed">
                    Carry your QR Artist ID, audition countdown, referral ledger and casting alerts
                    directly on your phone.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenMobileApp}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 border border-[#D4AF37] bg-[#D4AF37]/15 text-[#F3E5AB] font-bold text-xs px-4 py-2.5 cursor-pointer hover:bg-[#D4AF37]/25 transition-colors"
                >
                  <Download className="w-4 h-4" />
                  Download Mobile App Now
                </button>
              </div>
            )}
          </div>
        </section>

        {/* Verified Talent Stories & Video Testimonials */}
        {approvedTestimonials.length > 0 && (
          <section className="max-w-6xl mx-auto px-5 py-8">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-6">
              <div>
                <p className="text-[11px] uppercase tracking-[0.2em] text-[#D4AF37] font-semibold inline-flex items-center gap-1.5 mb-1">
                  <Video className="w-3.5 h-3.5" /> Artist Voices &amp; Set Experiences
                </p>
                <h2 className="font-display text-3xl font-bold text-[#F3E5AB]">
                  Verified Talent Testimonials
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('#portal/artist')}
                className="text-xs text-[#F3E5AB] font-semibold hover:underline cursor-pointer self-start sm:self-auto"
              >
                Registered artist? Share your story in Portal
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {approvedTestimonials.slice(0, 6).map((item) => (
                <article
                  key={item.id || item.artistCode + item.quote}
                  className="bkta-glass border-t-2 border-t-[#D4AF37] p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-3">
                    {isDirectVideoMediaUrl(item.videoUrl) ? (
                      <video
                        src={item.videoUrl}
                        controls
                        playsInline
                        preload="metadata"
                        className="w-full aspect-video bg-[#070709] border border-[#D4AF37]/25 object-cover"
                      />
                    ) : (
                      <a
                        href={item.videoUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="w-full aspect-video bg-[#070709] border border-[#D4AF37]/30 flex flex-col items-center justify-center gap-2 text-xs text-[#F3E5AB] hover:border-[#D4AF37] transition-colors"
                      >
                        <Video className="w-7 h-7 text-[#D4AF37]" />
                        <span className="font-semibold">Watch Artist Testimonial Video</span>
                      </a>
                    )}
                    <p className="text-xs sm:text-sm text-[#F7F3E8]/90 leading-relaxed italic">
                      &ldquo;{item.quote}&rdquo;
                    </p>
                  </div>
                  <div className="border-t border-[#D4AF37]/20 pt-3 flex items-center justify-between gap-2 text-xs">
                    <div>
                      <div className="font-bold text-[#F3E5AB]">{item.artistName}</div>
                      <div className="text-[11px] text-[#A8A6B3]">
                        {item.roleTitle || 'Verified BKTA Artist'}
                        {item.city ? ` · ${item.city}` : ''}
                      </div>
                    </div>
                    <span className="font-mono text-[10px] text-emerald-400">
                      {item.artistCode}
                    </span>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

        {/* Attractive Luxury New Year Offer Modal Popup */}
        {showOfferPopup && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="BKTA New Year Registration Offer"
            className="fixed inset-0 z-50 bg-[#070709]/85 backdrop-blur-md flex items-center justify-center p-4"
          >
            <div className="relative max-w-lg w-full bkta-glass border-2 border-[#D4AF37] p-6 sm:p-8 shadow-[0_24px_80px_rgba(0,0,0,0.92),0_0_50px_rgba(212,175,55,0.22)]">
              <button
                type="button"
                onClick={() => setShowOfferPopup(false)}
                aria-label="Close offer popup"
                className="absolute right-3.5 top-3.5 min-h-[38px] min-w-[38px] inline-flex items-center justify-center text-[#A8A6B3] hover:text-[#F7F3E8] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>

              <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-[0.2em] text-[#E11D48] font-bold mb-2">
                <Sparkles className="w-4 h-4 text-[#D4AF37]" />
                New Year Special Casting Offer
              </div>
              <h3 className="font-display text-2xl sm:text-3xl font-bold text-[#F3E5AB] leading-tight">
                {pricing.isNewYearOffer
                  ? '50% Off Official Artist Registration'
                  : 'Official Artist Registration Fee'}
              </h3>

              <div className="my-5 bg-[#070709]/90 border border-[#D4AF37]/40 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="text-[11px] uppercase tracking-wider text-[#A8A6B3]">
                    Standard Fee
                  </div>
                  <div
                    className={`font-mono text-xl font-bold tabular-nums ${
                      pricing.isNewYearOffer
                        ? 'line-through text-[#A8A6B3]/70'
                        : 'text-[#F3E5AB]'
                    }`}
                  >
                    {formatPkr(pricing.standardFeePkr)}
                  </div>
                </div>
                {pricing.isNewYearOffer && (
                  <div className="text-right">
                    <div className="text-[11px] uppercase tracking-wider text-emerald-400 font-semibold">
                      Special Offer Price
                    </div>
                    <div className="font-mono text-3xl sm:text-4xl font-bold text-[#F3E5AB] tabular-nums">
                      {formatPkr(pricing.activeFeePkr)}
                    </div>
                  </div>
                )}
              </div>

              <p className="text-xs sm:text-sm text-[#F7F3E8]/90 leading-relaxed mb-5">
                Registration Fee: PKR 2,500 standard per artist — New Year Special Offer: PKR 1,250
                valid through January 15, 2027 (automatically switches to PKR 2,500 on January 16,
                2027).
              </p>

              <div className="flex flex-col sm:flex-row gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setShowOfferPopup(false);
                    onNavigate('#register');
                  }}
                  className="flex-1 min-h-[46px] bkta-gold-gradient font-bold px-5 py-3 text-xs sm:text-sm cursor-pointer hover:brightness-110 inline-flex items-center justify-center gap-2"
                >
                  Claim {formatPkr(pricing.activeFeePkr)} Offer &amp; Register Now
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setShowOfferPopup(false)}
                  className="min-h-[46px] border border-[#D4AF37]/30 px-4 py-3 text-xs text-[#A8A6B3] hover:text-[#F7F3E8] cursor-pointer"
                >
                  Maybe Later
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  if (route === 'about') {
    return (
      <section className="max-w-5xl mx-auto px-5 py-12" dir={t.dir}>
        <p className="text-xs uppercase tracking-[0.2em] text-[#D4AF37] font-semibold mb-2">
          ESTABLISHED {BKTA_AGENCY_INFO.foundedYear} · KARACHI
        </p>
        <h2 className="font-display text-4xl sm:text-5xl font-bold text-[#F3E5AB] mb-6">
          About Us
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
          <div className="md:col-span-2 space-y-6">
            <div>
              <h3 className="font-display text-2xl font-bold text-[#F7F3E8] mb-2">Who We Are</h3>
              <p className="text-[#A8A6B3] leading-relaxed">
                {`${settings.agencyName} is a registered talent discovery, artist verification and casting management agency serving Pakistan’s television drama, film, commercial (TVC) and digital entertainment industries.`}
              </p>
              <p className="text-[#A8A6B3] leading-relaxed mt-3">
                Our mission is to build a transparent bridge between verified performers and leading
                production houses, casting directors, advertising agencies and filmmakers. Whether
                you are a newcomer taking your first step in front of the camera or an experienced
                actor seeking consistent projects, BKTA provides a structured, QR-verified digital
                platform to showcase your portfolio, attend studio screenings, work on set and track
                every PKR payout transparently.
              </p>
            </div>
            <div>
              <h3 className="font-display text-2xl font-bold text-[#F7F3E8] mb-2">Our Vision</h3>
              <p className="text-[#A8A6B3] leading-relaxed">
                To set the gold standard in Pakistan’s entertainment and talent management industry
                through ethical, transparent casting calls, physical CNIC identity verification,
                on-set Talent Manager coordination and a clear career pathway from Fresh Talent to
                Featured Star.
              </p>
            </div>
          </div>

          <aside className="bkta-glass border-t-2 border-t-[#D4AF37] p-6 space-y-4 h-fit">
            <h3 className="font-display text-2xl font-bold text-[#F7F3E8]">Corporate Profile</h3>
            <div className="text-sm space-y-3 text-[#A8A6B3]">
              <div>
                <span className="block text-xs text-[#D4AF37]">Owner &amp; Proprietor</span>
                <span className="text-[#F7F3E8] font-medium">{settings.proprietorName}</span>
              </div>
              <div>
                <span className="block text-xs text-[#D4AF37]">Registered NTN</span>
                <span className="font-mono text-[#F7F3E8]">{settings.ntn}</span>
              </div>
              <div>
                <span className="block text-xs text-[#D4AF37]">Head Office</span>
                <span className="text-[#F7F3E8]">{settings.headOfficeAddress}</span>
              </div>
              <div>
                <span className="block text-xs text-[#D4AF37]">Official Contact</span>
                <span className="font-mono text-[#F7F3E8]">{settings.phoneDisplay}</span>
              </div>
              {(settings.supportEmail || settings.castingEmail || settings.superAdminEmail) && (
                <div>
                  <span className="block text-xs text-[#D4AF37]">Official Email</span>
                  <span className="font-mono text-[#F7F3E8] break-all">
                    {settings.supportEmail || settings.castingEmail || settings.superAdminEmail}
                  </span>
                </div>
              )}
            </div>
          </aside>
        </div>
      </section>
    );
  }

  if (route === 'services') {
    const services = [
      [
        '1. Verified Artist Registration & Digital QR ID',
        'Start your acting and modeling career in Pakistan with a verified profile. Register with your headshot and CNIC (original CNIC physically verified at our Karachi office) to receive an official QR-verifiable BKTA Artist ID, synced seamlessly across our Web Portal and Android App.',
      ],
      [
        '2. Targeted Casting Dispatch for Dramas, Films & TVCs',
        'We bridge the gap between talent and top production houses. Our casting team sends structured, verified casting calls for Pakistani television dramas, feature films, TV commercials (TVCs), music videos and digital web series—matched accurately to each project brief.',
      ],
      [
        '3. Curated Casting Directory & Performance Tags',
        'Producers and casting directors easily discover talent through our searchable Casting Directory. Verified artists showcase professional portfolios categorized by specialist performance tags—including Lead Actor, Supporting Cast, Commercial Model, Voiceover Artist, Talky/Mute Roles and Background Extras.',
      ],
      [
        '4. Professional Studio Auditions & Video Clip Delivery',
        'No more amateur self-tapes. Our Artist Registration Officers conduct in-house studio auditions (Free of Cost) in Karachi with professional lighting, camera and sound — handling clip editing and delivering polished audition reels directly to casting directors and artists.',
      ],
      [
        '5. On-Set Talent Managers & Transparent PKR Ledgers',
        'Our dedicated Talent Managers ensure smooth shoot operations by coordinating call times, marking on-set attendance, managing pack-up schedules and maintaining 100% transparent PKR payment ledgers so every artist gets paid accurately and on time.',
      ],
      [
        '6. Artist Referral Program & Instant Reward Ledger',
        'Grow the creative community and earn rewards. Share your unique BKTA Artist ID as a referral code and receive PKR 100 directly in your live ledger as soon as the referred artist’s registration is verified by our Accounts Desk.',
      ],
    ];

    return (
      <section className="max-w-6xl mx-auto px-5 py-12" dir={t.dir}>
        <p className="text-xs uppercase tracking-[0.2em] text-[#D4AF37] font-semibold mb-2">
          Capabilities &amp; Operations
        </p>
        <h2 className="font-display text-4xl sm:text-5xl font-bold text-[#F3E5AB] mb-8">
          Everything Your Talent Needs
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {services.map(([title, body]) => (
            <div
              key={title}
              className="bkta-glass border-t-2 border-t-[#D4AF37] p-6"
            >
              <h3 className="font-display text-2xl font-bold text-[#F7F3E8] mb-2">{title}</h3>
              <p className="text-sm text-[#A8A6B3] leading-relaxed">{body}</p>
            </div>
          ))}
        </div>
      </section>
    );
  }

  if (route === 'casting') {
    const categories = [
      ['Television Dramas', 'Lead, supporting, character and continuity roles.'],
      ['Films', 'Feature films, indie cinema and short films.'],
      ['Commercials', 'TVCs, digital ads, print and brand campaigns.'],
      ['Music Videos', 'Models, dancers and expressive performers.'],
      ['Digital Productions', 'Web series, OTT originals and online campaigns.'],
    ];
    return (
      <section className="max-w-6xl mx-auto px-4 sm:px-5 py-8 sm:py-12" dir={t.dir}>
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
          <div>
            <p className="text-xs uppercase tracking-[0.2em] text-[#D4AF37] font-semibold mb-2">
              Verified Casting Board
            </p>
            <h2 className="font-display text-3xl sm:text-5xl font-bold text-[#F3E5AB]">
              Casting Opportunities
            </h2>
            <p className="text-sm sm:text-base text-[#A8A6B3] mt-2 max-w-2xl">
              Casting calls for television dramas, films, commercials, music videos and digital
              productions. Registered verified artists also receive direct targeted dispatches.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('#register')}
              className="w-full sm:w-auto min-h-[44px] bkta-gold-gradient font-bold px-5 py-3 text-sm cursor-pointer hover:brightness-110 transition-all shrink-0"
            >
              Register as an Artist
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 mb-10">
          {categories.map(([title, desc]) => (
            <div key={title} className="bkta-glass p-4">
              <h3 className="font-display text-xl font-bold text-[#F7F3E8] mb-1">{title}</h3>
              <p className="text-xs text-[#A8A6B3]">{desc}</p>
            </div>
          ))}
        </div>

        <h3 className="font-display text-2xl font-bold text-[#F7F3E8] mb-4">
          Open Public Casting Calls
        </h3>
        {loadingPublic ? (
          <p className="text-sm text-[#A8A6B3]">Loading live casting calls...</p>
        ) : publicCalls.length === 0 ? (
          <div className="border border-dashed border-[#D4AF37]/50 bg-[#111116]/75 p-6">
            <p className="text-sm text-[#F7F3E8] mb-3">
              No public broadcast call is open right now — BKTA dispatches 90% of project calls
              directly to verified artists via the BKTA Talent Filter and WhatsApp.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('#register')}
              className="text-sm text-[#F3E5AB] font-semibold underline cursor-pointer"
            >
              Complete your Artist Registration to enter the active casting pool
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {publicCalls.map((call) => (
              <div
                key={call.id}
                className="bkta-glass border-t-2 border-t-[#D4AF37] p-6"
              >
                <div className="flex items-center justify-between text-xs text-[#D4AF37] font-mono mb-2">
                  <span className="inline-flex items-center gap-1.5">
                    <Clapperboard className="w-3.5 h-3.5 text-[#D4AF37]" />
                    {call.projectType}
                  </span>
                  <span className="inline-flex items-center gap-1 text-emerald-400">
                    <ShieldCheck className="w-3.5 h-3.5" /> Verified BKTA Casting
                  </span>
                </div>
                <h4 className="font-display text-2xl font-bold text-[#F7F3E8] mb-1">{call.title}</h4>
                <p className="text-xs text-[#A8A6B3] mb-3">
                  Production: {call.productionHouse} · City: {call.city} · Role: {call.roleType} ·
                  Required: {call.requiredCount}
                </p>
                {call.description && (
                  <p className="text-sm text-[#A8A6B3] mb-4 leading-relaxed">{call.description}</p>
                )}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#D4AF37]/20">
                  <span className="text-xs text-[#A8A6B3]">
                    {call.shootDate ? `Shoot: ${call.shootDate}` : 'Dates upon shortlist'}
                  </span>
                  <button
                    type="button"
                    onClick={() => onNavigate('#register')}
                    className="bkta-gold-gradient font-bold px-4 py-2 text-xs cursor-pointer hover:brightness-110"
                  >
                    Apply / Register Profile
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    );
  }

  if (route === 'production') {
    const prodBenefits = [
      [
        'Precision Talent Matching',
        'Curated performers filtered by city, age, performance tags, skills and Talky/Mute requirements.',
      ],
      [
        'Audition Support',
        'Studio-screened portfolios, verified identities and edited audition clips shared before travel.',
      ],
      [
        'Talent Manager Follow-Up',
        'Dedicated Talent Managers ensure shoot reporting, attendance discipline and pack-up reconciliation.',
      ],
      [
        'Transparent Billing & Ledgers',
        'Dedicated production house ledgers tracking billed/cleared status and per-head coordination reconciliation.',
      ],
    ];
    return (
      <section className="max-w-6xl mx-auto px-5 py-12" dir={t.dir}>
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
          <div>
            <p className="text-xs uppercase tracking-[0.2em] text-[#D4AF37] font-semibold mb-2">
              B2B Production Partner Desk
            </p>
            <h2 className="font-display text-4xl sm:text-5xl font-bold text-[#F3E5AB] mb-3">
              For Production Houses
            </h2>
            <p className="text-[#A8A6B3] max-w-2xl">
              Need the right cast quickly? Submit your production details to unlock the private
              Casting Directory after approval, or submit a brief below directly to BKTA’s Casting
              Workspace.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('#portal/production')}
            className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 bkta-gold-gradient font-bold px-5 py-3 text-sm cursor-pointer hover:brightness-110 shrink-0"
          >
            <ShieldCheck className="w-4 h-4" /> Production House Login &amp; Onboarding
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-10">
          {prodBenefits.map(([title, body]) => (
            <div
              key={title}
              className="bkta-glass border-t-2 border-t-[#D4AF37] p-5"
            >
              <h3 className="font-display text-xl font-bold text-[#F7F3E8] mb-1.5">{title}</h3>
              <p className="text-xs text-[#A8A6B3] leading-relaxed">{body}</p>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-5 gap-8">
          <form
            onSubmit={handleSubmitBrief}
            className="lg:col-span-3 bkta-glass p-6 sm:p-8 space-y-4"
          >
            <h3 className="font-display text-2xl font-bold text-[#F7F3E8]">
              Submit Project Brief (Opens in Casting Workspace)
            </h3>
            {leadSubmittedId && (
              <div className="border border-emerald-500/50 bg-emerald-950/40 p-4 text-sm text-emerald-200 flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
                <div>
                  Brief received (Ref: <span className="font-mono">{leadSubmittedId}</span>). BKTA
                  Casting Desk can now convert this directly into an active Project.
                </div>
              </div>
            )}
            {leadError && (
              <div className="border border-[#E11D48]/60 bg-[#E11D48]/10 p-3 text-xs text-rose-200">
                {leadError}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="block text-xs text-[#A8A6B3]">
                Production House / Agency *
                <input
                  required
                  value={prodHouse}
                  onChange={(e) => setProdHouse(e.target.value)}
                  maxLength={140}
                  placeholder="e.g. Six Sigma Plus / Big Bang"
                  className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm text-[#F7F3E8]"
                />
              </label>
              <label className="block text-xs text-[#A8A6B3]">
                Project / Serial / Campaign Title *
                <input
                  required
                  value={projectTitle}
                  onChange={(e) => setProjectTitle(e.target.value)}
                  maxLength={160}
                  placeholder="e.g. Eid Telefilm Ep 1–4"
                  className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm text-[#F7F3E8]"
                />
              </label>
              <label className="block text-xs text-[#A8A6B3]">
                Coordinator / Producer Name *
                <input
                  required
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  maxLength={120}
                  className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm text-[#F7F3E8]"
                />
              </label>
              <label className="block text-xs text-[#A8A6B3]">
                Contact Mobile / WhatsApp *
                <input
                  required
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  maxLength={30}
                  placeholder="03XXXXXXXXX"
                  className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm text-[#F7F3E8]"
                />
              </label>
              <label className="block text-xs text-[#A8A6B3]">
                Shoot City
                <select
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm text-[#F7F3E8]"
                >
                  {PAKISTAN_CITIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-xs text-[#A8A6B3]">
                Required Talent Count
                <input
                  type="number"
                  min={1}
                  max={2000}
                  value={requiredCount}
                  onChange={(e) => setRequiredCount(Number(e.target.value))}
                  className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm text-[#F7F3E8] tabular-nums"
                />
              </label>
            </div>
            <label className="block text-xs text-[#A8A6B3]">
              Tentative Shoot Dates
              <input
                value={shootDates}
                onChange={(e) => setShootDates(e.target.value)}
                maxLength={80}
                placeholder="e.g. 20–24 Dec 2026"
                className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm text-[#F7F3E8]"
              />
            </label>
            <label className="block text-xs text-[#A8A6B3]">
              Role Breakdown, Age Range, Skills &amp; Talky/Mute Notes
              <textarea
                rows={4}
                value={roleSummary}
                onChange={(e) => setRoleSummary(e.target.value)}
                maxLength={MAX_LENGTHS.notes}
                placeholder="Specify age brackets, gender split, Talky vs Mute roles, wardrobe notes..."
                className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm text-[#F7F3E8]"
              />
            </label>
            <button
              type="submit"
              disabled={leadBusy}
              className="w-full sm:w-auto min-h-[46px] bkta-gold-gradient font-bold px-6 py-3 text-sm cursor-pointer hover:brightness-110 transition-all disabled:opacity-60"
            >
              {leadBusy ? 'Submitting Brief...' : 'Submit Brief to BKTA Casting Desk'}
            </button>
          </form>

          <div className="lg:col-span-2 bkta-glass p-6 sm:p-8 flex flex-col justify-between">
            <div className="space-y-4">
              <Clapperboard className="w-8 h-8 text-[#D4AF37]" />
              <h3 className="font-display text-2xl font-bold text-[#F7F3E8]">
                Urgent Same-Day Call-Sheet?
              </h3>
              <p className="text-sm text-[#A8A6B3] leading-relaxed">
                For urgent call-sheets or replacement requests, message BKTA Casting Desk directly
                on WhatsApp or sign into the Production House Portal to view your active projects,
                talent ratings and billing ledger.
              </p>
            </div>
            <div className="space-y-3 mt-6">
              <a
                href={buildWhatsAppUrl('Casting requirement from a production house:')}
                target="_blank"
                rel="noreferrer"
                className="w-full inline-flex items-center justify-center gap-2 bkta-gold-gradient font-bold px-5 py-3 text-sm hover:brightness-110"
              >
                <MessageCircle className="w-4 h-4" />
                Send Brief on WhatsApp ({settings.phoneDisplay})
              </a>
              <button
                type="button"
                onClick={() => onNavigate('#portal/production')}
                className="w-full border border-[#D4AF37]/60 text-[#F3E5AB] font-semibold px-5 py-3 text-sm cursor-pointer hover:bg-[#D4AF37]/10"
              >
                Open Production House Portal
              </button>
            </div>
          </div>
        </div>
      </section>
    );
  }

  if (route === 'updates') {
    const items = siteUpdates.length > 0 ? siteUpdates : DEFAULT_UPDATES;
    return (
      <section className="max-w-5xl mx-auto px-5 py-12" dir={t.dir}>
        <p className="text-xs uppercase tracking-[0.2em] text-[#D4AF37] font-semibold mb-2">
          CMS Feed
        </p>
        <h2 className="font-display text-4xl sm:text-5xl font-bold text-[#F3E5AB] mb-3">
          Updates &amp; Announcements
        </h2>
        <p className="text-[#A8A6B3] mb-8">
          News, shoots in progress, audition dates and success stories published by BKTA.
        </p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {items.map((item, i) => (
            <div key={item.title + i} className="bkta-glass p-6">
              <div className="flex items-center gap-2 text-xs font-mono text-[#D4AF37] mb-2">
                <Calendar className="w-3.5 h-3.5" />
                <span>{item.category}</span>
                <span>·</span>
                <span>{item.dateLabel}</span>
              </div>
              <h3 className="font-display text-2xl font-bold text-[#F7F3E8] mb-2">{item.title}</h3>
              <p className="text-sm text-[#A8A6B3] leading-relaxed">{item.summary}</p>
            </div>
          ))}
        </div>
      </section>
    );
  }

  if (route === 'faq') {
    return (
      <section className="max-w-5xl mx-auto px-5 py-12 space-y-6" dir={t.dir}>
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#D4AF37]/25 pb-5">
          <div>
            <p className="text-xs uppercase tracking-[0.2em] text-[#D4AF37] font-semibold inline-flex items-center gap-1.5 mb-2">
              <HelpCircle className="w-4 h-4" /> Applicant &amp; Partner Guide
            </p>
            <h2 className="font-display text-4xl sm:text-5xl font-bold text-[#F3E5AB]">
              Frequently Asked Questions
            </h2>
            <p className="text-xs sm:text-sm text-[#A8A6B3] mt-1">
              Clear answers about registration fees, CNIC verification, studio auditions and artist referrals.
            </p>
          </div>
          <a
            href={buildWhatsAppUrl('Hello BKTA Support, I have a question regarding artist registration.')}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center justify-center gap-2 border border-[#D4AF37]/50 bg-[#111116] px-4 py-2.5 text-xs font-semibold text-[#F3E5AB] hover:border-[#D4AF37] whitespace-nowrap shrink-0"
          >
            <MessageCircle className="w-4 h-4 text-[#D4AF37]" />
            WhatsApp Support
          </a>
        </div>

        <div className="bkta-glass border border-[#D4AF37]/30 p-5 sm:p-8 divide-y divide-[#D4AF37]/20">
          {faqItems.map((item, idx) => {
            const isOpen = openFaqIdx === idx;
            return (
              <div key={item.q} className="py-4 first:pt-0 last:pb-0">
                <button
                  type="button"
                  onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                  aria-expanded={isOpen}
                  className="w-full text-left flex items-center justify-between gap-4 text-sm sm:text-base font-semibold text-[#F7F3E8] hover:text-[#F3E5AB] cursor-pointer"
                >
                  <span>{item.q}</span>
                  <ChevronDown
                    className={`w-4 h-4 text-[#D4AF37] shrink-0 transition-transform duration-200 ${
                      isOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                {isOpen && (
                  <p className="mt-2.5 text-xs sm:text-sm text-[#A8A6B3] leading-relaxed pr-6">
                    {item.a}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </section>
    );
  }

  if (route === 'contact') {
    const branchOffices = parseCompanyBranches(settings.branchesJson);
    const officialEmail =
      settings.supportEmail || settings.castingEmail || settings.superAdminEmail;
    return (
      <section className="max-w-5xl mx-auto px-5 py-12 space-y-8" dir={t.dir}>
        <div>
          <p className="text-xs uppercase tracking-[0.2em] text-[#D4AF37] font-semibold mb-2">
            Official Karachi Agency Desk
          </p>
          <h2 className="font-display text-4xl sm:text-5xl font-bold text-[#F3E5AB]">
            Contact Us
          </h2>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="bkta-glass border-t-2 border-t-[#D4AF37] p-6 space-y-4">
            <div className="flex items-center gap-2 text-[#F3E5AB]">
              <Phone className="w-4 h-4 text-[#D4AF37] shrink-0" />
              <h3 className="font-display text-2xl font-bold text-[#F7F3E8]">
                Official Phone &amp; Business WhatsApp
              </h3>
            </div>
            <p className="font-mono text-2xl font-bold text-[#F3E5AB] tracking-wide">
              {settings.phoneDisplay}
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <a
                href={buildWhatsAppUrl('Hello BKTA Support Desk, I would like assistance.')}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 bkta-gold-gradient font-bold px-5 py-2.5 text-sm hover:brightness-110 whitespace-nowrap"
              >
                <MessageCircle className="w-4 h-4 shrink-0" />
                Chat on WhatsApp
              </a>
              <a
                href={buildTelUrl()}
                className="inline-flex items-center gap-2 border border-[#D4AF37]/45 bg-[#070709] text-[#F3E5AB] font-semibold px-4 py-2.5 text-sm hover:border-[#D4AF37] whitespace-nowrap"
              >
                <Phone className="w-4 h-4 text-[#D4AF37] shrink-0" />
                Call Office
              </a>
            </div>
          </div>
          <div className="bkta-glass border-t-2 border-t-[#D4AF37] p-6 space-y-3">
            <div className="flex items-center gap-2 text-[#F3E5AB]">
              <MapPin className="w-4 h-4 text-[#D4AF37] shrink-0" />
              <h3 className="font-display text-2xl font-bold text-[#F7F3E8]">Karachi Office</h3>
            </div>
            <p className="text-sm sm:text-base text-[#F7F3E8] leading-relaxed">
              {settings.headOfficeAddress.toLowerCase().startsWith('office')
                ? settings.headOfficeAddress
                : `Office ${settings.headOfficeAddress}`}
            </p>
            <p className="text-xs text-[#D4AF37] font-mono pt-1">
              Owner: {settings.proprietorName} · NTN No: {settings.ntn}
            </p>
            {officialEmail && (
              <p className="text-xs text-[#A8A6B3] font-mono">Email: {officialEmail}</p>
            )}
          </div>
        </div>

        {branchOffices.length > 0 && (
          <div className="bkta-glass border border-[#D4AF37]/25 p-5 space-y-3">
            <h3 className="font-display text-xl font-bold text-[#F3E5AB]">
              Regional Branch Offices
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              {branchOffices.map((b, idx) => (
                <div key={(b.id || b.city) + idx} className="border border-[#D4AF37]/20 bg-[#070709] p-4 space-y-1">
                  <div className="font-semibold text-[#F7F3E8]">
                    {b.city}
                    {b.label ? ` — ${b.label}` : ''}
                  </div>
                  <div className="text-[#A8A6B3]">{b.address}</div>
                  {b.phone && <div className="font-mono text-[#D4AF37]">{b.phone}</div>}
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="bkta-glass border border-[#D4AF37]/30 p-5 sm:p-6 space-y-3">
          <div>
            <h3 className="font-display text-2xl font-bold text-[#F7F3E8]">
              Interactive Office Map &amp; Driving Directions
            </h3>
            <p className="text-xs text-[#A8A6B3] mt-0.5">
              Plan your visit to {settings.headOfficeAddress}
            </p>
          </div>
          <BktaLocationMap
            title={`${settings.agencyName} — Head Office`}
            address={settings.headOfficeAddress}
            city="Karachi"
            heightClass="h-[360px]"
            enableRoutePlanner={true}
          />
        </div>
      </section>
    );
  }

  const legalContent: Record<
    'refund' | 'terms' | 'privacy',
    {
      title: string;
      items: { label?: string; text: string }[];
      noticeEn?: string;
      noticeUr?: string;
    }
  > = {
    refund: {
      title: 'Refund & Fee Policy',
      items: [
        {
          label: 'Registration Fee & Offer',
          text: 'The standard registration fee is PKR 2,500 per head (discounted to PKR 1,250 under the New Year Offer valid through January 15, 2027, automatically reverting to PKR 2,500 on January 16, 2027).',
        },
        {
          label: 'No Work Guarantee',
          text: 'BKTA does not guarantee casting, selection or paid roles; the registration or certificate fee is strictly for profile processing and is not payment for any role.',
        },
        {
          label: 'Non-Refundable Policy',
          text: 'Once a profile has been processed, verified and assigned a BKTA Artist ID, the fee is strictly non-refundable. (Note: Profiles failing original CNIC verification at our Karachi office or containing false information are ineligible for refunds.)',
        },
        {
          label: 'Duplicate Charge / Technical Error',
          text: `If you were charged twice or a technical error prevented your profile from being recorded, contact BKTA Accounts/Support within 7 days on WhatsApp / Call at ${settings.phoneDisplay} along with your Easypaisa / JazzCash TID or payment slip for verification and reconciliation.`,
        },
      ],
      noticeEn:
        settings.footerNoticeEn ||
        `Official Notice: Registration and Experience certificate fees strictly cover digital database listing, studio screening and administrative verification at ${settings.agencyName}. Payment does not guarantee casting, selection or paid roles. BKTA never charges artists for role selection.`,
      noticeUr:
        settings.footerNoticeUr ||
        'اہم اعلان: رجسٹریشن اور سرٹیفکیٹ فیس بشریٰ خان ٹیلنٹ ایجنسی (BKTA) کے ڈیجیٹل ڈیٹا بیس اندراج، اسٹوڈیو اسکریننگ اور دفتری تصدیق کے لیے ہے۔ یہ فیس کسی ڈرامے، فلم یا اشتہار میں کام یا سلیکشن کی ضمانت نہیں دیتی۔ BKTA کسی بھی کردار کے بدلے فنکاروں سے کوئی رقم طلب نہیں کرتا۔',
    },
    terms: {
      title: 'Terms & Conditions',
      items: [
        {
          label: 'Identity & Age Verification',
          text: 'Applicants must provide accurate identity, age and original CNIC/B-Form details at our Karachi office. Applicants under 18 require mandatory parent or guardian consent and must be accompanied by a guardian during verification and shoots.',
        },
        {
          label: 'Account Suspension',
          text: 'BKTA reserves the right to suspend or permanently remove any profile found to be inaccurate, abusive, unprofessional on set or impersonating another person, without any fee refund.',
        },
        {
          label: 'Portfolio & Privacy Protection',
          text: 'By registering, you authorize BKTA to share your non-CNIC casting profile, headshots, audition clips and showreel with verified production houses and casting directors for casting purposes.',
        },
        {
          label: 'On-Set Conduct',
          text: 'Registered artists must adhere to confirmed shoot call times and maintain professional conduct with production crews and BKTA Talent Managers.',
        },
        {
          label: 'Referral Commissions',
          text: 'Referral rewards of PKR 100 are approved by the Accounts Desk once the referred artist’s registration payment is confirmed; self-referrals or duplicate accounts are automatically blocked.',
        },
        {
          label: 'Anti-Fraud Policy',
          text: `BKTA never demands money from any artist in exchange for guaranteeing a role. Report any unauthorized demand immediately via WhatsApp / Call at ${settings.phoneDisplay}.`,
        },
        {
          label: 'Governing Law',
          text: 'These terms are governed by the laws of the Islamic Republic of Pakistan, with exclusive jurisdiction in Karachi.',
        },
      ],
      noticeEn:
        settings.footerNoticeEn ||
        `Official Notice: Registration and experience certificate fees strictly cover digital database listing, studio screening and administrative verification at ${settings.agencyName}. Payment does not guarantee casting, selection or paid roles. BKTA never charges artists for role selection.`,
      noticeUr:
        settings.footerNoticeUr ||
        'اہم اعلان: رجسٹریشن اور ایکسپیریئنس سرٹیفکیٹ فیس بشریٰ خان ٹیلنٹ ایجنسی (BKTA) کے ڈیجیٹل ڈیٹا بیس اندراج، اسٹوڈیو اسکریننگ اور دفتری تصدیق کے لیے ہے۔ یہ فیس کسی ڈرامے، فلم یا اشتہار میں کام یا سلیکشن کی ضمانت نہیں دیتی۔ BKTA کسی بھی کردار کے بدلے فنکاروں سے کوئی رقم طلب نہیں کرتا۔',
    },
    privacy: {
      title: 'Privacy Policy',
      items: [
        {
          text: 'We collect your name, age, city, contact numbers, CNIC/B-Form number, headshot photograph, physical attributes and talent skills solely for casting and payment administration. Online CNIC document images are not collected or stored.',
        },
        {
          text: 'Sensitive CNIC numbers, contact phone numbers and residential addresses are stored in an isolated private record accessible only to authorized BKTA registration personnel and strictly hidden from public QR pages and production houses.',
        },
        {
          text: 'Internal agency ratings are used strictly for director shortlisting and never displayed publicly as discouraging scores.',
        },
        {
          text: `You may request profile corrections or account deactivation at any time via your Artist Portal or by calling ${settings.phoneDisplay}.`,
        },
      ],
    },
  };

  const page = legalContent[route];
  return (
    <section className="max-w-4xl mx-auto px-5 py-12" dir={t.dir}>
      <h2 className="font-display text-4xl font-bold text-[#F3E5AB] mb-6">{page.title}</h2>
      <ul className="space-y-3.5 text-[#A8A6B3] list-disc pl-5 mb-8">
        {page.items.map((item) => (
          <li key={item.text} className="leading-relaxed">
            {item.label ? (
              <>
                <strong className="text-[#F7F3E8] font-semibold">{item.label}:</strong> {item.text}
              </>
            ) : (
              item.text
            )}
          </li>
        ))}
      </ul>
      <div className="border border-dashed border-[#D4AF37]/60 bg-[#111116]/75 p-5 text-xs text-[#F7F3E8]/90 leading-relaxed space-y-2">
        <div className="flex items-center gap-2 text-[#F3E5AB] font-semibold">
          <Sparkles className="w-4 h-4 text-[#D4AF37]" /> Bilingual Compliance Notice
        </div>
        <p>{page.noticeEn || BILINGUAL_COPY.en.disclaimer}</p>
        <p dir="rtl" className="text-right leading-loose">
          {page.noticeUr || BILINGUAL_COPY.ur.disclaimer}
        </p>
      </div>
    </section>
  );
}
