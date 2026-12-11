import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  formatPkr,
  type AiRecommendationRecord,
  type CompanySettingsPublic,
  type MarketingExpenseRecord,
  type SocialAccountRecord,
  type SocialCampaignRecord,
  type SocialContentRecord,
  type SocialDailyInsightRecord,
  type SocialLeadRecord,
  type SocialMessageRecord,
} from '../types/bkta';
import { exportWorkbookSheets, type ExportFormat } from './exportSpreadsheets';
import { formatMetricOrNa } from './growthMetrics';

export interface GrowthFunnelSummary {
  pageViews: number;
  registrationStarted: number;
  registrationCompleted: number;
  paidRegistrations: number;
  whatsappClicks: number;
  visitToRegPct: number;
  regToPaidPct: number;
}

export interface KarachiZoneSummaryRow {
  zone: string;
  visits: number;
  leads: number;
  registrations: number;
  paidRegistrations: number;
  conversionPct: number;
  revenuePkr: number;
  spendPkr: number;
  netSurplusPkr: number;
}

export interface CampaignPerformanceRow {
  name: string;
  platform: string;
  utmSource: string;
  utmCampaign: string;
  targetArea: string;
  budgetPkr: number;
  spendPkr: number;
  leadsCount: number;
  registrationsCount: number;
  paidRegistrationsCount: number;
  attributedRevenuePkr: number;
  cplPkr: number | null;
  cpaPkr: number | null;
  roas: number | null;
  status: string;
}

export interface RevenueBreakdownSummary {
  registrationFeesPkr: number;
  certificateRenewalFeesPkr: number;
  auditionFeesPkr: number;
  productionReceivablesClearedPkr: number;
  productionOutstandingPkr: number;
  totalGrossInflowPkr: number;
  marketingExpensesPkr: number;
  operatingOutflowsPkr: number;
  totalOutflowsPkr: number;
  netProfitPkr: number;
  nextMonthProjectedInflowPkr: number;
}

export interface GrowthReportExportPayload {
  settings: CompanySettingsPublic;
  dateRangeLabel: string;
  funnel: GrowthFunnelSummary;
  zoneRows: KarachiZoneSummaryRow[];
  neighborhoodRows: {
    area: string;
    zone: string;
    visits: number;
    leads: number;
    registrations: number;
    paidRegistrations: number;
    conversionPct: number;
    revenuePkr: number;
  }[];
  campaigns: CampaignPerformanceRow[];
  revenue: RevenueBreakdownSummary;
  leads: SocialLeadRecord[];
  expenses: MarketingExpenseRecord[];
  accounts: SocialAccountRecord[];
  insights: SocialDailyInsightRecord[];
  contents: SocialContentRecord[];
  messages: SocialMessageRecord[];
  recommendations: AiRecommendationRecord[];
}

export function exportGrowthReportPdf(payload: GrowthReportExportPayload): void {
  const { settings, dateRangeLabel, funnel, zoneRows, campaigns, revenue, accounts, insights } =
    payload;
  const generatedAt = new Date().toLocaleString('en-PK', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();

  doc.setFillColor(11, 11, 16);
  doc.rect(0, 0, pageWidth, 108, 'F');
  doc.setFillColor(212, 175, 55);
  doc.rect(0, 105, pageWidth, 3, 'F');

  doc.setTextColor(212, 175, 55);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('BKTA GROWTH INTELLIGENCE & SOCIAL MEDIA PERFORMANCE REPORT', 40, 28);

  doc.setTextColor(243, 229, 171);
  doc.setFontSize(17);
  doc.text(settings.agencyName, 40, 50);

  doc.setTextColor(225, 222, 212);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(
    `NTN: ${settings.ntn}  |  Phone: ${settings.phoneDisplay}  |  ${settings.headOfficeAddress}`,
    40,
    70
  );
  doc.text(`Reporting Period: ${dateRangeLabel}  |  Generated: ${generatedAt}`, 40, 88);

  let cursorY = 128;

  // 1. Traffic & Conversion Funnel
  doc.setTextColor(20, 20, 28);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.text('1. Website Traffic & Registration Funnel', 40, cursorY);
  cursorY += 6;

  autoTable(doc, {
    startY: cursorY,
    head: [['Funnel Stage', 'Observed Count / Rate', 'Operational Note']],
    body: [
      ['Website Page Views', String(funnel.pageViews), 'Tracked aggregate page views'],
      [
        'Registration Started',
        String(funnel.registrationStarted),
        'Artists entering registration & checkout flow',
      ],
      [
        'Registration Completed',
        String(funnel.registrationCompleted),
        `Visit -> Reg: ${funnel.visitToRegPct}%`,
      ],
      [
        'Paid Registrations',
        String(funnel.paidRegistrations),
        `Reg -> Paid: ${funnel.regToPaidPct}%`,
      ],
      ['WhatsApp Clicks', String(funnel.whatsappClicks), 'Direct agency WhatsApp enquiries'],
    ],
    styles: { fontSize: 8.5, cellPadding: 4 },
    headStyles: { fillColor: [20, 20, 28], textColor: [243, 229, 171] },
    alternateRowStyles: { fillColor: [248, 246, 240] },
    margin: { left: 40, right: 40 },
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  cursorY = (doc as any).lastAutoTable.finalY + 18;

  // 2. Revenue, Expenses & Profit Intelligence
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.text('2. Earning, Expenses & Profit Summary', 40, cursorY);
  cursorY += 6;

  autoTable(doc, {
    startY: cursorY,
    head: [['Financial Line', 'Amount (PKR)', 'Classification']],
    body: [
      ['Registration Fees (Confirmed)', formatPkr(revenue.registrationFeesPkr), 'Inflow'],
      ['Certificate / Renewal Fees', formatPkr(revenue.certificateRenewalFeesPkr), 'Inflow'],
      ['Audition Fees', formatPkr(revenue.auditionFeesPkr), 'Inflow'],
      [
        'Production & Casting Cleared',
        formatPkr(revenue.productionReceivablesClearedPkr),
        'Inflow',
      ],
      ['Gross Confirmed Revenue', formatPkr(revenue.totalGrossInflowPkr), 'Total Inflow'],
      ['Marketing & Ad Spend', formatPkr(revenue.marketingExpensesPkr), 'Expense'],
      ['Other Agency Operating Outflows', formatPkr(revenue.operatingOutflowsPkr), 'Expense'],
      ['Net Profit (Confirmed)', formatPkr(revenue.netProfitPkr), 'Net Margin'],
      [
        'Outstanding Production Receivables',
        formatPkr(revenue.productionOutstandingPkr),
        'Uncollected',
      ],
      [
        'Next-Month Conservative Estimate*',
        formatPkr(revenue.nextMonthProjectedInflowPkr),
        'Projection Only',
      ],
    ],
    styles: { fontSize: 8.5, cellPadding: 4 },
    headStyles: { fillColor: [20, 20, 28], textColor: [243, 229, 171] },
    alternateRowStyles: { fillColor: [248, 246, 240] },
    margin: { left: 40, right: 40 },
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  cursorY = (doc as any).lastAutoTable.finalY + 14;
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(7.5);
  doc.setTextColor(90, 90, 100);
  doc.text(
    '*Estimates are mathematical projections based on current observed funnel rates and carry no guarantee of revenue or casting.',
    40,
    cursorY
  );
  cursorY += 18;

  if (cursorY > 640) {
    doc.addPage();
    cursorY = 48;
  }

  // 3. Karachi Zone Performance
  doc.setTextColor(20, 20, 28);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.text('3. Karachi Audience & Zone Performance', 40, cursorY);
  cursorY += 6;

  autoTable(doc, {
    startY: cursorY,
    head: [['Karachi Zone', 'Visits', 'Leads', 'Regs', 'Paid', 'Conv %', 'Revenue', 'Spend']],
    body: zoneRows.map((z) => [
      z.zone,
      String(z.visits),
      String(z.leads),
      String(z.registrations),
      String(z.paidRegistrations),
      `${z.conversionPct}%`,
      formatPkr(z.revenuePkr),
      formatPkr(z.spendPkr),
    ]),
    styles: { fontSize: 8, cellPadding: 3.5 },
    headStyles: { fillColor: [20, 20, 28], textColor: [243, 229, 171] },
    alternateRowStyles: { fillColor: [248, 246, 240] },
    margin: { left: 40, right: 40 },
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  cursorY = (doc as any).lastAutoTable.finalY + 18;
  if (cursorY > 640) {
    doc.addPage();
    cursorY = 48;
  }

  // 4. Campaign ROI & UTM Attribution
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.text('4. Campaigns, UTM Attribution & ROI', 40, cursorY);
  cursorY += 6;

  autoTable(doc, {
    startY: cursorY,
    head: [['Campaign', 'Source', 'Area', 'Spend', 'Leads', 'Paid', 'CPL', 'CPA', 'ROAS']],
    body:
      campaigns.length > 0
        ? campaigns.map((c) => [
            c.name,
            c.utmSource || c.platform,
            c.targetArea || 'All',
            formatPkr(c.spendPkr),
            String(c.leadsCount),
            String(c.paidRegistrationsCount),
            formatMetricOrNa(c.cplPkr, (v) => formatPkr(v)),
            formatMetricOrNa(c.cpaPkr, (v) => formatPkr(v)),
            formatMetricOrNa(c.roas, (v) => `${v}x`),
          ])
        : [['No campaigns logged in selected period', '—', '—', '—', '0', '0', 'N/A', 'N/A', 'N/A']],
    styles: { fontSize: 7.5, cellPadding: 3.5 },
    headStyles: { fillColor: [20, 20, 28], textColor: [243, 229, 171] },
    alternateRowStyles: { fillColor: [248, 246, 240] },
    margin: { left: 40, right: 40 },
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  cursorY = (doc as any).lastAutoTable.finalY + 18;
  if (cursorY > 640) {
    doc.addPage();
    cursorY = 48;
  }

  // 5. Social Media Channels Summary (preserving N/A when unavailable)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.text('5. Social Media Intelligence Summary (Instagram / Facebook / TikTok)', 40, cursorY);
  cursorY += 6;

  const platformRows = (['instagram', 'facebook', 'tiktok'] as const).map((plat) => {
    const acc = accounts.find((a) => a.platform === plat);
    const platInsights = insights.filter((ins) => ins.platform === plat);
    const sumNum = (pick: (r: SocialDailyInsightRecord) => number | null | undefined): string => {
      const nums = platInsights.map(pick).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
      if (nums.length === 0) return 'N/A';
      return nums.reduce((s, n) => s + n, 0).toLocaleString('en-PK');
    };
    const followers =
      acc && typeof acc.followersCount === 'number' && Number.isFinite(acc.followersCount)
        ? acc.followersCount.toLocaleString('en-PK')
        : 'N/A';
    return [
      plat.toUpperCase(),
      acc ? acc.connectionStatus.replace(/_/g, ' ').toUpperCase() : 'PENDING OAUTH',
      acc?.handle || 'Not Linked',
      followers,
      sumNum((r) => r.views),
      sumNum((r) => r.reach),
      sumNum((r) => r.impressions),
      sumNum((r) => r.engagements),
    ];
  });

  autoTable(doc, {
    startY: cursorY,
    head: [['Channel', 'Status', 'Handle', 'Followers', 'Views', 'Reach', 'Impressions', 'Engagements']],
    body: platformRows,
    styles: { fontSize: 7.5, cellPadding: 3.5 },
    headStyles: { fillColor: [20, 20, 28], textColor: [243, 229, 171] },
    alternateRowStyles: { fillColor: [248, 246, 240] },
    margin: { left: 40, right: 40 },
  });

  const stamp = new Date().toISOString().slice(0, 10);
  doc.save(`bkta-growth-social-report-${stamp}.pdf`);
}

export function exportGrowthWorkbook(
  payload: GrowthReportExportPayload,
  format: ExportFormat
): void {
  const {
    dateRangeLabel,
    funnel,
    zoneRows,
    neighborhoodRows,
    campaigns,
    revenue,
    leads,
    expenses,
    insights,
    contents,
    messages,
  } = payload;

  exportWorkbookSheets(
    `bkta-growth-social-intelligence`,
    [
      {
        name: 'Funnel_Overview',
        rows: [
          {
            'Reporting Period': dateRangeLabel,
            'Page Views': funnel.pageViews,
            'Registration Started': funnel.registrationStarted,
            'Registration Completed': funnel.registrationCompleted,
            'Paid Registrations': funnel.paidRegistrations,
            'WhatsApp Clicks': funnel.whatsappClicks,
            'Visit to Reg %': `${funnel.visitToRegPct}%`,
            'Reg to Paid %': `${funnel.regToPaidPct}%`,
          },
        ],
      },
      {
        name: 'Karachi_Zones',
        rows: zoneRows.map((z) => ({
          Zone: z.zone,
          Visits: z.visits,
          Leads: z.leads,
          Registrations: z.registrations,
          'Paid Regs': z.paidRegistrations,
          'Conversion %': `${z.conversionPct}%`,
          'Revenue (PKR)': z.revenuePkr,
          'Marketing Spend (PKR)': z.spendPkr,
          'Net Surplus (PKR)': z.netSurplusPkr,
        })),
      },
      {
        name: 'Karachi_Neighborhoods',
        rows: neighborhoodRows.map((n) => ({
          Neighborhood: n.area,
          Zone: n.zone,
          Visits: n.visits,
          Leads: n.leads,
          Registrations: n.registrations,
          'Paid Regs': n.paidRegistrations,
          'Conversion %': `${n.conversionPct}%`,
          'Revenue (PKR)': n.revenuePkr,
        })),
      },
      {
        name: 'Leads_CRM',
        rows: leads.map((l) => ({
          Name: l.fullName,
          Phone: l.phone,
          'WhatsApp Opt-In': l.whatsappOptIn ? 'Yes' : 'No',
          Platform: l.platform,
          'UTM Source': l.utmSource || '',
          'UTM Campaign': l.utmCampaign || '',
          City: l.city,
          Area: l.area || '',
          Category: l.category || '',
          Status: l.status,
          'Follow-Up Date': l.followUpDate || '',
          'Assigned Staff': l.assignedStaffName || '',
          'Artist Code': l.linkedArtistCode || '',
          'Payment Status': l.paymentStatus || '',
          Notes: l.notes || '',
        })),
      },
      {
        name: 'Campaigns_ROI',
        rows: campaigns.map((c) => ({
          Campaign: c.name,
          Platform: c.platform,
          'UTM Source': c.utmSource,
          'UTM Campaign': c.utmCampaign,
          'Target Zone': c.targetArea,
          Status: c.status,
          'Budget (PKR)': c.budgetPkr,
          'Spend (PKR)': c.spendPkr,
          Leads: c.leadsCount,
          Registrations: c.registrationsCount,
          'Paid Regs': c.paidRegistrationsCount,
          'Attributed Revenue (PKR)': c.attributedRevenuePkr,
          'CPL (PKR)': formatMetricOrNa(c.cplPkr),
          'CPA (PKR)': formatMetricOrNa(c.cpaPkr),
          ROAS: formatMetricOrNa(c.roas, (v) => `${v}x`),
        })),
      },
      {
        name: 'Revenue_Profit',
        rows: [
          {
            'Registration Fees (PKR)': revenue.registrationFeesPkr,
            'Certificate / Renewal Fees (PKR)': revenue.certificateRenewalFeesPkr,
            'Audition Fees (PKR)': revenue.auditionFeesPkr,
            'Production Cleared (PKR)': revenue.productionReceivablesClearedPkr,
            'Gross Inflow (PKR)': revenue.totalGrossInflowPkr,
            'Marketing Spend (PKR)': revenue.marketingExpensesPkr,
            'Operating Outflows (PKR)': revenue.operatingOutflowsPkr,
            'Total Outflows (PKR)': revenue.totalOutflowsPkr,
            'Net Profit (PKR)': revenue.netProfitPkr,
            'Production Outstanding (PKR)': revenue.productionOutstandingPkr,
            'Next-Month Conservative Estimate (PKR)': revenue.nextMonthProjectedInflowPkr,
            Disclaimer:
              'Projections carry no guarantee of revenue or casting.',
          },
          ...expenses.map((ex) => ({
            'Expense Date': ex.expenseDate,
            Title: ex.title,
            Category: ex.category,
            Platform: ex.platform || '',
            Area: ex.area || '',
            'Amount (PKR)': ex.amountPkr,
            Notes: ex.notes || '',
          })),
        ],
      },
      {
        name: 'Social_Insights',
        rows: insights.map((i) => ({
          Date: i.dateKey,
          Platform: i.platform.toUpperCase(),
          Followers: i.followers ?? 'N/A',
          Views: i.views ?? 'N/A',
          Reach: i.reach ?? 'N/A',
          Impressions: i.impressions ?? 'N/A',
          Engagements: i.engagements ?? 'N/A',
          'Profile Visits': i.profileVisits ?? 'N/A',
          'Link Clicks': i.linkClicks ?? 'N/A',
          'Organic Share %': i.organicSharePct ?? 'N/A',
          'Top Content': i.topContentTitle || '',
          Mode: i.sourceMode,
        })),
      },
      {
        name: 'Content_Planner',
        rows: contents.map((c) => ({
          'Scheduled For': c.scheduledFor || '',
          Platform: c.platform,
          Format: c.format,
          Title: c.title,
          Status: c.status,
          Hashtags: c.hashtags || '',
          'Media Note': c.mediaNote || '',
        })),
      },
      {
        name: 'Social_Inbox',
        rows: messages.map((m) => ({
          Platform: m.platform,
          Type: m.messageType,
          Handle: m.senderHandle,
          Phone: m.senderPhone || '',
          Area: m.area || '',
          Status: m.replyStatus,
          'Assigned To': m.assignedToName || '',
          'Linked Lead ID': m.convertedLeadId || '',
          Message: m.body,
        })),
      },
    ],
    format
  );
}
