import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { type User } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  Activity,
  BarChart3,
  Bot,
  Calendar,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Globe,
  Instagram,
  Link2,
  MapPin,
  MessageSquare,
  Plus,
  RefreshCw,
  Share2,
  Sparkles,
  Trash2,
  TrendingUp,
  UserPlus,
  Users,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../firebase';
import { useCompanySettings } from '../../context/CompanySettingsContext';
import { getPublicShareOrigin } from '../../utils/publicAppUrl';
import {
  formatPkr,
  PAKISTAN_CITIES,
  safeTruncate,
  type AiRecommendationRecord,
  type ArtistProfile,
  type CompetitorWatchRecord,
  type GrowthLeadStatus,
  type MarketingExpenseRecord,
  type ProductionBillingRecord,
  type SiteTrafficEventRecord,
  type SocialAccountRecord,
  type SocialCampaignRecord,
  type SocialContentRecord,
  type SocialDailyInsightRecord,
  type SocialLeadRecord,
  type SocialMessageRecord,
  type SocialPlatform,
  type SocialSyncLogRecord,
  type StaffRoleRecord,
  type TransactionRecord,
} from '../../types/bkta';
import {
  computeCampaignPerformance,
  deduplicateCompletedRevenuePkr,
  formatMetricOrNa,
  getKarachiZone,
  isDuplicateLeadPhone,
  KARACHI_AREA_OPTIONS,
  KARACHI_ZONE_AREAS,
  type KarachiZone,
} from '../../utils/growthMetrics';
import {
  exportGrowthReportPdf,
  exportGrowthWorkbook,
  type CampaignPerformanceRow,
  type GrowthReportExportPayload,
  type KarachiZoneSummaryRow,
} from '../../utils/growthExport';

interface GrowthSocialCenterProps {
  user: User;
  canWriteOperations: boolean;
  canDeleteRecords: boolean;
  artists: ArtistProfile[];
  transactions: TransactionRecord[];
  prodBillings: ProductionBillingRecord[];
  staffList: StaffRoleRecord[];
  onJumpToArtist: (artistId: string) => void;
  onNotifyBanner: (msg: string) => void;
}

type CenterSubTab =
  | 'overview'
  | 'karachi'
  | 'leads'
  | 'campaigns_revenue'
  | 'social'
  | 'planner_inbox'
  | 'ai_market';

type DateRangePreset = 'today' | 'yesterday' | '7d' | '30d' | '90d' | 'custom';

interface SocialServerConfigResponse {
  metaConfigured: boolean;
  tiktokConfigured: boolean;
  redirectUri: string;
  connectedSessions: Record<
    SocialPlatform,
    { connected: boolean; handle?: string; displayName?: string; permissionsScope?: string }
  >;
}

function toIsoDateKey(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function shiftDateKey(daysDelta: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + daysDelta);
  return toIsoDateKey(d);
}

function extractCreatedAtDateKey(ts: unknown): string {
  if (!ts) return '';
  if (typeof ts === 'object' && ts !== null && 'toDate' in ts && typeof (ts as { toDate: () => Date }).toDate === 'function') {
    return toIsoDateKey((ts as { toDate: () => Date }).toDate());
  }
  if (typeof ts === 'string') return ts.slice(0, 10);
  return '';
}

function isDateKeyInRange(dateKey: string | undefined, startKey: string, endKey: string): boolean {
  if (!dateKey || dateKey.length < 10) return false;
  const clean = dateKey.slice(0, 10);
  return clean >= startKey && clean <= endKey;
}

function formatPkPhoneForWhatsapp(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.startsWith('92')) return digits;
  if (digits.startsWith('03')) return `92${digits.slice(1)}`;
  if (digits.startsWith('3') && digits.length === 10) return `92${digits}`;
  return digits;
}

export function GrowthSocialCenter({
  user,
  canWriteOperations,
  canDeleteRecords,
  artists,
  transactions,
  prodBillings,
  staffList,
  onJumpToArtist,
  onNotifyBanner,
}: GrowthSocialCenterProps) {
  const { settings } = useCompanySettings();
  const [subTab, setSubTab] = useState<CenterSubTab>('overview');
  const [loading, setLoading] = useState(true);
  const [syncBusy, setSyncBusy] = useState(false);

  // Global Date Range Filter
  const [datePreset, setDatePreset] = useState<DateRangePreset>('30d');
  const [customStartDate, setCustomStartDate] = useState(shiftDateKey(-29));
  const [customEndDate, setCustomEndDate] = useState(toIsoDateKey(new Date()));

  const { startDateKey, endDateKey, dateRangeLabel } = useMemo(() => {
    const today = toIsoDateKey(new Date());
    if (datePreset === 'today') {
      return { startDateKey: today, endDateKey: today, dateRangeLabel: `Today (${today})` };
    }
    if (datePreset === 'yesterday') {
      const y = shiftDateKey(-1);
      return { startDateKey: y, endDateKey: y, dateRangeLabel: `Yesterday (${y})` };
    }
    if (datePreset === '7d') {
      const s = shiftDateKey(-6);
      return { startDateKey: s, endDateKey: today, dateRangeLabel: `Last 7 Days (${s} to ${today})` };
    }
    if (datePreset === '90d') {
      const s = shiftDateKey(-89);
      return { startDateKey: s, endDateKey: today, dateRangeLabel: `Last 90 Days (${s} to ${today})` };
    }
    if (datePreset === 'custom') {
      const s = customStartDate <= customEndDate ? customStartDate : customEndDate;
      const e = customStartDate <= customEndDate ? customEndDate : customStartDate;
      return { startDateKey: s, endDateKey: e, dateRangeLabel: `Custom (${s} to ${e})` };
    }
    const s = shiftDateKey(-29);
    return { startDateKey: s, endDateKey: today, dateRangeLabel: `Last 30 Days (${s} to ${today})` };
  }, [datePreset, customStartDate, customEndDate]);

  // Firestore Growth & Social Collections
  const [trafficEvents, setTrafficEvents] = useState<SiteTrafficEventRecord[]>([]);
  const [socialLeads, setSocialLeads] = useState<SocialLeadRecord[]>([]);
  const [campaigns, setCampaigns] = useState<SocialCampaignRecord[]>([]);
  const [expenses, setExpenses] = useState<MarketingExpenseRecord[]>([]);
  const [socialAccounts, setSocialAccounts] = useState<SocialAccountRecord[]>([]);
  const [socialInsights, setSocialInsights] = useState<SocialDailyInsightRecord[]>([]);
  const [socialContents, setSocialContents] = useState<SocialContentRecord[]>([]);
  const [socialMessages, setSocialMessages] = useState<SocialMessageRecord[]>([]);
  const [syncLogs, setSyncLogs] = useState<SocialSyncLogRecord[]>([]);
  const [aiRecs, setAiRecs] = useState<AiRecommendationRecord[]>([]);
  const [competitors, setCompetitors] = useState<CompetitorWatchRecord[]>([]);
  const [serverSocialConfig, setServerSocialConfig] = useState<SocialServerConfigResponse | null>(
    null
  );

  // Leads CRM Form State
  const [leadName, setLeadName] = useState('');
  const [leadPhone, setLeadPhone] = useState('');
  const [leadWhatsappOptIn, setLeadWhatsappOptIn] = useState(true);
  const [leadPlatform, setLeadPlatform] = useState('Instagram');
  const [leadUtmSource, setLeadUtmSource] = useState('instagram');
  const [leadUtmCampaign, setLeadUtmCampaign] = useState('');
  const [leadCity, setLeadCity] = useState('Karachi');
  const [leadArea, setLeadArea] = useState('Gulshan-e-Iqbal');
  const [leadCategory, setLeadCategory] = useState('Actor / Actress');
  const [leadFollowUpDate, setLeadFollowUpDate] = useState('');
  const [leadNotes, setLeadNotes] = useState('');
  const [leadStatusFilter, setLeadStatusFilter] = useState<'ALL' | GrowthLeadStatus>('ALL');
  const [leadSearch, setLeadSearch] = useState('');
  const [leadError, setLeadError] = useState<string | null>(null);

  // Campaign & UTM Builder State
  const [utmGenSource, setUtmGenSource] = useState('instagram');
  const [utmGenCampaign, setUtmGenCampaign] = useState('karachi_auditions_2027');
  const [utmCopied, setUtmCopied] = useState(false);

  const [campName, setCampName] = useState('');
  const [campPlatform, setCampPlatform] = useState<SocialCampaignRecord['platform']>('Instagram');
  const [campSource, setCampSource] = useState('instagram');
  const [campTag, setCampTag] = useState('');
  const [campZone, setCampZone] = useState('Karachi East');
  const [campBudget, setCampBudget] = useState(15000);
  const [campSpent, setCampSpent] = useState(0);
  const [campStart, setCampStart] = useState(toIsoDateKey(new Date()));

  // Expense Form State
  const [expTitle, setExpTitle] = useState('');
  const [expCategory, setExpCategory] =
    useState<MarketingExpenseRecord['category']>('paid_ads');
  const [expPlatform, setExpPlatform] = useState('Instagram');
  const [expArea, setExpArea] = useState('Gulshan-e-Iqbal');
  const [expAmount, setExpAmount] = useState(5000);
  const [expDate, setExpDate] = useState(toIsoDateKey(new Date()));
  const [expNotes, setExpNotes] = useState('');

  // Social Channel Setup & Manual Verified Insights State
  const [accEdits, setAccEdits] = useState<
    Record<SocialPlatform, { handle: string; displayName: string; accountUrl: string }>
  >({
    instagram: { handle: '@bkta_official', displayName: 'BKTA Instagram Official', accountUrl: '' },
    facebook: { handle: 'BKTA Official Page', displayName: 'Bushra Khan Talent Agency', accountUrl: '' },
    tiktok: { handle: '@bkta_tiktok', displayName: 'BKTA TikTok Business', accountUrl: '' },
  });
  const [socialNotice, setSocialNotice] = useState<string | null>(null);

  const [insPlatform, setInsPlatform] = useState<SocialPlatform>('instagram');
  const [insDateKey, setInsDateKey] = useState(toIsoDateKey(new Date()));
  const [insFollowers, setInsFollowers] = useState('');
  const [insViews, setInsViews] = useState('');
  const [insReach, setInsReach] = useState('');
  const [insImpressions, setInsImpressions] = useState('');
  const [insEngagements, setInsEngagements] = useState('');
  const [insProfileVisits, setInsProfileVisits] = useState('');
  const [insLinkClicks, setInsLinkClicks] = useState('');
  const [insOrganicPct, setInsOrganicPct] = useState('');
  const [insTopTitle, setInsTopTitle] = useState('');

  // Content Planner & AI Copy State
  const [cntTitle, setCntTitle] = useState('');
  const [cntPlatform, setCntPlatform] = useState<SocialContentRecord['platform']>('instagram');
  const [cntFormat, setCntFormat] = useState<SocialContentRecord['format']>('Reel');
  const [cntScheduled, setCntScheduled] = useState(toIsoDateKey(new Date()));
  const [cntCaption, setCntCaption] = useState('');
  const [cntHashtags, setCntHashtags] = useState('');
  const [cntMediaNote, setCntMediaNote] = useState('');
  const [aiCopyBusy, setAiCopyBusy] = useState(false);
  const [aiCopyError, setAiCopyError] = useState<string | null>(null);
  const [aiCopyVariants, setAiCopyVariants] = useState<{
    hook?: string;
    adCopyVariantA?: string;
    adCopyVariantB?: string;
    suggestedAudience?: string;
  } | null>(null);

  // Unified Inbox State
  const [msgPlatform, setMsgPlatform] = useState<SocialPlatform>('instagram');
  const [msgType, setMsgType] = useState<SocialMessageRecord['messageType']>('DM');
  const [msgHandle, setMsgHandle] = useState('');
  const [msgPhone, setMsgPhone] = useState('');
  const [msgArea, setMsgArea] = useState('Gulshan-e-Iqbal');
  const [msgBody, setMsgBody] = useState('');

  // AI Advisor & Competitor Watch State
  const [aiHorizon, setAiHorizon] = useState<'daily' | 'weekly' | 'monthly'>('weekly');
  const [aiAdvisorBusy, setAiAdvisorBusy] = useState(false);
  const [aiAdvisorError, setAiAdvisorError] = useState<string | null>(null);
  const [aiExecutiveSummary, setAiExecutiveSummary] = useState<string | null>(null);

  const [compName, setCompName] = useState('');
  const [compChannel, setCompChannel] = useState('Instagram / Casting Portals');
  const [compFollowers, setCompFollowers] = useState('');
  const [compNote, setCompNote] = useState('');

  const oauthPopupRef = useRef<Window | null>(null);

  const loadCenterData = useCallback(async () => {
    setLoading(true);
    try {
      const [
        trafficSnap,
        leadsSnap,
        campsSnap,
        expSnap,
        accSnap,
        insSnap,
        cntSnap,
        msgSnap,
        logSnap,
        aiSnap,
        compSnap,
      ] = await Promise.all([
        getDocs(query(collection(db, 'site_traffic_events'), limit(400))),
        getDocs(query(collection(db, 'social_leads'), limit(250))),
        getDocs(query(collection(db, 'social_campaigns'), limit(100))),
        getDocs(query(collection(db, 'marketing_expenses'), limit(150))),
        getDocs(query(collection(db, 'social_accounts'), limit(20))),
        getDocs(query(collection(db, 'social_daily_insights'), limit(250))),
        getDocs(query(collection(db, 'social_content'), limit(120))),
        getDocs(query(collection(db, 'social_messages'), limit(150))),
        getDocs(query(collection(db, 'social_sync_logs'), limit(80))),
        getDocs(query(collection(db, 'ai_recommendations'), limit(80))),
        getDocs(query(collection(db, 'competitor_watch'), limit(50))),
      ]);

      setTrafficEvents(
        trafficSnap.docs.map((d) => ({ id: d.id, ...(d.data() as SiteTrafficEventRecord) }))
      );
      setSocialLeads(
        leadsSnap.docs.map((d) => ({ id: d.id, ...(d.data() as SocialLeadRecord) }))
      );
      setCampaigns(
        campsSnap.docs.map((d) => ({ id: d.id, ...(d.data() as SocialCampaignRecord) }))
      );
      setExpenses(
        expSnap.docs.map((d) => ({ id: d.id, ...(d.data() as MarketingExpenseRecord) }))
      );
      const accounts = accSnap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as SocialAccountRecord),
      }));
      setSocialAccounts(accounts);
      setAccEdits((prev) => {
        const next = { ...prev };
        for (const acc of accounts) {
          next[acc.platform] = {
            handle: acc.handle || prev[acc.platform].handle,
            displayName: acc.displayName || prev[acc.platform].displayName,
            accountUrl: acc.accountUrl || '',
          };
        }
        return next;
      });

      const insightRows = insSnap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as SocialDailyInsightRecord),
      }));
      insightRows.sort((a, b) => (b.dateKey || '').localeCompare(a.dateKey || ''));
      setSocialInsights(insightRows);

      setSocialContents(
        cntSnap.docs.map((d) => ({ id: d.id, ...(d.data() as SocialContentRecord) }))
      );
      setSocialMessages(
        msgSnap.docs.map((d) => ({ id: d.id, ...(d.data() as SocialMessageRecord) }))
      );
      const logs = logSnap.docs.map((d) => ({ id: d.id, ...(d.data() as SocialSyncLogRecord) }));
      logs.sort((a, b) => (b.triggeredAtLabel || '').localeCompare(a.triggeredAtLabel || ''));
      setSyncLogs(logs);

      setAiRecs(
        aiSnap.docs.map((d) => ({ id: d.id, ...(d.data() as AiRecommendationRecord) }))
      );
      setCompetitors(
        compSnap.docs.map((d) => ({ id: d.id, ...(d.data() as CompetitorWatchRecord) }))
      );

      // Fetch Social OAuth configuration cleanly
      try {
        const idToken = await user.getIdToken();
        const resp = await fetch('/api/social/config', {
          headers: { Authorization: `Bearer ${idToken}` },
          credentials: 'include',
        });
        if (resp.ok) {
          const cfg = (await resp.json()) as SocialServerConfigResponse;
          setServerSocialConfig(cfg);
        }
      } catch {
        // Server OAuth config check non-blocking
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'growth_social_center');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void loadCenterData();
  }, [loadCenterData]);

  // Listen for OAuth popup completion via window.location.origin strict check
  useEffect(() => {
    const onMessage = async (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const payload = event.data as
        | {
            type?: string;
            success?: boolean;
            platform?: SocialPlatform;
            handle?: string;
            displayName?: string;
            permissionsScope?: string;
            expiresAtLabel?: string;
            error?: string;
          }
        | undefined;
      if (!payload || (payload.type !== 'OAUTH_AUTH_SUCCESS' && payload.type !== 'OAUTH_AUTH_ERROR')) {
        return;
      }

      if (payload.type === 'OAUTH_AUTH_ERROR' || !payload.platform) {
        setSocialNotice(payload.error || 'OAuth authorization could not be completed.');
        return;
      }

      const plat = payload.platform;
      try {
        await setDoc(
          doc(db, 'social_accounts', plat),
          {
            platform: plat,
            handle: safeTruncate(payload.handle || accEdits[plat].handle, 120),
            displayName: safeTruncate(payload.displayName || accEdits[plat].displayName, 120),
            accountUrl: safeTruncate(accEdits[plat].accountUrl, 240),
            connectionStatus: 'connected',
            permissionsScope: safeTruncate(payload.permissionsScope || 'OAuth 2.0 Verified', 240),
            tokenExpiresAtLabel: safeTruncate(payload.expiresAtLabel || '60d token', 60),
            lastSyncedAtLabel: new Date().toLocaleString('en-PK'),
            connectedBy: user.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
        await addDoc(collection(db, 'social_sync_logs'), {
          platform: plat,
          status: 'success',
          message: `Connected ${plat.toUpperCase()} via official OAuth 2.0 (${payload.handle || ''}).`,
          triggeredBy: user.uid,
          triggeredAtLabel: new Date().toLocaleString('en-PK'),
          createdAt: serverTimestamp(),
        });
        setSocialNotice(`${plat.toUpperCase()} connected via official OAuth 2.0.`);
        await loadCenterData();
      } catch (err) {
        setSocialNotice(err instanceof Error ? err.message : 'Unable to save OAuth connection.');
      }
    };

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [accEdits, loadCenterData, user.uid]);

  // --- Computed Analytics (Strictly observed data, zero fake values) ---
  const filteredTraffic = useMemo(
    () => trafficEvents.filter((e) => isDateKeyInRange(e.dateKey, startDateKey, endDateKey)),
    [trafficEvents, startDateKey, endDateKey]
  );

  const filteredLeads = useMemo(
    () =>
      socialLeads.filter((l) => {
        const dKey = extractCreatedAtDateKey(l.createdAt) || l.followUpDate || '';
        return !dKey || isDateKeyInRange(dKey, startDateKey, endDateKey);
      }),
    [socialLeads, startDateKey, endDateKey]
  );

  const filteredTransactions = useMemo(
    () => transactions.filter((tx) => isDateKeyInRange(tx.txDate, startDateKey, endDateKey)),
    [transactions, startDateKey, endDateKey]
  );

  const filteredExpenses = useMemo(
    () => expenses.filter((ex) => isDateKeyInRange(ex.expenseDate, startDateKey, endDateKey)),
    [expenses, startDateKey, endDateKey]
  );

  const filteredInsights = useMemo(
    () => socialInsights.filter((ins) => isDateKeyInRange(ins.dateKey, startDateKey, endDateKey)),
    [socialInsights, startDateKey, endDateKey]
  );

  const filteredArtists = useMemo(
    () =>
      artists.filter((a) => {
        const dKey = extractCreatedAtDateKey(a.createdAt);
        return !dKey || isDateKeyInRange(dKey, startDateKey, endDateKey);
      }),
    [artists, startDateKey, endDateKey]
  );

  const funnelSummary = useMemo(() => {
    const pageViews = filteredTraffic.filter((e) => e.eventType === 'page_view').length;
    const registrationStarted = filteredTraffic.filter(
      (e) => e.eventType === 'registration_started'
    ).length;
    const trackedRegs = filteredTraffic.filter(
      (e) => e.eventType === 'registration_completed'
    ).length;
    const registrationCompleted = Math.max(trackedRegs, filteredArtists.length);
    const trackedPaid = filteredTraffic.filter((e) => e.eventType === 'paid_registration').length;
    const artistPaid = filteredArtists.filter((a) => a.registrationFeeStatus === 'paid').length;
    const paidRegistrations = Math.max(trackedPaid, artistPaid);
    const whatsappClicks = filteredTraffic.filter((e) => e.eventType === 'whatsapp_click').length;

    const visitToRegPct =
      pageViews > 0 ? Math.round((registrationCompleted / pageViews) * 1000) / 10 : 0;
    const regToPaidPct =
      registrationCompleted > 0
        ? Math.round((paidRegistrations / registrationCompleted) * 1000) / 10
        : 0;

    return {
      pageViews,
      registrationStarted,
      registrationCompleted,
      paidRegistrations,
      whatsappClicks,
      visitToRegPct,
      regToPaidPct,
    };
  }, [filteredTraffic, filteredArtists]);

  const sourceBreakdown = useMemo(() => {
    const map = new Map<
      string,
      { source: string; views: number; started: number; regs: number; paid: number; whatsapp: number }
    >();
    const touch = (src: string) => {
      const key = (src || 'direct').toLowerCase();
      if (!map.has(key)) {
        map.set(key, { source: key, views: 0, started: 0, regs: 0, paid: 0, whatsapp: 0 });
      }
      return map.get(key)!;
    };
    for (const ev of filteredTraffic) {
      const row = touch(ev.source);
      if (ev.eventType === 'page_view') row.views += 1;
      else if (ev.eventType === 'registration_started') row.started += 1;
      else if (ev.eventType === 'registration_completed') row.regs += 1;
      else if (ev.eventType === 'paid_registration') row.paid += 1;
      else if (ev.eventType === 'whatsapp_click') row.whatsapp += 1;
    }
    return Array.from(map.values()).sort(
      (a, b) => b.views + b.regs * 3 - (a.views + a.regs * 3)
    );
  }, [filteredTraffic]);

  // Confirmed Deduplicated Revenue + Profit Breakdown
  const revenueSummary = useMemo(() => {
    const regFees = deduplicateCompletedRevenuePkr(
      filteredTransactions.filter((t) => t.category === 'registration_fee')
    );
    const certFees = deduplicateCompletedRevenuePkr(
      filteredTransactions.filter((t) => t.category === 'certificate_fee')
    );
    const audFees = deduplicateCompletedRevenuePkr(
      filteredTransactions.filter((t) => t.category === 'audition_fee')
    );
    const prodCleared = deduplicateCompletedRevenuePkr(
      filteredTransactions.filter((t) => t.category === 'production_receivable')
    );
    const totalGrossInflowPkr = deduplicateCompletedRevenuePkr(filteredTransactions);

    const marketingExpensesPkr = filteredExpenses.reduce(
      (s, ex) => s + (Number(ex.amountPkr) || 0),
      0
    );
    const operatingOutflowsPkr = filteredTransactions
      .filter((t) => t.direction === 'outflow' && t.status === 'completed')
      .reduce((s, t) => s + (Number(t.amountPkr) || 0), 0);
    const totalOutflowsPkr = marketingExpensesPkr + operatingOutflowsPkr;
    const netProfitPkr = totalGrossInflowPkr - totalOutflowsPkr;

    const productionOutstandingPkr = prodBillings.reduce((sum, b) => {
      const rem = Math.max(0, (b.totalBillAmountPkr || 0) - (b.clearedAmountPkr || 0));
      return sum + rem;
    }, 0);

    // Conservative 30-day projection normalized from observed window
    const startMs = Date.parse(`${startDateKey}T00:00:00Z`);
    const endMs = Date.parse(`${endDateKey}T00:00:00Z`);
    const spanDays = Math.max(1, Math.round((endMs - startMs) / 86400000) + 1);
    const nextMonthProjectedInflowPkr = Math.round((totalGrossInflowPkr / spanDays) * 30 * 0.9);

    return {
      registrationFeesPkr: regFees,
      certificateRenewalFeesPkr: certFees,
      auditionFeesPkr: audFees,
      productionReceivablesClearedPkr: prodCleared,
      productionOutstandingPkr,
      totalGrossInflowPkr,
      marketingExpensesPkr,
      operatingOutflowsPkr,
      totalOutflowsPkr,
      netProfitPkr,
      nextMonthProjectedInflowPkr,
    };
  }, [filteredTransactions, filteredExpenses, prodBillings, startDateKey, endDateKey]);

  // Karachi Neighborhood & Zone Intelligence
  const { karachiNeighborhoodRows, karachiZoneRows } = useMemo(() => {
    const artistRevenueById = new Map<string, number>();
    const txByArtistSeen = new Set<string>();
    for (const tx of filteredTransactions) {
      if (tx.direction !== 'inflow' || tx.status !== 'completed' || !tx.artistId) continue;
      const dedupeKey = tx.txRef || tx.id || '';
      if (dedupeKey && txByArtistSeen.has(dedupeKey)) continue;
      if (dedupeKey) txByArtistSeen.add(dedupeKey);
      artistRevenueById.set(
        tx.artistId,
        (artistRevenueById.get(tx.artistId) || 0) + (tx.amountPkr || 0)
      );
    }

    const areaMap = new Map<
      string,
      {
        area: string;
        zone: KarachiZone;
        visits: number;
        leads: number;
        registrations: number;
        paidRegistrations: number;
        revenuePkr: number;
      }
    >();

    for (const areaName of KARACHI_AREA_OPTIONS) {
      areaMap.set(areaName, {
        area: areaName,
        zone: getKarachiZone(areaName),
        visits: 0,
        leads: 0,
        registrations: 0,
        paidRegistrations: 0,
        revenuePkr: 0,
      });
    }

    const ensureArea = (rawArea?: string) => {
      const clean = (rawArea || 'Unspecified').trim() || 'Unspecified';
      if (!areaMap.has(clean)) {
        areaMap.set(clean, {
          area: clean,
          zone: getKarachiZone(clean),
          visits: 0,
          leads: 0,
          registrations: 0,
          paidRegistrations: 0,
          revenuePkr: 0,
        });
      }
      return areaMap.get(clean)!;
    };

    for (const ev of filteredTraffic) {
      if (ev.city && ev.city.toLowerCase() !== 'karachi') continue;
      if (!ev.area) continue;
      if (ev.eventType === 'page_view') ensureArea(ev.area).visits += 1;
    }

    for (const lead of filteredLeads) {
      if (lead.city.toLowerCase() !== 'karachi') continue;
      ensureArea(lead.area).leads += 1;
    }

    for (const a of filteredArtists) {
      if (a.city.toLowerCase() !== 'karachi') continue;
      const row = ensureArea(a.area);
      row.registrations += 1;
      if (a.registrationFeeStatus === 'paid') row.paidRegistrations += 1;
      if (a.id && artistRevenueById.has(a.id)) {
        row.revenuePkr += artistRevenueById.get(a.id)!;
      } else if (a.registrationFeeStatus === 'paid' && a.registrationFeeAmount) {
        row.revenuePkr += a.registrationFeeAmount;
      }
    }

    const neighborhoodRows = Array.from(areaMap.values())
      .map((r) => ({
        ...r,
        conversionPct:
          r.visits > 0
            ? Math.round((r.registrations / r.visits) * 1000) / 10
            : r.leads > 0
              ? Math.round((r.registrations / r.leads) * 1000) / 10
              : 0,
      }))
      .sort((a, b) => b.registrations + b.leads - (a.registrations + a.leads));

    const zoneSpendMap = new Map<KarachiZone, number>();
    for (const ex of filteredExpenses) {
      if (!ex.area) continue;
      const z = getKarachiZone(ex.area);
      zoneSpendMap.set(z, (zoneSpendMap.get(z) || 0) + (ex.amountPkr || 0));
    }
    for (const c of campaigns) {
      if (!c.targetZone) continue;
      const z =
        c.targetZone in KARACHI_ZONE_AREAS
          ? (c.targetZone as KarachiZone)
          : getKarachiZone(c.targetZone);
      zoneSpendMap.set(z, (zoneSpendMap.get(z) || 0) + (c.spentPkr || 0));
    }

    const zonesList: KarachiZone[] = [
      'Karachi East',
      'Karachi Central',
      'Karachi South',
      'Karachi Korangi / Malir / West',
      'Other / Unspecified',
    ];
    const zoneRows: KarachiZoneSummaryRow[] = zonesList.map((zone) => {
      const items = neighborhoodRows.filter((n) => n.zone === zone);
      const visits = items.reduce((s, r) => s + r.visits, 0);
      const leadsCount = items.reduce((s, r) => s + r.leads, 0);
      const regs = items.reduce((s, r) => s + r.registrations, 0);
      const paid = items.reduce((s, r) => s + r.paidRegistrations, 0);
      const revenuePkr = items.reduce((s, r) => s + r.revenuePkr, 0);
      const spendPkr = zoneSpendMap.get(zone) || 0;
      const conversionPct =
        visits > 0
          ? Math.round((regs / visits) * 1000) / 10
          : leadsCount > 0
            ? Math.round((regs / leadsCount) * 1000) / 10
            : 0;
      return {
        zone,
        visits,
        leads: leadsCount,
        registrations: regs,
        paidRegistrations: paid,
        conversionPct,
        revenuePkr,
        spendPkr,
        netSurplusPkr: revenuePkr - spendPkr,
      };
    });

    return { karachiNeighborhoodRows: neighborhoodRows, karachiZoneRows: zoneRows };
  }, [filteredTraffic, filteredLeads, filteredArtists, filteredTransactions, filteredExpenses, campaigns]);

  // Campaign ROI Attribution Rows
  const campaignRows: CampaignPerformanceRow[] = useMemo(() => {
    const paidTxsByArtistId = new Map<string, number>();
    for (const tx of transactions) {
      if (tx.direction === 'inflow' && tx.status === 'completed' && tx.artistId) {
        paidTxsByArtistId.set(
          tx.artistId,
          (paidTxsByArtistId.get(tx.artistId) || 0) + (tx.amountPkr || 0)
        );
      }
    }

    return campaigns.map((c) => {
      const campSlug = (c.utmCampaign || '').toLowerCase();
      const matchedLeads = socialLeads.filter(
        (l) => (l.utmCampaign || '').toLowerCase() === campSlug
      );
      const matchedArtists = artists.filter(
        (a) => (a.utmCampaign || '').toLowerCase() === campSlug
      );
      const paidArtists = matchedArtists.filter((a) => a.registrationFeeStatus === 'paid');
      const rev = paidArtists.reduce((sum, a) => {
        if (a.id && paidTxsByArtistId.has(a.id)) return sum + paidTxsByArtistId.get(a.id)!;
        return sum + (a.registrationFeeAmount || 0);
      }, 0);

      const perf = computeCampaignPerformance({
        leadsCount: matchedLeads.length,
        registrationsCount: matchedArtists.length,
        paidRegistrationsCount: paidArtists.length,
        attributedRevenuePkr: rev,
        adSpendPkr: c.spentPkr || 0,
      });

      return {
        name: c.name,
        platform: c.platform,
        utmSource: c.utmSource,
        utmCampaign: c.utmCampaign,
        targetArea: c.targetZone || 'Karachi',
        budgetPkr: c.budgetPkr || 0,
        spendPkr: c.spentPkr || 0,
        leadsCount: matchedLeads.length,
        registrationsCount: matchedArtists.length,
        paidRegistrationsCount: paidArtists.length,
        attributedRevenuePkr: rev,
        cplPkr: perf.cplPkr,
        cpaPkr: perf.cpaPkr,
        roas: perf.roas,
        status: c.status,
      };
    });
  }, [campaigns, socialLeads, artists, transactions]);

  // Social Channels Summary (Never fabricate 0 when metric unavailable -> null -> N/A)
  const socialChannelSummaries = useMemo(() => {
    const platforms: { id: SocialPlatform; label: string }[] = [
      { id: 'instagram', label: 'Instagram Professional' },
      { id: 'facebook', label: 'Facebook Business Page' },
      { id: 'tiktok', label: 'TikTok Business' },
    ];

    const sumOptional = (
      rows: SocialDailyInsightRecord[],
      pick: (r: SocialDailyInsightRecord) => number | undefined
    ): number | null => {
      const valid = rows.map(pick).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
      if (valid.length === 0) return null;
      return valid.reduce((s, n) => s + n, 0);
    };

    const avgOptional = (
      rows: SocialDailyInsightRecord[],
      pick: (r: SocialDailyInsightRecord) => number | undefined
    ): number | null => {
      const valid = rows.map(pick).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
      if (valid.length === 0) return null;
      return Math.round((valid.reduce((s, n) => s + n, 0) / valid.length) * 10) / 10;
    };

    return platforms.map((p) => {
      const acc = socialAccounts.find((a) => a.platform === p.id) || null;
      const serverSession = serverSocialConfig?.connectedSessions?.[p.id];
      const platInsights = filteredInsights.filter((ins) => ins.platform === p.id);
      const latestFollower =
        platInsights.find((ins) => typeof ins.followers === 'number')?.followers ??
        (typeof acc?.followersCount === 'number' ? acc.followersCount : null);

      return {
        ...p,
        account: acc,
        status: serverSession?.connected
          ? ('connected' as const)
          : acc?.connectionStatus || ('pending_oauth' as const),
        handle: serverSession?.handle || acc?.handle || accEdits[p.id].handle,
        displayName: serverSession?.displayName || acc?.displayName || accEdits[p.id].displayName,
        followers: latestFollower,
        views: sumOptional(platInsights, (r) => r.views),
        reach: sumOptional(platInsights, (r) => r.reach),
        impressions: sumOptional(platInsights, (r) => r.impressions),
        engagements: sumOptional(platInsights, (r) => r.engagements),
        profileVisits: sumOptional(platInsights, (r) => r.profileVisits),
        linkClicks: sumOptional(platInsights, (r) => r.linkClicks),
        organicSharePct: avgOptional(platInsights, (r) => r.organicSharePct),
        paidSharePct: avgOptional(platInsights, (r) => r.paidSharePct),
      };
    });
  }, [socialAccounts, serverSocialConfig, filteredInsights, accEdits]);

  const combinedSocialTotals = useMemo(() => {
    const sumField = (pick: (c: (typeof socialChannelSummaries)[number]) => number | null): number | null => {
      const vals = socialChannelSummaries
        .map(pick)
        .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
      if (vals.length === 0) return null;
      return vals.reduce((s, n) => s + n, 0);
    };
    return {
      followers: sumField((c) => c.followers),
      views: sumField((c) => c.views),
      reach: sumField((c) => c.reach),
      impressions: sumField((c) => c.impressions),
      engagements: sumField((c) => c.engagements),
    };
  }, [socialChannelSummaries]);

  const dropOffDiagnostics = useMemo(() => {
    const items: string[] = [];
    if (funnelSummary.pageViews === 0) {
      items.push(
        'No website traffic events recorded yet for this window. Share UTM campaign links across Instagram, Facebook & TikTok bios to begin live attribution.'
      );
    } else if (funnelSummary.visitToRegPct < 5) {
      items.push(
        `Visitor -> Registration conversion is ${funnelSummary.visitToRegPct}%. Consider testing direct landing to #register with Karachi audition deadlines.`
      );
    }
    if (funnelSummary.registrationCompleted > 0 && funnelSummary.regToPaidPct < 50) {
      items.push(
        `${funnelSummary.registrationCompleted - funnelSummary.paidRegistrations} registered artists have pending fees (${funnelSummary.regToPaidPct}% paid). Follow up opt-in WhatsApp leads with office hours.`
      );
    }
    if (socialLeads.filter((l) => l.status === 'New' || l.status === 'Follow-up').length > 0) {
      const openCount = socialLeads.filter(
        (l) => l.status === 'New' || l.status === 'Follow-up'
      ).length;
      items.push(
        `${openCount} social/CRM leads are awaiting follow-up in the Lead Pipeline.`
      );
    }
    if (items.length === 0) {
      items.push('Funnel conversion rates and follow-up queues are healthy for this window.');
    }
    return items;
  }, [funnelSummary, socialLeads]);

  // Export Builder
  function buildExportPayload(): GrowthReportExportPayload {
    return {
      settings,
      dateRangeLabel,
      funnel: funnelSummary,
      zoneRows: karachiZoneRows,
      neighborhoodRows: karachiNeighborhoodRows,
      campaigns: campaignRows,
      revenue: revenueSummary,
      leads: filteredLeads,
      expenses: filteredExpenses,
      accounts: socialAccounts,
      insights: filteredInsights,
      contents: socialContents,
      messages: socialMessages,
      recommendations: aiRecs,
    };
  }

  // --- Mutations ---
  async function handleAddLead(e: FormEvent) {
    e.preventDefault();
    if (!canWriteOperations) return;
    setLeadError(null);
    const cleanName = safeTruncate(leadName, 120);
    const cleanPhone = safeTruncate(leadPhone, 24);
    if (cleanName.length < 2 || cleanPhone.replace(/\D/g, '').length < 7) {
      setLeadError('Enter full name and valid phone/WhatsApp number.');
      return;
    }

    if (
      isDuplicateLeadPhone(
        cleanPhone,
        socialLeads.map((l) => l.phone)
      )
    ) {
      setLeadError(
        `Duplicate Lead Blocked: A lead with phone ${cleanPhone} already exists in the CRM pipeline.`
      );
      return;
    }

    try {
      await addDoc(collection(db, 'social_leads'), {
        fullName: cleanName,
        phone: cleanPhone,
        whatsappOptIn: leadWhatsappOptIn,
        platform: safeTruncate(leadPlatform, 40),
        utmSource: safeTruncate(leadUtmSource || leadPlatform.toLowerCase(), 80),
        ...(leadUtmCampaign.trim() ? { utmCampaign: safeTruncate(leadUtmCampaign, 120) } : {}),
        city: safeTruncate(leadCity, 80),
        area: safeTruncate(leadArea, 80),
        category: safeTruncate(leadCategory, 80),
        status: 'New' as GrowthLeadStatus,
        ...(leadFollowUpDate ? { followUpDate: leadFollowUpDate } : {}),
        ...(leadNotes.trim() ? { notes: safeTruncate(leadNotes, 600) } : {}),
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setLeadName('');
      setLeadPhone('');
      setLeadNotes('');
      onNotifyBanner(`Added lead ${cleanName} (${leadArea || leadCity}) to Growth CRM.`);
      await loadCenterData();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'social_leads');
    }
  }

  async function handleUpdateLeadStatus(lead: SocialLeadRecord, nextStatus: GrowthLeadStatus) {
    if (!canWriteOperations || !lead.id) return;
    try {
      await updateDoc(doc(db, 'social_leads', lead.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      onNotifyBanner(`Updated lead ${lead.fullName} to ${nextStatus}.`);
      await loadCenterData();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `social_leads/${lead.id}`);
    }
  }

  async function handleAssignLeadStaff(lead: SocialLeadRecord, staffUid: string) {
    if (!canWriteOperations || !lead.id) return;
    const staff = staffList.find((s) => s.uid === staffUid);
    try {
      await updateDoc(doc(db, 'social_leads', lead.id), {
        assignedStaffUid: staff ? staff.uid : '',
        assignedStaffName: staff ? safeTruncate(staff.displayName, 120) : '',
        updatedAt: serverTimestamp(),
      });
      await loadCenterData();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `social_leads/${lead.id}`);
    }
  }

  async function handleCreateCampaign(e: FormEvent) {
    e.preventDefault();
    if (!canWriteOperations) return;
    const cleanName = safeTruncate(campName, 140);
    const cleanTag = safeTruncate(
      campTag.trim() || cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '_'),
      120
    );
    if (cleanName.length < 2 || !cleanTag) return;

    try {
      await addDoc(collection(db, 'social_campaigns'), {
        name: cleanName,
        platform: campPlatform,
        utmSource: safeTruncate(campSource || campPlatform.toLowerCase(), 80),
        utmCampaign: cleanTag,
        targetZone: safeTruncate(campZone, 80),
        budgetPkr: Math.max(0, Math.round(Number(campBudget) || 0)),
        spentPkr: Math.max(0, Math.round(Number(campSpent) || 0)),
        startDate: campStart || toIsoDateKey(new Date()),
        status: 'active',
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setCampName('');
      setCampTag('');
      onNotifyBanner(`Campaign "${cleanName}" created with UTM tag "${cleanTag}".`);
      await loadCenterData();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'social_campaigns');
    }
  }

  async function handleAddExpense(e: FormEvent) {
    e.preventDefault();
    if (!canWriteOperations) return;
    const cleanTitle = safeTruncate(expTitle, 140);
    const amt = Math.max(0, Math.round(Number(expAmount) || 0));
    if (cleanTitle.length < 2 || amt <= 0) return;

    try {
      await addDoc(collection(db, 'marketing_expenses'), {
        title: cleanTitle,
        category: expCategory,
        platform: safeTruncate(expPlatform, 40),
        area: safeTruncate(expArea, 80),
        amountPkr: amt,
        expenseDate: expDate || toIsoDateKey(new Date()),
        ...(expNotes.trim() ? { notes: safeTruncate(expNotes, 400) } : {}),
        recordedBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setExpTitle('');
      setExpNotes('');
      onNotifyBanner(`Recorded marketing expense "${cleanTitle}" (${formatPkr(amt)}).`);
      await loadCenterData();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'marketing_expenses');
    }
  }

  async function handleSaveSocialChannelPending(platform: SocialPlatform) {
    if (!canWriteOperations) return;
    const edit = accEdits[platform];
    try {
      const existing = socialAccounts.find((a) => a.platform === platform);
      await setDoc(
        doc(db, 'social_accounts', platform),
        {
          platform,
          handle: safeTruncate(edit.handle || `@bkta_${platform}`, 120),
          displayName: safeTruncate(edit.displayName || `BKTA ${platform}`, 120),
          accountUrl: safeTruncate(edit.accountUrl, 240),
          connectionStatus:
            existing?.connectionStatus === 'connected' ? 'connected' : 'pending_oauth',
          permissionsScope:
            existing?.permissionsScope || 'Pending OAuth 2.0 Token / Verified Handle Saved',
          connectedBy: user.uid,
          createdAt: existing?.createdAt || serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      setSocialNotice(`Saved ${platform.toUpperCase()} channel profile cleanly.`);
      await loadCenterData();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `social_accounts/${platform}`);
    }
  }

  async function handleConnectSocialOAuth(platform: SocialPlatform) {
    setSocialNotice(null);
    try {
      const idToken = await user.getIdToken();
      const resp = await fetch(`/api/social/oauth/${platform}/url`, {
        headers: { Authorization: `Bearer ${idToken}` },
        credentials: 'include',
      });
      const data = (await resp.json()) as {
        configured?: boolean;
        url?: string;
        redirectUri?: string;
        message?: string;
        error?: string;
      };
      if (!resp.ok) {
        setSocialNotice(data.error || `Unable to start ${platform} OAuth flow.`);
        return;
      }
      if (!data.configured || !data.url) {
        setSocialNotice(
          `${data.message || 'OAuth secrets pending.'} Redirect URI configured for console: ${data.redirectUri || `${window.location.origin}/auth/social/callback`}`
        );
        return;
      }

      const w = 620;
      const h = 700;
      const left = window.screenX + Math.round((window.outerWidth - w) / 2);
      const top = window.screenY + Math.round((window.outerHeight - h) / 2);
      const popup = window.open(
        data.url,
        `bkta_oauth_${platform}`,
        `width=${w},height=${h},left=${left},top=${top},popup=yes`
      );
      if (!popup) {
        setSocialNotice('Popup blocked by browser. Allow popups for BKTA Portal to sign in.');
        return;
      }
      oauthPopupRef.current = popup;
      const timer = window.setInterval(() => {
        if (popup.closed) {
          window.clearInterval(timer);
          void loadCenterData();
        }
      }, 600);
    } catch (err) {
      setSocialNotice(err instanceof Error ? err.message : 'OAuth connection error.');
    }
  }

  async function handleDisconnectSocial(platform: SocialPlatform) {
    if (!canWriteOperations) return;
    try {
      const idToken = await user.getIdToken();
      await fetch('/api/social/disconnect', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        credentials: 'include',
        body: JSON.stringify({ platform }),
      });

      const existing = socialAccounts.find((a) => a.platform === platform);
      if (existing) {
        await updateDoc(doc(db, 'social_accounts', platform), {
          connectionStatus: 'disconnected',
          updatedAt: serverTimestamp(),
        });
      }
      await addDoc(collection(db, 'social_sync_logs'), {
        platform,
        status: 'pending_oauth',
        message: `Disconnected ${platform.toUpperCase()} OAuth session.`,
        triggeredBy: user.uid,
        triggeredAtLabel: new Date().toLocaleString('en-PK'),
        createdAt: serverTimestamp(),
      });
      setSocialNotice(`Disconnected ${platform.toUpperCase()} OAuth session.`);
      await loadCenterData();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `social_accounts/${platform}`);
    }
  }

  async function handleSyncSocialAll() {
    setSyncBusy(true);
    setSocialNotice(null);
    try {
      const idToken = await user.getIdToken();
      const results: string[] = [];
      for (const plat of ['instagram', 'facebook', 'tiktok'] as const) {
        const resp = await fetch('/api/social/sync', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          credentials: 'include',
          body: JSON.stringify({ platform: plat }),
        });
        const data = (await resp.json()) as {
          synced?: boolean;
          status?: 'success' | 'pending_oauth' | 'error';
          followersCount?: number;
          handle?: string;
          message?: string;
          error?: string;
        };
        const logStatus: 'success' | 'pending_oauth' | 'error' =
          data.status === 'success'
            ? 'success'
            : data.status === 'pending_oauth'
              ? 'pending_oauth'
              : 'error';
        const msg = data.message || data.error || `${plat} status checked.`;
        results.push(`${plat.toUpperCase()}: ${logStatus}`);

        if (canWriteOperations) {
          await addDoc(collection(db, 'social_sync_logs'), {
            platform: plat,
            status: logStatus,
            message: safeTruncate(msg, 400),
            triggeredBy: user.uid,
            triggeredAtLabel: new Date().toLocaleString('en-PK'),
            createdAt: serverTimestamp(),
          });
          if (data.synced && typeof data.followersCount === 'number') {
            await setDoc(
              doc(db, 'social_accounts', plat),
              {
                platform: plat,
                handle: safeTruncate(data.handle || accEdits[plat].handle, 120),
                displayName: safeTruncate(accEdits[plat].displayName, 120),
                connectionStatus: 'connected',
                followersCount: data.followersCount,
                lastSyncedAtLabel: new Date().toLocaleString('en-PK'),
                connectedBy: user.uid,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              },
              { merge: true }
            );
          }
        }
      }
      setSocialNotice(`Social Sync Check Completed -> ${results.join(' | ')}`);
      await loadCenterData();
    } catch (err) {
      setSocialNotice(err instanceof Error ? err.message : 'Unable to sync social channels.');
    } finally {
      setSyncBusy(false);
    }
  }

  async function handleSaveSocialInsight(e: FormEvent) {
    e.preventDefault();
    if (!canWriteOperations || !insDateKey) return;
    const optNum = (v: string): number | undefined => {
      const clean = v.trim();
      if (!clean) return undefined;
      const n = Number(clean);
      return Number.isFinite(n) && n >= 0 ? Math.round(n) : undefined;
    };
    const docId = `${insPlatform}_${insDateKey}`;
    const orgPct = optNum(insOrganicPct);
    const paidPct = orgPct !== undefined && orgPct <= 100 ? 100 - orgPct : undefined;

    try {
      await setDoc(doc(db, 'social_daily_insights', docId), {
        platform: insPlatform,
        dateKey: insDateKey,
        ...(optNum(insFollowers) !== undefined ? { followers: optNum(insFollowers) } : {}),
        ...(optNum(insViews) !== undefined ? { views: optNum(insViews) } : {}),
        ...(optNum(insReach) !== undefined ? { reach: optNum(insReach) } : {}),
        ...(optNum(insImpressions) !== undefined ? { impressions: optNum(insImpressions) } : {}),
        ...(optNum(insEngagements) !== undefined ? { engagements: optNum(insEngagements) } : {}),
        ...(optNum(insProfileVisits) !== undefined
          ? { profileVisits: optNum(insProfileVisits) }
          : {}),
        ...(optNum(insLinkClicks) !== undefined ? { linkClicks: optNum(insLinkClicks) } : {}),
        ...(orgPct !== undefined && orgPct <= 100 ? { organicSharePct: orgPct } : {}),
        ...(paidPct !== undefined ? { paidSharePct: paidPct } : {}),
        ...(insTopTitle.trim() ? { topContentTitle: safeTruncate(insTopTitle, 160) } : {}),
        sourceMode: 'manual_verified',
        recordedBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setInsTopTitle('');
      onNotifyBanner(
        `Saved Business Suite / Studio verified insight for ${insPlatform.toUpperCase()} (${insDateKey}).`
      );
      await loadCenterData();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `social_daily_insights/${docId}`);
    }
  }

  async function handleGenerateAiCopy() {
    setAiCopyBusy(true);
    setAiCopyError(null);
    try {
      const idToken = await user.getIdToken();
      const resp = await fetch('/api/growth/ai-content', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          platform: cntPlatform,
          topic: cntTitle.trim() || 'Karachi TV Drama & Commercial Talent Auditions',
          targetZone: 'Karachi (Gulshan-e-Iqbal, Clifton, DHA, North Nazimabad)',
          tone: 'Confident, Trustworthy & Welcoming',
        }),
      });
      const data = (await resp.json()) as {
        hook?: string;
        caption?: string;
        hashtags?: string;
        adCopyVariantA?: string;
        adCopyVariantB?: string;
        suggestedAudience?: string;
        error?: string;
      };
      if (!resp.ok) {
        setAiCopyError(data.error || `AI Content request failed (${resp.status}).`);
        return;
      }
      if (data.caption) setCntCaption(data.caption);
      if (data.hashtags) setCntHashtags(data.hashtags);
      setAiCopyVariants({
        hook: data.hook,
        adCopyVariantA: data.adCopyVariantA,
        adCopyVariantB: data.adCopyVariantB,
        suggestedAudience: data.suggestedAudience,
      });
    } catch (err) {
      setAiCopyError(err instanceof Error ? err.message : 'Unable to generate AI social copy.');
    } finally {
      setAiCopyBusy(false);
    }
  }

  async function handleCreateContentPlan(e: FormEvent) {
    e.preventDefault();
    if (!canWriteOperations || cntTitle.trim().length < 2) return;
    try {
      await addDoc(collection(db, 'social_content'), {
        title: safeTruncate(cntTitle, 160),
        platform: cntPlatform,
        format: cntFormat,
        ...(cntCaption.trim() ? { caption: safeTruncate(cntCaption, 1500) } : {}),
        ...(cntHashtags.trim() ? { hashtags: safeTruncate(cntHashtags, 500) } : {}),
        ...(cntScheduled ? { scheduledFor: cntScheduled } : {}),
        status: 'scheduled',
        ...(cntMediaNote.trim() ? { mediaNote: safeTruncate(cntMediaNote, 300) } : {}),
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setCntTitle('');
      setCntCaption('');
      setCntHashtags('');
      setCntMediaNote('');
      onNotifyBanner('Added post to Social Content Planner.');
      await loadCenterData();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'social_content');
    }
  }

  async function handleUpdateContentStatus(
    item: SocialContentRecord,
    nextStatus: SocialContentRecord['status']
  ) {
    if (!canWriteOperations || !item.id) return;
    try {
      await updateDoc(doc(db, 'social_content', item.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      await loadCenterData();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `social_content/${item.id}`);
    }
  }

  async function handleAddInboxMessage(e: FormEvent) {
    e.preventDefault();
    if (!canWriteOperations || !msgHandle.trim() || !msgBody.trim()) return;
    try {
      await addDoc(collection(db, 'social_messages'), {
        platform: msgPlatform,
        messageType: msgType,
        senderHandle: safeTruncate(msgHandle, 120),
        ...(msgPhone.trim() ? { senderPhone: safeTruncate(msgPhone, 24) } : {}),
        ...(msgArea.trim() ? { area: safeTruncate(msgArea, 80) } : {}),
        body: safeTruncate(msgBody, 1000),
        replyStatus: 'open',
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setMsgHandle('');
      setMsgPhone('');
      setMsgBody('');
      onNotifyBanner('Logged enquiry into Unified Social Inbox.');
      await loadCenterData();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'social_messages');
    }
  }

  async function handleConvertMessageToLead(msg: SocialMessageRecord) {
    if (!canWriteOperations || !msg.id) return;
    const phone = msg.senderPhone?.trim() || 'Not provided';
    if (
      phone !== 'Not provided' &&
      isDuplicateLeadPhone(
        phone,
        socialLeads.map((l) => l.phone)
      )
    ) {
      onNotifyBanner(`Phone ${phone} already exists in Lead CRM — linking skipped to prevent duplicate.`);
      return;
    }

    try {
      const leadDoc = await addDoc(collection(db, 'social_leads'), {
        fullName: safeTruncate(msg.senderHandle, 120),
        phone: safeTruncate(phone.length >= 7 ? phone : '03000000000', 24),
        whatsappOptIn: Boolean(msg.senderPhone && msg.senderPhone.trim().length >= 7),
        platform: msg.platform,
        utmSource: msg.platform,
        city: 'Karachi',
        area: safeTruncate(msg.area || 'Gulshan-e-Iqbal', 80),
        category: 'Actor / Actress',
        status: 'New' as GrowthLeadStatus,
        notes: safeTruncate(`Converted from ${msg.platform} ${msg.messageType}: ${msg.body}`, 600),
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await updateDoc(doc(db, 'social_messages', msg.id), {
        replyStatus: 'converted_lead',
        convertedLeadId: leadDoc.id,
        updatedAt: serverTimestamp(),
      });
      onNotifyBanner(`Converted ${msg.senderHandle} into CRM Lead (${leadDoc.id}).`);
      await loadCenterData();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'social_leads');
    }
  }

  async function handleGenerateAiAdvisor() {
    setAiAdvisorBusy(true);
    setAiAdvisorError(null);
    try {
      const idToken = await user.getIdToken();
      const resp = await fetch('/api/growth/ai-advisor', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          horizon: aiHorizon,
          dateRange: dateRangeLabel,
          metricsSummary: {
            funnel: funnelSummary,
            revenue: revenueSummary,
            topSources: sourceBreakdown.slice(0, 6),
            karachiZones: karachiZoneRows,
            campaignsCount: campaignRows.length,
            openLeads: socialLeads.filter((l) => l.status === 'New' || l.status === 'Follow-up').length,
          },
        }),
      });
      const data = (await resp.json()) as {
        executiveSummary?: string;
        recommendations?: Array<{
          title?: string;
          summary?: string;
          evidenceMetrics?: string;
          confidence?: string;
          expectedOutcome?: string;
        }>;
        error?: string;
      };
      if (!resp.ok) {
        setAiAdvisorError(data.error || `AI Growth Advisor returned HTTP ${resp.status}.`);
        return;
      }

      setAiExecutiveSummary(data.executiveSummary || null);
      const recs = data.recommendations || [];
      for (const rec of recs.slice(0, 5)) {
        const conf =
          rec.confidence === 'high' || rec.confidence === 'low' ? rec.confidence : 'medium';
        await addDoc(collection(db, 'ai_recommendations'), {
          horizon: aiHorizon,
          title: safeTruncate(rec.title || 'Growth Action', 180),
          summary: safeTruncate(rec.summary || '', 1500),
          evidenceMetrics: safeTruncate(rec.evidenceMetrics || 'Observed funnel metrics', 600),
          dateRange: safeTruncate(dateRangeLabel, 80),
          confidence: conf,
          expectedOutcome: safeTruncate(rec.expectedOutcome || '', 400),
          status: 'pending_review',
          createdBy: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      onNotifyBanner(`Generated ${recs.length} AI Growth recommendation(s) for review.`);
      await loadCenterData();
    } catch (err) {
      setAiAdvisorError(err instanceof Error ? err.message : 'AI Growth Advisor error.');
    } finally {
      setAiAdvisorBusy(false);
    }
  }

  async function handleReviewAiRec(
    rec: AiRecommendationRecord,
    nextStatus: AiRecommendationRecord['status']
  ) {
    if (!canWriteOperations || !rec.id) return;
    try {
      await updateDoc(doc(db, 'ai_recommendations', rec.id), {
        status: nextStatus,
        reviewedBy: safeTruncate(user.email || user.uid, 180),
        updatedAt: serverTimestamp(),
      });
      await loadCenterData();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `ai_recommendations/${rec.id}`);
    }
  }

  async function handleAddCompetitor(e: FormEvent) {
    e.preventDefault();
    if (!canWriteOperations || compName.trim().length < 2) return;
    try {
      await addDoc(collection(db, 'competitor_watch'), {
        competitorName: safeTruncate(compName, 140),
        primaryChannel: safeTruncate(compChannel, 60),
        ...(compFollowers.trim() ? { estimatedFollowers: safeTruncate(compFollowers, 40) } : {}),
        ...(compNote.trim() ? { positioningNote: safeTruncate(compNote, 500) } : {}),
        lastReviewedDate: toIsoDateKey(new Date()),
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setCompName('');
      setCompFollowers('');
      setCompNote('');
      onNotifyBanner('Added public competitor benchmark note.');
      await loadCenterData();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'competitor_watch');
    }
  }

  async function handleDeleteCompetitor(id: string) {
    if (!canDeleteRecords) return;
    try {
      await deleteDoc(doc(db, 'competitor_watch', id));
      await loadCenterData();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `competitor_watch/${id}`);
    }
  }

  const generatedUtmLink = useMemo(() => {
    const origin = getPublicShareOrigin();
    const src = encodeURIComponent(utmGenSource.trim() || 'instagram');
    const camp = encodeURIComponent(utmGenCampaign.trim() || 'karachi_auditions');
    return `${origin}/#register?utm_source=${src}&utm_campaign=${camp}`;
  }, [utmGenSource, utmGenCampaign]);

  const displayedLeads = useMemo(() => {
    const q = leadSearch.trim().toLowerCase();
    return filteredLeads.filter((l) => {
      if (leadStatusFilter !== 'ALL' && l.status !== leadStatusFilter) return false;
      if (!q) return true;
      return (
        l.fullName.toLowerCase().includes(q) ||
        l.phone.toLowerCase().includes(q) ||
        (l.area || '').toLowerCase().includes(q) ||
        l.platform.toLowerCase().includes(q)
      );
    });
  }, [filteredLeads, leadStatusFilter, leadSearch]);

  const subTabs: { id: CenterSubTab; label: string }[] = [
    { id: 'overview', label: 'Traffic & Funnel' },
    { id: 'karachi', label: 'Karachi Zones' },
    { id: 'leads', label: `Leads CRM (${filteredLeads.length})` },
    { id: 'campaigns_revenue', label: 'Campaigns & Profit' },
    { id: 'social', label: 'Social Channels (IG/FB/TT)' },
    { id: 'planner_inbox', label: `Planner & Inbox (${socialMessages.filter((m) => m.replyStatus === 'open').length})` },
    { id: 'ai_market', label: 'AI Growth & Market' },
  ];

  return (
    <div className="space-y-6">
      {/* Global Control Bar: Date Filters, Live Social Sync, Branded PDF/Excel/CSV Export */}
      <div className="bkta-glass border border-[#D4AF37]/35 p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[#D4AF37]/20 pb-4">
          <div className="space-y-1">
            <p className="text-[11px] uppercase tracking-[0.2em] text-[#D4AF37] font-semibold flex items-center gap-1.5">
              <TrendingUp className="w-3.5 h-3.5" /> Executive Decision &amp; Marketing Intelligence
            </p>
            <h3 className="font-display text-2xl sm:text-3xl font-bold text-[#F3E5AB]">
              BKTA Growth Intelligence &amp; Social Media Center
            </h3>
            <p className="text-xs text-[#A8A6B3]">
              Active Window: <span className="text-[#F7F3E8] font-mono">{dateRangeLabel}</span> ·
              Instagram, Facebook, TikTok &amp; Karachi Zone Funnel Attribution
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={syncBusy}
              onClick={() => void handleSyncSocialAll()}
              className="min-h-[38px] border border-[#D4AF37]/45 bg-[#070709] text-xs text-[#F3E5AB] px-3 py-1.5 inline-flex items-center gap-1.5 cursor-pointer hover:border-[#D4AF37] disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncBusy ? 'animate-spin' : ''}`} />
              {syncBusy ? 'Checking APIs...' : 'Sync Social Data'}
            </button>
            <button
              type="button"
              onClick={() => exportGrowthReportPdf(buildExportPayload())}
              className="min-h-[38px] bkta-gold-gradient text-[#070709] font-bold text-xs px-3 py-1.5 inline-flex items-center gap-1.5 cursor-pointer hover:brightness-110 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" /> Export PDF
            </button>
            <button
              type="button"
              onClick={() => exportGrowthWorkbook(buildExportPayload(), 'xlsx')}
              className="min-h-[38px] border border-[#D4AF37]/45 bg-[#111116] text-xs text-[#F3E5AB] px-3 py-1.5 inline-flex items-center gap-1.5 cursor-pointer hover:border-[#D4AF37] whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" /> Excel (.xlsx)
            </button>
            <button
              type="button"
              onClick={() => exportGrowthWorkbook(buildExportPayload(), 'csv')}
              className="min-h-[38px] border border-[#D4AF37]/30 bg-[#111116] text-xs text-[#A8A6B3] px-3 py-1.5 inline-flex items-center gap-1.5 cursor-pointer hover:text-[#F7F3E8] whitespace-nowrap"
            >
              CSV
            </button>
          </div>
        </div>

        {/* Date Filter Strip + Internal Navigation */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-[11px] uppercase tracking-wider text-[#A8A6B3] mr-1 flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5 text-[#D4AF37]" /> Period:
            </span>
            {(
              [
                ['today', 'Today'],
                ['yesterday', 'Yesterday'],
                ['7d', 'Last 7d'],
                ['30d', 'Last 30d'],
                ['90d', 'Last 90d'],
                ['custom', 'Custom'],
              ] as [DateRangePreset, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setDatePreset(id)}
                className={`px-2.5 py-1.5 border text-xs cursor-pointer whitespace-nowrap ${
                  datePreset === id
                    ? 'border-[#D4AF37] bg-[#D4AF37]/20 text-[#F3E5AB] font-semibold'
                    : 'border-[#D4AF37]/20 bg-[#070709] text-[#A8A6B3] hover:text-[#F7F3E8]'
                }`}
              >
                {label}
              </button>
            ))}
            {datePreset === 'custom' && (
              <div className="flex items-center gap-1.5 ml-1">
                <input
                  type="date"
                  value={customStartDate}
                  onChange={(e) => setCustomStartDate(e.target.value)}
                  className="bg-[#070709] border border-[#D4AF37]/30 px-2 py-1 text-xs text-[#F7F3E8]"
                />
                <span className="text-[#A8A6B3]">to</span>
                <input
                  type="date"
                  value={customEndDate}
                  onChange={(e) => setCustomEndDate(e.target.value)}
                  className="bg-[#070709] border border-[#D4AF37]/30 px-2 py-1 text-xs text-[#F7F3E8]"
                />
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => void loadCenterData()}
            className="text-xs text-[#D4AF37] hover:underline cursor-pointer self-start md:self-auto"
          >
            {loading ? 'Refreshing metrics...' : 'Reload Metrics'}
          </button>
        </div>

        <div className="flex overflow-x-auto sm:flex-wrap gap-2 pt-1">
          {subTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`min-h-[38px] px-3 py-1.5 text-xs font-semibold border whitespace-nowrap shrink-0 cursor-pointer ${
                subTab === t.id
                  ? 'bkta-gold-gradient text-[#070709] border-[#D4AF37] font-bold'
                  : 'bg-[#070709] text-[#A8A6B3] border-[#D4AF37]/25 hover:border-[#D4AF37] hover:text-[#F7F3E8]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {socialNotice && (
        <div className="border border-[#D4AF37]/60 bg-[#D4AF37]/10 px-4 py-3 text-xs text-[#F3E5AB] flex items-center justify-between gap-2">
          <span>{socialNotice}</span>
          <button
            type="button"
            onClick={() => setSocialNotice(null)}
            className="underline cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* SUB-TAB 1: TRAFFIC & CONVERSION FUNNEL */}
      {subTab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            {[
              ['Website Page Views', funnelSummary.pageViews.toLocaleString('en-PK'), 'Aggregate session views'],
              ['Reg Started', funnelSummary.registrationStarted.toLocaleString('en-PK'), 'Checkout form initiated'],
              ['Reg Completed', funnelSummary.registrationCompleted.toLocaleString('en-PK'), `${funnelSummary.visitToRegPct}% of visits`],
              ['Paid Registrations', funnelSummary.paidRegistrations.toLocaleString('en-PK'), `${funnelSummary.regToPaidPct}% of registrations`],
              ['Confirmed Net Profit', formatPkr(revenueSummary.netProfitPkr), `Gross: ${formatPkr(revenueSummary.totalGrossInflowPkr)}`],
            ].map(([label, val, note]) => (
              <div
                key={label}
                className="bkta-glass border border-[#D4AF37]/30 p-4 space-y-1"
              >
                <div className="text-[11px] uppercase tracking-wider text-[#A8A6B3]">{label}</div>
                <div className="font-mono text-xl sm:text-2xl font-bold text-[#F3E5AB] tabular-nums">
                  {val}
                </div>
                <div className="text-[11px] text-[#A8A6B3]">{note}</div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Source / UTM Breakdown */}
            <div className="lg:col-span-2 bkta-glass border border-[#D4AF37]/25 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="font-display text-xl font-bold text-[#F7F3E8] flex items-center gap-2">
                  <Globe className="w-4 h-4 text-[#D4AF37]" /> Traffic Source &amp; UTM Conversion Breakdown
                </h4>
                <span className="font-mono text-xs text-[#A8A6B3]">
                  WhatsApp Clicks: {funnelSummary.whatsappClicks}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="border-b border-[#D4AF37]/25 text-[#D4AF37] uppercase text-[10px]">
                    <tr>
                      <th className="py-2 pr-3">Source</th>
                      <th className="py-2 px-2 text-right">Page Views</th>
                      <th className="py-2 px-2 text-right">Started</th>
                      <th className="py-2 px-2 text-right">Registered</th>
                      <th className="py-2 px-2 text-right">Paid</th>
                      <th className="py-2 pl-2 text-right">WhatsApp</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#D4AF37]/10">
                    {sourceBreakdown.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-4 text-center text-[#A8A6B3]">
                          No tracked events recorded in this date window yet.
                        </td>
                      </tr>
                    ) : (
                      sourceBreakdown.map((row) => (
                        <tr key={row.source}>
                          <td className="py-2 pr-3 font-mono font-semibold text-[#F7F3E8]">
                            {row.source}
                          </td>
                          <td className="py-2 px-2 text-right font-mono tabular-nums">{row.views}</td>
                          <td className="py-2 px-2 text-right font-mono tabular-nums">{row.started}</td>
                          <td className="py-2 px-2 text-right font-mono tabular-nums text-[#F3E5AB]">
                            {row.regs}
                          </td>
                          <td className="py-2 px-2 text-right font-mono tabular-nums text-emerald-400">
                            {row.paid}
                          </td>
                          <td className="py-2 pl-2 text-right font-mono tabular-nums">{row.whatsapp}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Automatic Drop-off Diagnostics */}
            <div className="bkta-glass border border-[#D4AF37]/25 p-5 space-y-3">
              <h4 className="font-display text-xl font-bold text-[#F7F3E8] flex items-center gap-2">
                <Activity className="w-4 h-4 text-[#D4AF37]" /> Funnel Drop-Off Diagnostics
              </h4>
              <ul className="space-y-2.5 text-xs text-[#F7F3E8]/90">
                {dropOffDiagnostics.map((msg, i) => (
                  <li
                    key={i}
                    className="bg-[#070709] border border-[#D4AF37]/20 p-3 leading-relaxed"
                  >
                    {msg}
                  </li>
                ))}
              </ul>
              <div className="pt-2 border-t border-[#D4AF37]/15 text-[11px] text-[#A8A6B3]">
                Privacy: Traffic telemetry tracks aggregate UTM &amp; page events only (no CNIC, mobile, or PII stored in traffic logs).
              </div>
            </div>
          </div>

          {/* Karachi Quick Zone Snapshot */}
          <div className="bkta-glass border border-[#D4AF37]/25 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="font-display text-xl font-bold text-[#F7F3E8] flex items-center gap-2">
                <MapPin className="w-4 h-4 text-[#D4AF37]" /> Karachi Audience Zone Snapshot
              </h4>
              <button
                type="button"
                onClick={() => setSubTab('karachi')}
                className="text-xs text-[#D4AF37] hover:underline cursor-pointer"
              >
                Open Full Karachi Neighborhood Heatmap →
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {karachiZoneRows.slice(0, 4).map((z) => (
                <div
                  key={z.zone}
                  className="bg-[#070709] border border-[#D4AF37]/25 p-3.5 space-y-1 text-xs"
                >
                  <div className="font-semibold text-[#F3E5AB]">{z.zone}</div>
                  <div className="font-mono text-lg font-bold text-[#F7F3E8] tabular-nums">
                    {z.registrations} Regs · {z.leads} Leads
                  </div>
                  <div className="text-[11px] text-[#A8A6B3] flex justify-between">
                    <span>Paid: {z.paidRegistrations}</span>
                    <span className="text-emerald-400 font-mono">{formatPkr(z.revenuePkr)}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB 2: KARACHI AUDIENCE & NEIGHBORHOOD INTELLIGENCE */}
      {subTab === 'karachi' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {karachiZoneRows.slice(0, 4).map((z) => (
              <div
                key={z.zone}
                className="bkta-glass border border-[#D4AF37]/30 p-4 space-y-2 text-xs"
              >
                <div className="text-[11px] uppercase tracking-wider text-[#D4AF37] font-semibold">
                  {z.zone}
                </div>
                <div className="font-mono text-2xl font-bold text-[#F3E5AB] tabular-nums">
                  {formatPkr(z.revenuePkr)}
                </div>
                <div className="grid grid-cols-2 gap-1 text-[11px] text-[#A8A6B3] pt-1 border-t border-[#D4AF37]/15">
                  <span>Visits: {z.visits}</span>
                  <span>Leads: {z.leads}</span>
                  <span>Registered: {z.registrations}</span>
                  <span>Paid: {z.paidRegistrations}</span>
                  <span>Conv: {z.conversionPct}%</span>
                  <span>Spend: {formatPkr(z.spendPkr)}</span>
                </div>
              </div>
            ))}
          </div>

          <div className="bkta-glass border border-[#D4AF37]/25 p-5 space-y-3">
            <h4 className="font-display text-xl font-bold text-[#F7F3E8]">
              Karachi Neighborhood Performance Matrix
            </h4>
            <p className="text-xs text-[#A8A6B3]">
              Ranks every Karachi locality by talent discovery leads, completed registrations, conversion rate, and confirmed revenue.
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="border-b border-[#D4AF37]/25 text-[#D4AF37] uppercase text-[10px]">
                  <tr>
                    <th className="py-2 pr-3">Neighborhood / Area</th>
                    <th className="py-2 px-2">Karachi Zone</th>
                    <th className="py-2 px-2 text-right">Visits</th>
                    <th className="py-2 px-2 text-right">Leads</th>
                    <th className="py-2 px-2 text-right">Registrations</th>
                    <th className="py-2 px-2 text-right">Paid Regs</th>
                    <th className="py-2 px-2 text-right">Conv %</th>
                    <th className="py-2 pl-2 text-right">Revenue (PKR)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#D4AF37]/10">
                  {karachiNeighborhoodRows.map((row) => (
                    <tr key={row.area}>
                      <td className="py-2 pr-3 font-semibold text-[#F7F3E8]">{row.area}</td>
                      <td className="py-2 px-2 text-[#A8A6B3]">{row.zone}</td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums">{row.visits}</td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums">{row.leads}</td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums text-[#F3E5AB]">
                        {row.registrations}
                      </td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums text-emerald-400">
                        {row.paidRegistrations}
                      </td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums">
                        {row.conversionPct}%
                      </td>
                      <td className="py-2 pl-2 text-right font-mono tabular-nums text-[#F3E5AB]">
                        {formatPkr(row.revenuePkr)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB 3: LEAD GENERATION & CRM */}
      {subTab === 'leads' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form
            onSubmit={handleAddLead}
            className="bkta-glass border border-[#D4AF37]/25 p-5 space-y-3 h-fit text-xs"
          >
            <h4 className="font-display text-xl font-bold text-[#F3E5AB] flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-[#D4AF37]" /> Add Talent / Enquiry Lead
            </h4>
            {leadError && (
              <div className="border border-rose-500/60 bg-rose-950/40 p-2.5 text-rose-200">
                {leadError}
              </div>
            )}
            <input
              required
              value={leadName}
              onChange={(e) => setLeadName(e.target.value)}
              placeholder="Lead Full Name *"
              className="w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-[#F7F3E8]"
            />
            <input
              required
              value={leadPhone}
              onChange={(e) => setLeadPhone(e.target.value)}
              placeholder="Mobile / WhatsApp (03XX-XXXXXXX) *"
              className="w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 font-mono text-[#F7F3E8]"
            />
            <label className="flex items-center gap-2 text-[#F3E5AB] cursor-pointer">
              <input
                type="checkbox"
                checked={leadWhatsappOptIn}
                onChange={(e) => setLeadWhatsappOptIn(e.target.checked)}
                className="accent-[#D4AF37] w-4 h-4"
              />
              WhatsApp Follow-Up Consent (Opt-In Verified)
            </label>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={leadPlatform}
                onChange={(e) => {
                  setLeadPlatform(e.target.value);
                  setLeadUtmSource(e.target.value.toLowerCase());
                }}
                className="bg-[#070709] border border-[#D4AF37]/30 px-2.5 py-2 text-[#F7F3E8]"
              >
                <option value="Instagram">Instagram</option>
                <option value="Facebook">Facebook</option>
                <option value="TikTok">TikTok</option>
                <option value="WhatsApp">WhatsApp</option>
                <option value="Walk-in">Walk-in / Referral</option>
              </select>
              <input
                value={leadUtmCampaign}
                onChange={(e) => setLeadUtmCampaign(e.target.value)}
                placeholder="UTM Campaign (optional)"
                className="bg-[#070709] border border-[#D4AF37]/30 px-2.5 py-2 text-[#F7F3E8]"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={leadCity}
                onChange={(e) => setLeadCity(e.target.value)}
                className="bg-[#070709] border border-[#D4AF37]/30 px-2.5 py-2 text-[#F7F3E8]"
              >
                {PAKISTAN_CITIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              {leadCity === 'Karachi' ? (
                <select
                  value={leadArea}
                  onChange={(e) => setLeadArea(e.target.value)}
                  className="bg-[#070709] border border-[#D4AF37]/30 px-2.5 py-2 text-[#F7F3E8]"
                >
                  {KARACHI_AREA_OPTIONS.map((ar) => (
                    <option key={ar} value={ar}>
                      {ar}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  value={leadArea}
                  onChange={(e) => setLeadArea(e.target.value)}
                  placeholder="Area / Locality"
                  className="bg-[#070709] border border-[#D4AF37]/30 px-2.5 py-2 text-[#F7F3E8]"
                />
              )}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                value={leadCategory}
                onChange={(e) => setLeadCategory(e.target.value)}
                placeholder="Category (Actor/Model)"
                className="bg-[#070709] border border-[#D4AF37]/30 px-2.5 py-2 text-[#F7F3E8]"
              />
              <input
                type="date"
                value={leadFollowUpDate}
                onChange={(e) => setLeadFollowUpDate(e.target.value)}
                className="bg-[#070709] border border-[#D4AF37]/30 px-2.5 py-2 text-[#F7F3E8]"
              />
            </div>
            <textarea
              rows={2}
              value={leadNotes}
              onChange={(e) => setLeadNotes(e.target.value)}
              placeholder="Audition interest or call notes..."
              className="w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-[#F7F3E8]"
            />
            {canWriteOperations && (
              <button
                type="submit"
                className="w-full min-h-[40px] bkta-gold-gradient text-[#070709] font-bold px-4 py-2 cursor-pointer hover:brightness-110"
              >
                Save Lead to CRM
              </button>
            )}
          </form>

          <div className="lg:col-span-2 bkta-glass border border-[#D4AF37]/25 p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <input
                value={leadSearch}
                onChange={(e) => setLeadSearch(e.target.value)}
                placeholder="Search leads by name, phone, area or source..."
                className="flex-1 bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
              />
              <select
                value={leadStatusFilter}
                onChange={(e) =>
                  setLeadStatusFilter(e.target.value as 'ALL' | GrowthLeadStatus)
                }
                className="bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
              >
                <option value="ALL">All Statuses</option>
                {(['New', 'Contacted', 'Interested', 'Follow-up', 'Registered', 'Not Interested'] as GrowthLeadStatus[]).map(
                  (st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  )
                )}
              </select>
            </div>

            <div className="space-y-2.5 max-h-[600px] overflow-y-auto">
              {displayedLeads.length === 0 ? (
                <p className="text-xs text-[#A8A6B3] py-6 text-center">
                  No leads matched the selected filter and date range.
                </p>
              ) : (
                displayedLeads.map((lead) => (
                  <div
                    key={lead.id}
                    className="bg-[#070709] border border-[#D4AF37]/25 p-3.5 text-xs space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-semibold text-[#F7F3E8] text-sm">
                          {lead.fullName}
                        </span>
                        <span className="ml-2 font-mono text-[#D4AF37]">{lead.phone}</span>
                        {lead.linkedArtistCode && (
                          <button
                            type="button"
                            onClick={() =>
                              lead.linkedArtistUid && onJumpToArtist(lead.linkedArtistUid)
                            }
                            className="ml-2 px-2 py-0.5 text-[10px] border border-emerald-500/60 bg-emerald-950/30 text-emerald-300 font-mono cursor-pointer hover:bg-emerald-900/40"
                          >
                            {lead.linkedArtistCode} · View Artist
                          </button>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        {lead.whatsappOptIn ? (
                          <a
                            href={`https://wa.me/${formatPkPhoneForWhatsapp(lead.phone)}?text=${encodeURIComponent(
                              `Assalam o Alaikum ${lead.fullName}, this is Bushra Khan Talent Agency (BKTA) Karachi regarding your audition enquiry.`
                            )}`}
                            target="_blank"
                            rel="noreferrer"
                            className="border border-emerald-500/50 text-emerald-300 px-2.5 py-1 text-[11px] hover:bg-emerald-950/30"
                          >
                            WhatsApp
                          </a>
                        ) : (
                          <span className="text-[10px] text-[#A8A6B3] border border-[#D4AF37]/20 px-2 py-0.5">
                            No WA Opt-In
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="text-[11px] text-[#A8A6B3] flex flex-wrap gap-x-3 gap-y-1">
                      <span>Source: {lead.utmSource || lead.platform}</span>
                      {lead.utmCampaign && <span>Campaign: {lead.utmCampaign}</span>}
                      <span>
                        Location: {lead.area ? `${lead.area}, ` : ''}
                        {lead.city}
                      </span>
                      {lead.paymentStatus && <span>Fee: {lead.paymentStatus}</span>}
                      {lead.followUpDate && <span>Follow-up: {lead.followUpDate}</span>}
                    </div>

                    {lead.notes && (
                      <div className="text-[11px] text-[#F7F3E8]/80 italic">{lead.notes}</div>
                    )}

                    {canWriteOperations && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <select
                          value={lead.status}
                          onChange={(e) =>
                            void handleUpdateLeadStatus(lead, e.target.value as GrowthLeadStatus)
                          }
                          className="bg-[#111116] border border-[#D4AF37]/30 px-2 py-1 text-[11px] text-[#F7F3E8]"
                        >
                          {(
                            [
                              'New',
                              'Contacted',
                              'Interested',
                              'Follow-up',
                              'Registered',
                              'Not Interested',
                            ] as GrowthLeadStatus[]
                          ).map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                        <select
                          value={lead.assignedStaffUid || ''}
                          onChange={(e) => void handleAssignLeadStaff(lead, e.target.value)}
                          className="bg-[#111116] border border-[#D4AF37]/30 px-2 py-1 text-[11px] text-[#F7F3E8]"
                        >
                          <option value="">-- Assign Staff --</option>
                          {staffList
                            .filter((s) => s.active)
                            .map((s) => (
                              <option key={s.uid} value={s.uid}>
                                {s.displayName}
                              </option>
                            ))}
                        </select>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB 4: CAMPAIGNS, UTM BUILDER & EARNING / PROFIT INTELLIGENCE */}
      {subTab === 'campaigns_revenue' && (
        <div className="space-y-6">
          {/* UTM Link Builder */}
          <div className="bkta-glass border border-[#D4AF37]/30 p-5 space-y-3 text-xs">
            <h4 className="font-display text-xl font-bold text-[#F3E5AB] flex items-center gap-2">
              <Link2 className="w-4 h-4 text-[#D4AF37]" /> Trackable Campaign UTM Link Builder
            </h4>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <select
                value={utmGenSource}
                onChange={(e) => setUtmGenSource(e.target.value)}
                className="bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-[#F7F3E8]"
              >
                <option value="instagram">instagram</option>
                <option value="facebook">facebook</option>
                <option value="tiktok">tiktok</option>
                <option value="whatsapp">whatsapp</option>
                <option value="google">google</option>
              </select>
              <input
                value={utmGenCampaign}
                onChange={(e) => setUtmGenCampaign(e.target.value)}
                placeholder="utm_campaign slug (e.g. gulshan_drama_call)"
                className="bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 font-mono text-[#F7F3E8]"
              />
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(generatedUtmLink);
                  setUtmCopied(true);
                  window.setTimeout(() => setUtmCopied(false), 2000);
                }}
                className="bkta-gold-gradient text-[#070709] font-bold px-4 py-2 inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                {utmCopied ? 'Copied Tracking Link!' : 'Copy Registration UTM Link'}
              </button>
            </div>
            <div className="bg-[#070709] border border-[#D4AF37]/20 px-3 py-2 font-mono text-[11px] text-[#F3E5AB] break-all">
              {generatedUtmLink}
            </div>
          </div>

          {/* Earning, Expenses & Profit Intelligence */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 bkta-glass border border-[#D4AF37]/25 p-5 space-y-4">
              <h4 className="font-display text-xl font-bold text-[#F7F3E8] flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-[#D4AF37]" /> Earning, Outflows &amp; Net Profit Intelligence
              </h4>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="bg-[#070709] border border-[#D4AF37]/25 p-3">
                  <div className="text-[#A8A6B3]">Registration Fees</div>
                  <div className="font-mono text-base font-bold text-[#F3E5AB] mt-1">
                    {formatPkr(revenueSummary.registrationFeesPkr)}
                  </div>
                </div>
                <div className="bg-[#070709] border border-[#D4AF37]/25 p-3">
                  <div className="text-[#A8A6B3]">Cert / Renewal Fees</div>
                  <div className="font-mono text-base font-bold text-[#F3E5AB] mt-1">
                    {formatPkr(revenueSummary.certificateRenewalFeesPkr)}
                  </div>
                </div>
                <div className="bg-[#070709] border border-[#D4AF37]/25 p-3">
                  <div className="text-[#A8A6B3]">Audition Fees</div>
                  <div className="font-mono text-base font-bold text-[#F3E5AB] mt-1">
                    {formatPkr(revenueSummary.auditionFeesPkr)}
                  </div>
                </div>
                <div className="bg-[#070709] border border-[#D4AF37]/25 p-3">
                  <div className="text-[#A8A6B3]">Production Cleared</div>
                  <div className="font-mono text-base font-bold text-emerald-400 mt-1">
                    {formatPkr(revenueSummary.productionReceivablesClearedPkr)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs pt-1">
                <div className="bg-[#070709] border border-[#D4AF37]/25 p-3">
                  <div className="text-[#A8A6B3]">Total Marketing + Operating Spend</div>
                  <div className="font-mono text-lg font-bold text-rose-300 mt-1">
                    {formatPkr(revenueSummary.totalOutflowsPkr)}
                  </div>
                  <div className="text-[10px] text-[#A8A6B3]">
                    Marketing: {formatPkr(revenueSummary.marketingExpensesPkr)} · Ledgers:{' '}
                    {formatPkr(revenueSummary.operatingOutflowsPkr)}
                  </div>
                </div>
                <div className="bg-[#070709] border border-emerald-500/40 p-3">
                  <div className="text-[#A8A6B3]">Confirmed Net Profit</div>
                  <div className="font-mono text-lg font-bold text-emerald-400 mt-1">
                    {formatPkr(revenueSummary.netProfitPkr)}
                  </div>
                  <div className="text-[10px] text-[#A8A6B3]">
                    Outstanding Prod Receivables:{' '}
                    {formatPkr(revenueSummary.productionOutstandingPkr)}
                  </div>
                </div>
                <div className="bg-[#070709] border border-[#D4AF37]/30 p-3">
                  <div className="text-[#A8A6B3]">30-Day Conservative Forecast</div>
                  <div className="font-mono text-lg font-bold text-[#F3E5AB] mt-1">
                    {formatPkr(revenueSummary.nextMonthProjectedInflowPkr)}
                  </div>
                  <div className="text-[10px] text-[#A8A6B3]">
                    Projection only; carries no guarantee of revenue or casting.
                  </div>
                </div>
              </div>
            </div>

            {/* Record Marketing Expense Form */}
            <form
              onSubmit={handleAddExpense}
              className="bkta-glass border border-[#D4AF37]/25 p-5 space-y-2.5 text-xs"
            >
              <h4 className="font-display text-lg font-bold text-[#F3E5AB]">
                Record Marketing Expense
              </h4>
              <input
                required
                value={expTitle}
                onChange={(e) => setExpTitle(e.target.value)}
                placeholder="Expense Title (e.g. IG Karachi Boost)"
                className="w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-[#F7F3E8]"
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={expCategory}
                  onChange={(e) =>
                    setExpCategory(e.target.value as MarketingExpenseRecord['category'])
                  }
                  className="bg-[#070709] border border-[#D4AF37]/30 px-2 py-2 text-[#F7F3E8]"
                >
                  <option value="paid_ads">Paid Ads</option>
                  <option value="content_boost">Content Boost</option>
                  <option value="software">Software / Tools</option>
                  <option value="staff_salary">Social Team</option>
                  <option value="gateway_fee">Gateway Fee</option>
                  <option value="other">Other</option>
                </select>
                <input
                  type="number"
                  min={1}
                  required
                  value={expAmount}
                  onChange={(e) => setExpAmount(Number(e.target.value))}
                  placeholder="Amount PKR"
                  className="bg-[#070709] border border-[#D4AF37]/30 px-2 py-2 font-mono text-[#F7F3E8]"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  value={expPlatform}
                  onChange={(e) => setExpPlatform(e.target.value)}
                  placeholder="Platform"
                  className="bg-[#070709] border border-[#D4AF37]/30 px-2 py-2 text-[#F7F3E8]"
                />
                <select
                  value={expArea}
                  onChange={(e) => setExpArea(e.target.value)}
                  className="bg-[#070709] border border-[#D4AF37]/30 px-2 py-2 text-[#F7F3E8]"
                >
                  {KARACHI_AREA_OPTIONS.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
              </div>
              <input
                type="date"
                value={expDate}
                onChange={(e) => setExpDate(e.target.value)}
                className="w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-[#F7F3E8]"
              />
              {canWriteOperations && (
                <button
                  type="submit"
                  className="w-full min-h-[38px] bkta-gold-gradient text-[#070709] font-bold cursor-pointer"
                >
                  Save Expense
                </button>
              )}
            </form>
          </div>

          {/* Campaign Creation & ROI Table */}
          <div className="bkta-glass border border-[#D4AF37]/25 p-5 space-y-4">
            <h4 className="font-display text-xl font-bold text-[#F7F3E8]">
              Marketing Campaigns &amp; ROAS Tracker (N/A shown when spend/leads = 0)
            </h4>
            {canWriteOperations && (
              <form
                onSubmit={handleCreateCampaign}
                className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2 text-xs bg-[#070709] border border-[#D4AF37]/20 p-3"
              >
                <input
                  required
                  value={campName}
                  onChange={(e) => setCampName(e.target.value)}
                  placeholder="Campaign Name *"
                  className="bg-[#111116] border border-[#D4AF37]/30 px-2.5 py-2 text-[#F7F3E8]"
                />
                <select
                  value={campPlatform}
                  onChange={(e) => {
                    const p = e.target.value as SocialCampaignRecord['platform'];
                    setCampPlatform(p);
                    setCampSource(p.toLowerCase());
                  }}
                  className="bg-[#111116] border border-[#D4AF37]/30 px-2 py-2 text-[#F7F3E8]"
                >
                  <option value="Instagram">Instagram</option>
                  <option value="Facebook">Facebook</option>
                  <option value="TikTok">TikTok</option>
                  <option value="Google">Google</option>
                  <option value="WhatsApp">WhatsApp</option>
                  <option value="Offline">Offline</option>
                </select>
                <input
                  value={campTag}
                  onChange={(e) => setCampTag(e.target.value)}
                  placeholder="utm_campaign slug"
                  className="bg-[#111116] border border-[#D4AF37]/30 px-2.5 py-2 font-mono text-[#F7F3E8]"
                />
                <select
                  value={campZone}
                  onChange={(e) => setCampZone(e.target.value)}
                  className="bg-[#111116] border border-[#D4AF37]/30 px-2 py-2 text-[#F7F3E8]"
                >
                  {Object.keys(KARACHI_ZONE_AREAS).map((z) => (
                    <option key={z} value={z}>
                      {z}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={0}
                  value={campBudget}
                  onChange={(e) => setCampBudget(Number(e.target.value))}
                  placeholder="Budget PKR"
                  className="bg-[#111116] border border-[#D4AF37]/30 px-2 py-2 font-mono text-[#F7F3E8]"
                />
                <input
                  type="number"
                  min={0}
                  value={campSpent}
                  onChange={(e) => setCampSpent(Number(e.target.value))}
                  placeholder="Spent PKR"
                  className="bg-[#111116] border border-[#D4AF37]/30 px-2 py-2 font-mono text-[#F7F3E8]"
                />
                <button
                  type="submit"
                  className="bkta-gold-gradient text-[#070709] font-bold px-3 py-2 cursor-pointer"
                >
                  + Add Campaign
                </button>
              </form>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="border-b border-[#D4AF37]/25 text-[#D4AF37] uppercase text-[10px]">
                  <tr>
                    <th className="py-2 pr-3">Campaign</th>
                    <th className="py-2 px-2">Platform / UTM</th>
                    <th className="py-2 px-2">Zone</th>
                    <th className="py-2 px-2 text-right">Spent</th>
                    <th className="py-2 px-2 text-right">Leads</th>
                    <th className="py-2 px-2 text-right">Paid</th>
                    <th className="py-2 px-2 text-right">Revenue</th>
                    <th className="py-2 px-2 text-right">CPL</th>
                    <th className="py-2 px-2 text-right">CPA</th>
                    <th className="py-2 pl-2 text-right">ROAS</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#D4AF37]/10">
                  {campaignRows.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="py-4 text-center text-[#A8A6B3]">
                        Create a campaign above to compute real UTM CPL, CPA, and ROAS.
                      </td>
                    </tr>
                  ) : (
                    campaignRows.map((c, idx) => (
                      <tr key={`${c.utmCampaign}_${idx}`}>
                        <td className="py-2 pr-3 font-semibold text-[#F7F3E8]">{c.name}</td>
                        <td className="py-2 px-2 font-mono text-[#A8A6B3]">
                          {c.platform} ({c.utmCampaign})
                        </td>
                        <td className="py-2 px-2 text-[#A8A6B3]">{c.targetArea}</td>
                        <td className="py-2 px-2 text-right font-mono">{formatPkr(c.spendPkr)}</td>
                        <td className="py-2 px-2 text-right font-mono">{c.leadsCount}</td>
                        <td className="py-2 px-2 text-right font-mono text-emerald-400">
                          {c.paidRegistrationsCount}
                        </td>
                        <td className="py-2 px-2 text-right font-mono text-[#F3E5AB]">
                          {formatPkr(c.attributedRevenuePkr)}
                        </td>
                        <td className="py-2 px-2 text-right font-mono">
                          {formatMetricOrNa(c.cplPkr, (v) => formatPkr(v))}
                        </td>
                        <td className="py-2 px-2 text-right font-mono">
                          {formatMetricOrNa(c.cpaPkr, (v) => formatPkr(v))}
                        </td>
                        <td className="py-2 pl-2 text-right font-mono font-bold text-[#F3E5AB]">
                          {formatMetricOrNa(c.roas, (v) => `${v}x`)}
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

      {/* SUB-TAB 5: SOCIAL MEDIA INTELLIGENCE CENTER (IG / FB / TIKTOK) */}
      {subTab === 'social' && (
        <div className="space-y-6">
          {/* Combined Social Performance Strip (N/A where unavailable) */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            {[
              ['Combined Followers', formatMetricOrNa(combinedSocialTotals.followers, (v) => v.toLocaleString('en-PK'))],
              ['Total Views', formatMetricOrNa(combinedSocialTotals.views, (v) => v.toLocaleString('en-PK'))],
              ['Total Reach', formatMetricOrNa(combinedSocialTotals.reach, (v) => v.toLocaleString('en-PK'))],
              ['Total Impressions', formatMetricOrNa(combinedSocialTotals.impressions, (v) => v.toLocaleString('en-PK'))],
              ['Total Engagements', formatMetricOrNa(combinedSocialTotals.engagements, (v) => v.toLocaleString('en-PK'))],
            ].map(([lbl, val]) => (
              <div key={lbl} className="bkta-glass border border-[#D4AF37]/30 p-3.5">
                <div className="text-[10px] uppercase tracking-wider text-[#A8A6B3]">{lbl}</div>
                <div className="font-mono text-xl font-bold text-[#F3E5AB] mt-1 tabular-nums">
                  {val}
                </div>
              </div>
            ))}
          </div>

          {/* Official Connected Channel Cards */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {socialChannelSummaries.map((ch) => (
              <div
                key={ch.id}
                className="bkta-glass border border-[#D4AF37]/30 p-5 space-y-3 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="font-display text-xl font-bold text-[#F3E5AB] flex items-center gap-2">
                    {ch.id === 'instagram' ? (
                      <Instagram className="w-4 h-4 text-[#D4AF37]" />
                    ) : (
                      <Share2 className="w-4 h-4 text-[#D4AF37]" />
                    )}
                    {ch.label}
                  </div>
                  <span
                    className={`font-mono text-[10px] uppercase px-2 py-0.5 border ${
                      ch.status === 'connected'
                        ? 'border-emerald-500/60 bg-emerald-950/30 text-emerald-300'
                        : 'border-[#D4AF37]/40 bg-[#D4AF37]/10 text-[#F3E5AB]'
                    }`}
                  >
                    {ch.status.replace(/_/g, ' ')}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 bg-[#070709] border border-[#D4AF37]/20 p-2.5 text-center">
                  <div>
                    <div className="text-[10px] text-[#A8A6B3]">Followers</div>
                    <div className="font-mono font-bold text-[#F7F3E8]">
                      {formatMetricOrNa(ch.followers, (v) => v.toLocaleString('en-PK'))}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[#A8A6B3]">Views</div>
                    <div className="font-mono font-bold text-[#F7F3E8]">
                      {formatMetricOrNa(ch.views, (v) => v.toLocaleString('en-PK'))}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[#A8A6B3]">Reach</div>
                    <div className="font-mono font-bold text-[#F7F3E8]">
                      {formatMetricOrNa(ch.reach, (v) => v.toLocaleString('en-PK'))}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[#A8A6B3]">Impressions</div>
                    <div className="font-mono font-bold text-[#F7F3E8]">
                      {formatMetricOrNa(ch.impressions, (v) => v.toLocaleString('en-PK'))}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[#A8A6B3]">Engagements</div>
                    <div className="font-mono font-bold text-[#F7F3E8]">
                      {formatMetricOrNa(ch.engagements, (v) => v.toLocaleString('en-PK'))}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[#A8A6B3]">Organic %</div>
                    <div className="font-mono font-bold text-[#F3E5AB]">
                      {formatMetricOrNa(ch.organicSharePct, (v) => `${v}%`)}
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <input
                    value={accEdits[ch.id].handle}
                    onChange={(e) =>
                      setAccEdits((prev) => ({
                        ...prev,
                        [ch.id]: { ...prev[ch.id], handle: e.target.value },
                      }))
                    }
                    placeholder="Official Handle (@...)"
                    className="w-full bg-[#070709] border border-[#D4AF37]/30 px-2.5 py-1.5 text-[#F7F3E8]"
                  />
                  <input
                    value={accEdits[ch.id].accountUrl}
                    onChange={(e) =>
                      setAccEdits((prev) => ({
                        ...prev,
                        [ch.id]: { ...prev[ch.id], accountUrl: e.target.value },
                      }))
                    }
                    placeholder="Official Page / Profile URL (https://...)"
                    className="w-full bg-[#070709] border border-[#D4AF37]/30 px-2.5 py-1.5 text-[#F7F3E8]"
                  />
                </div>

                {ch.account?.lastSyncedAtLabel && (
                  <div className="text-[10px] text-[#A8A6B3]">
                    Last Sync: {ch.account.lastSyncedAtLabel} · Scope:{' '}
                    {ch.account.permissionsScope || 'Pending OAuth'}
                  </div>
                )}

                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void handleConnectSocialOAuth(ch.id)}
                    className="flex-1 min-h-[36px] bkta-gold-gradient text-[#070709] font-bold px-2.5 py-1.5 cursor-pointer"
                  >
                    Connect OAuth
                  </button>
                  {canWriteOperations && (
                    <button
                      type="button"
                      onClick={() => void handleSaveSocialChannelPending(ch.id)}
                      className="min-h-[36px] border border-[#D4AF37]/40 px-2.5 py-1.5 text-[#F3E5AB] cursor-pointer hover:border-[#D4AF37]"
                    >
                      Save Handle
                    </button>
                  )}
                  {ch.status === 'connected' && canWriteOperations && (
                    <button
                      type="button"
                      onClick={() => void handleDisconnectSocial(ch.id)}
                      className="min-h-[36px] border border-rose-500/40 px-2.5 py-1.5 text-rose-300 cursor-pointer"
                    >
                      Disconnect
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Verified Business Suite / TikTok Studio Daily Insight Entry + Sync Logs */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <form
              onSubmit={handleSaveSocialInsight}
              className="bkta-glass border border-[#D4AF37]/25 p-5 space-y-3 text-xs"
            >
              <h4 className="font-display text-xl font-bold text-[#F3E5AB]">
                Record Official Daily Channel Insight
              </h4>
              <p className="text-[11px] text-[#A8A6B3]">
                Log verified Meta Business Suite or TikTok Studio metrics cleanly alongside OAuth syncs. Leave any unmeasured metric blank to display N/A.
              </p>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={insPlatform}
                  onChange={(e) => setInsPlatform(e.target.value as SocialPlatform)}
                  className="bg-[#070709] border border-[#D4AF37]/30 px-2.5 py-2 text-[#F7F3E8]"
                >
                  <option value="instagram">Instagram</option>
                  <option value="facebook">Facebook</option>
                  <option value="tiktok">TikTok</option>
                </select>
                <input
                  type="date"
                  value={insDateKey}
                  onChange={(e) => setInsDateKey(e.target.value)}
                  className="bg-[#070709] border border-[#D4AF37]/30 px-2.5 py-2 text-[#F7F3E8]"
                />
                <input
                  type="number"
                  min={0}
                  value={insFollowers}
                  onChange={(e) => setInsFollowers(e.target.value)}
                  placeholder="Followers (optional)"
                  className="bg-[#070709] border border-[#D4AF37]/30 px-2.5 py-2 font-mono text-[#F7F3E8]"
                />
                <input
                  type="number"
                  min={0}
                  value={insViews}
                  onChange={(e) => setInsViews(e.target.value)}
                  placeholder="Views / Plays"
                  className="bg-[#070709] border border-[#D4AF37]/30 px-2.5 py-2 font-mono text-[#F7F3E8]"
                />
                <input
                  type="number"
                  min={0}
                  value={insReach}
                  onChange={(e) => setInsReach(e.target.value)}
                  placeholder="Reach"
                  className="bg-[#070709] border border-[#D4AF37]/30 px-2.5 py-2 font-mono text-[#F7F3E8]"
                />
                <input
                  type="number"
                  min={0}
                  value={insImpressions}
                  onChange={(e) => setInsImpressions(e.target.value)}
                  placeholder="Impressions"
                  className="bg-[#070709] border border-[#D4AF37]/30 px-2.5 py-2 font-mono text-[#F7F3E8]"
                />
                <input
                  type="number"
                  min={0}
                  value={insEngagements}
                  onChange={(e) => setInsEngagements(e.target.value)}
                  placeholder="Engagements"
                  className="bg-[#070709] border border-[#D4AF37]/30 px-2.5 py-2 font-mono text-[#F7F3E8]"
                />
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={insOrganicPct}
                  onChange={(e) => setInsOrganicPct(e.target.value)}
                  placeholder="Organic Share % (0-100)"
                  className="bg-[#070709] border border-[#D4AF37]/30 px-2.5 py-2 font-mono text-[#F7F3E8]"
                />
                <input
                  type="number"
                  min={0}
                  value={insProfileVisits}
                  onChange={(e) => setInsProfileVisits(e.target.value)}
                  placeholder="Profile Visits"
                  className="bg-[#070709] border border-[#D4AF37]/30 px-2.5 py-2 font-mono text-[#F7F3E8]"
                />
                <input
                  type="number"
                  min={0}
                  value={insLinkClicks}
                  onChange={(e) => setInsLinkClicks(e.target.value)}
                  placeholder="Link Clicks"
                  className="bg-[#070709] border border-[#D4AF37]/30 px-2.5 py-2 font-mono text-[#F7F3E8]"
                />
              </div>
              <input
                value={insTopTitle}
                onChange={(e) => setInsTopTitle(e.target.value)}
                placeholder="Top Performing Post / Reel Title (optional)"
                className="w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-[#F7F3E8]"
              />
              {canWriteOperations && (
                <button
                  type="submit"
                  className="w-full min-h-[38px] bkta-gold-gradient text-[#070709] font-bold cursor-pointer"
                >
                  Save Verified Daily Insight
                </button>
              )}
            </form>

            <div className="bkta-glass border border-[#D4AF37]/25 p-5 space-y-3 text-xs">
              <h4 className="font-display text-xl font-bold text-[#F7F3E8]">
                OAuth Sync &amp; Audit Logs ({syncLogs.length})
              </h4>
              <div className="space-y-2 max-h-[340px] overflow-y-auto">
                {syncLogs.length === 0 ? (
                  <p className="text-[#A8A6B3]">
                    Click &ldquo;Sync Social Data&rdquo; above to check official API session health and log sync status.
                  </p>
                ) : (
                  syncLogs.map((log) => (
                    <div
                      key={log.id}
                      className="bg-[#070709] border border-[#D4AF37]/20 p-3 flex items-start justify-between gap-2"
                    >
                      <div>
                        <div className="font-mono text-[#F3E5AB] uppercase">
                          {log.platform} · {log.status.replace(/_/g, ' ')}
                        </div>
                        <div className="text-[#F7F3E8]/90 mt-0.5">{log.message}</div>
                      </div>
                      <span className="text-[10px] text-[#A8A6B3] shrink-0">
                        {log.triggeredAtLabel}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB 6: SOCIAL CONTENT PLANNER & UNIFIED SOCIAL INBOX */}
      {subTab === 'planner_inbox' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Content Planner + AI Copywriter */}
          <div className="bkta-glass border border-[#D4AF37]/25 p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between gap-2">
              <h4 className="font-display text-xl font-bold text-[#F3E5AB]">
                Content Planner &amp; AI Copy Studio
              </h4>
              <button
                type="button"
                disabled={aiCopyBusy}
                onClick={() => void handleGenerateAiCopy()}
                className="border border-[#D4AF37] bg-[#D4AF37]/15 text-[#F3E5AB] px-3 py-1.5 font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#D4AF37]" />
                {aiCopyBusy ? 'Writing...' : 'AI Copy & Hashtags'}
              </button>
            </div>
            {aiCopyError && (
              <div className="border border-rose-500/60 bg-rose-950/40 p-2.5 text-rose-200">
                {aiCopyError}
              </div>
            )}
            {aiCopyVariants?.hook && (
              <div className="bg-[#070709] border border-[#D4AF37]/35 p-3 space-y-1 text-[11px]">
                <div className="text-[#D4AF37] font-semibold">AI Suggested Hook &amp; Ad A/B Copy:</div>
                <div className="text-[#F7F3E8]">Hook: {aiCopyVariants.hook}</div>
                {aiCopyVariants.adCopyVariantA && (
                  <div className="text-[#A8A6B3]">Variant A: {aiCopyVariants.adCopyVariantA}</div>
                )}
                {aiCopyVariants.adCopyVariantB && (
                  <div className="text-[#A8A6B3]">Variant B: {aiCopyVariants.adCopyVariantB}</div>
                )}
              </div>
            )}

            <form onSubmit={handleCreateContentPlan} className="space-y-2.5">
              <input
                required
                value={cntTitle}
                onChange={(e) => setCntTitle(e.target.value)}
                placeholder="Post / Reel Title (e.g. Karachi Fresh Talent Audition Call) *"
                className="w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-[#F7F3E8]"
              />
              <div className="grid grid-cols-3 gap-2">
                <select
                  value={cntPlatform}
                  onChange={(e) => setCntPlatform(e.target.value as SocialContentRecord['platform'])}
                  className="bg-[#070709] border border-[#D4AF37]/30 px-2 py-2 text-[#F7F3E8]"
                >
                  <option value="instagram">Instagram</option>
                  <option value="facebook">Facebook</option>
                  <option value="tiktok">TikTok</option>
                  <option value="multi">Multi-Channel</option>
                </select>
                <select
                  value={cntFormat}
                  onChange={(e) => setCntFormat(e.target.value as SocialContentRecord['format'])}
                  className="bg-[#070709] border border-[#D4AF37]/30 px-2 py-2 text-[#F7F3E8]"
                >
                  <option value="Reel">Reel</option>
                  <option value="Video">Video</option>
                  <option value="Carousel">Carousel</option>
                  <option value="Story">Story</option>
                  <option value="Post">Post</option>
                </select>
                <input
                  type="date"
                  value={cntScheduled}
                  onChange={(e) => setCntScheduled(e.target.value)}
                  className="bg-[#070709] border border-[#D4AF37]/30 px-2 py-2 text-[#F7F3E8]"
                />
              </div>
              <textarea
                rows={3}
                value={cntCaption}
                onChange={(e) => setCntCaption(e.target.value)}
                placeholder="Post caption (English / Roman Urdu)..."
                className="w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-[#F7F3E8]"
              />
              <input
                value={cntHashtags}
                onChange={(e) => setCntHashtags(e.target.value)}
                placeholder="Hashtags (#KarachiAuditions #BKTA ...)"
                className="w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-[#F7F3E8]"
              />
              {canWriteOperations && (
                <button
                  type="submit"
                  className="w-full min-h-[38px] bkta-gold-gradient text-[#070709] font-bold cursor-pointer"
                >
                  Schedule / Save Content Item
                </button>
              )}
            </form>

            <div className="space-y-2 max-h-[320px] overflow-y-auto pt-2 border-t border-[#D4AF37]/15">
              {socialContents.map((c) => (
                <div
                  key={c.id}
                  className="bg-[#070709] border border-[#D4AF37]/20 p-3 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-[#F7F3E8] truncate">{c.title}</div>
                    <div className="text-[11px] text-[#A8A6B3]">
                      {c.platform} · {c.format} · {c.scheduledFor || 'Unscheduled'}
                    </div>
                  </div>
                  {canWriteOperations && (
                    <select
                      value={c.status}
                      onChange={(e) =>
                        void handleUpdateContentStatus(
                          c,
                          e.target.value as SocialContentRecord['status']
                        )
                      }
                      className="bg-[#111116] border border-[#D4AF37]/30 px-2 py-1 text-[11px] text-[#F3E5AB]"
                    >
                      <option value="draft">Draft</option>
                      <option value="scheduled">Scheduled</option>
                      <option value="manual_publish">Manual Publish</option>
                      <option value="published">Published</option>
                      <option value="failed">Failed</option>
                    </select>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Unified Social Inbox & Lead Converter */}
          <div className="bkta-glass border border-[#D4AF37]/25 p-5 space-y-4 text-xs">
            <h4 className="font-display text-xl font-bold text-[#F3E5AB] flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-[#D4AF37]" /> Unified Social Inbox &amp; Enquiries
            </h4>
            <form onSubmit={handleAddInboxMessage} className="space-y-2.5">
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={msgPlatform}
                  onChange={(e) => setMsgPlatform(e.target.value as SocialPlatform)}
                  className="bg-[#070709] border border-[#D4AF37]/30 px-2.5 py-2 text-[#F7F3E8]"
                >
                  <option value="instagram">Instagram</option>
                  <option value="facebook">Facebook</option>
                  <option value="tiktok">TikTok</option>
                </select>
                <select
                  value={msgType}
                  onChange={(e) =>
                    setMsgType(e.target.value as SocialMessageRecord['messageType'])
                  }
                  className="bg-[#070709] border border-[#D4AF37]/30 px-2.5 py-2 text-[#F7F3E8]"
                >
                  <option value="DM">DM</option>
                  <option value="Comment">Comment</option>
                  <option value="Enquiry">Ad Enquiry</option>
                </select>
                <input
                  required
                  value={msgHandle}
                  onChange={(e) => setMsgHandle(e.target.value)}
                  placeholder="Sender Name / @Handle *"
                  className="bg-[#070709] border border-[#D4AF37]/30 px-2.5 py-2 text-[#F7F3E8]"
                />
                <input
                  value={msgPhone}
                  onChange={(e) => setMsgPhone(e.target.value)}
                  placeholder="Phone (if shared)"
                  className="bg-[#070709] border border-[#D4AF37]/30 px-2.5 py-2 font-mono text-[#F7F3E8]"
                />
              </div>
              <input
                value={msgArea}
                onChange={(e) => setMsgArea(e.target.value)}
                placeholder="Karachi Area / City"
                className="w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-[#F7F3E8]"
              />
              <textarea
                required
                rows={2}
                value={msgBody}
                onChange={(e) => setMsgBody(e.target.value)}
                placeholder="Message or comment text..."
                className="w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-[#F7F3E8]"
              />
              {canWriteOperations && (
                <button
                  type="submit"
                  className="w-full min-h-[38px] bkta-gold-gradient text-[#070709] font-bold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 inline mr-1" /> Log Social Message
                </button>
              )}
            </form>

            <div className="space-y-2.5 max-h-[380px] overflow-y-auto pt-2 border-t border-[#D4AF37]/15">
              {socialMessages.map((m) => (
                <div
                  key={m.id}
                  className="bg-[#070709] border border-[#D4AF37]/20 p-3 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#F7F3E8]">
                      {m.senderHandle}{' '}
                      <span className="text-[10px] font-mono text-[#D4AF37]">
                        ({m.platform} · {m.messageType})
                      </span>
                    </span>
                    <span className="text-[10px] font-mono uppercase text-[#A8A6B3]">
                      {m.replyStatus.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <p className="text-[#F7F3E8]/90">{m.body}</p>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#A8A6B3]">
                    <span>
                      {m.senderPhone || 'No phone'} {m.area ? `· ${m.area}` : ''}
                    </span>
                    {canWriteOperations && m.replyStatus !== 'converted_lead' && (
                      <button
                        type="button"
                        onClick={() => void handleConvertMessageToLead(m)}
                        className="border border-emerald-500/50 text-emerald-300 px-2.5 py-1 cursor-pointer hover:bg-emerald-950/30"
                      >
                        Convert to Lead →
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB 7: AI GROWTH ADVISOR & COMPETITOR / MARKET INTELLIGENCE */}
      {subTab === 'ai_market' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* AI Growth Advisor */}
          <div className="lg:col-span-2 bkta-glass border border-[#D4AF37]/25 p-5 space-y-4 text-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#D4AF37]/20 pb-3">
              <div>
                <h4 className="font-display text-xl font-bold text-[#F3E5AB] flex items-center gap-2">
                  <Bot className="w-4 h-4 text-[#D4AF37]" /> AI Growth Advisor (Human-Approved Decisions)
                </h4>
                <p className="text-[11px] text-[#A8A6B3]">
                  Analyzes real BKTA traffic, Karachi zone conversion, campaigns, and profit. Never auto-changes ad budgets without Admin approval.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <select
                  value={aiHorizon}
                  onChange={(e) =>
                    setAiHorizon(e.target.value as 'daily' | 'weekly' | 'monthly')
                  }
                  className="bg-[#070709] border border-[#D4AF37]/30 px-2.5 py-2 text-[#F7F3E8]"
                >
                  <option value="daily">Daily Plan</option>
                  <option value="weekly">Weekly Plan</option>
                  <option value="monthly">Monthly Strategy</option>
                </select>
                <button
                  type="button"
                  disabled={aiAdvisorBusy}
                  onClick={() => void handleGenerateAiAdvisor()}
                  className="bkta-gold-gradient text-[#070709] font-bold px-3.5 py-2 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  {aiAdvisorBusy ? 'Analyzing...' : 'Generate AI Advice'}
                </button>
              </div>
            </div>

            {aiAdvisorError && (
              <div className="border border-rose-500/60 bg-rose-950/40 p-3 text-rose-200">
                {aiAdvisorError}
              </div>
            )}
            {aiExecutiveSummary && (
              <div className="bg-[#070709] border border-[#D4AF37]/40 p-3.5 text-[#F3E5AB]">
                <span className="font-semibold block mb-1">Latest Executive Brief:</span>
                {aiExecutiveSummary}
              </div>
            )}

            <div className="space-y-3">
              {aiRecs.length === 0 ? (
                <p className="text-[#A8A6B3] py-6 text-center">
                  Click &ldquo;Generate AI Advice&rdquo; above to produce structured Daily, Weekly, or Monthly recommendations grounded in your live metrics.
                </p>
              ) : (
                aiRecs.map((rec) => (
                  <div
                    key={rec.id}
                    className="bg-[#070709] border border-[#D4AF37]/25 p-4 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-mono text-[10px] uppercase px-2 py-0.5 border border-[#D4AF37]/40 text-[#D4AF37] mr-2">
                          {rec.horizon} · {rec.confidence} confidence
                        </span>
                        <span className="font-semibold text-sm text-[#F7F3E8]">{rec.title}</span>
                      </div>
                      <span
                        className={`font-mono text-[10px] uppercase px-2 py-0.5 border ${
                          rec.status === 'approved' || rec.status === 'implemented'
                            ? 'border-emerald-500/60 text-emerald-300'
                            : rec.status === 'dismissed'
                              ? 'border-rose-500/50 text-rose-300'
                              : 'border-[#D4AF37]/40 text-[#F3E5AB]'
                        }`}
                      >
                        {rec.status.replace(/_/g, ' ')}
                      </span>
                    </div>
                    <p className="text-[#F7F3E8]/90 leading-relaxed">{rec.summary}</p>
                    {rec.evidenceMetrics && (
                      <div className="text-[11px] text-[#A8A6B3]">
                        Evidence: {rec.evidenceMetrics}
                      </div>
                    )}
                    {rec.expectedOutcome && (
                      <div className="text-[11px] text-[#F3E5AB]">
                        Expected Outcome: {rec.expectedOutcome}
                      </div>
                    )}
                    {canWriteOperations && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => void handleReviewAiRec(rec, 'approved')}
                          className="border border-emerald-500/60 text-emerald-300 px-2.5 py-1 cursor-pointer hover:bg-emerald-950/30"
                        >
                          <CheckCircle2 className="w-3 h-3 inline mr-1" /> Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleReviewAiRec(rec, 'implemented')}
                          className="border border-[#D4AF37]/50 text-[#F3E5AB] px-2.5 py-1 cursor-pointer"
                        >
                          Mark Implemented
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleReviewAiRec(rec, 'dismissed')}
                          className="border border-rose-500/40 text-rose-300 px-2.5 py-1 cursor-pointer"
                        >
                          Dismiss
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Competitor & Market Benchmark Watch (Manual Notes Only, No Scraping) */}
          <div className="bkta-glass border border-[#D4AF37]/25 p-5 space-y-4 text-xs h-fit">
            <h4 className="font-display text-xl font-bold text-[#F3E5AB] flex items-center gap-2">
              <Users className="w-4 h-4 text-[#D4AF37]" /> Market &amp; Competitor Watch
            </h4>
            <p className="text-[11px] text-[#A8A6B3]">
              Manual public positioning notes across Karachi talent &amp; casting agencies (zero automated scraping).
            </p>
            {canWriteOperations && (
              <form onSubmit={handleAddCompetitor} className="space-y-2">
                <input
                  required
                  value={compName}
                  onChange={(e) => setCompName(e.target.value)}
                  placeholder="Agency / Portal Name *"
                  className="w-full bg-[#070709] border border-[#D4AF37]/30 px-2.5 py-2 text-[#F7F3E8]"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    required
                    value={compChannel}
                    onChange={(e) => setCompChannel(e.target.value)}
                    placeholder="Primary Channel"
                    className="bg-[#070709] border border-[#D4AF37]/30 px-2.5 py-2 text-[#F7F3E8]"
                  />
                  <input
                    value={compFollowers}
                    onChange={(e) => setCompFollowers(e.target.value)}
                    placeholder="Est. Audience"
                    className="bg-[#070709] border border-[#D4AF37]/30 px-2.5 py-2 text-[#F7F3E8]"
                  />
                </div>
                <textarea
                  rows={2}
                  value={compNote}
                  onChange={(e) => setCompNote(e.target.value)}
                  placeholder="Public campaign / positioning note..."
                  className="w-full bg-[#070709] border border-[#D4AF37]/30 px-2.5 py-2 text-[#F7F3E8]"
                />
                <button
                  type="submit"
                  className="w-full min-h-[36px] bkta-gold-gradient text-[#070709] font-bold cursor-pointer"
                >
                  Save Benchmark Note
                </button>
              </form>
            )}

            <div className="space-y-2 pt-2 border-t border-[#D4AF37]/15">
              {competitors.map((comp) => (
                <div
                  key={comp.id}
                  className="bg-[#070709] border border-[#D4AF37]/20 p-3 space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#F7F3E8]">{comp.competitorName}</span>
                    {canDeleteRecords && comp.id && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteCompetitor(comp.id!)}
                        className="text-rose-300 cursor-pointer"
                        aria-label={`Remove ${comp.competitorName}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <div className="text-[10px] text-[#D4AF37] font-mono">
                    {comp.primaryChannel}
                    {comp.estimatedFollowers ? ` · ${comp.estimatedFollowers}` : ''}
                    {comp.lastReviewedDate ? ` · Checked ${comp.lastReviewedDate}` : ''}
                  </div>
                  {comp.positioningNote && (
                    <div className="text-[11px] text-[#A8A6B3]">{comp.positioningNote}</div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
