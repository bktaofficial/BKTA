import * as XLSX from 'xlsx';
import { formatHeightDisplay } from './growthMetrics';
import type {
  ArtistPIIRecord,
  ArtistProfile,
  AuditionRecord,
  CastingCallRecord,
  ProductionBillingRecord,
  ProductionLedgerRecord,
  ProjectAssignmentRecord,
  ProjectRecord,
  TransactionRecord,
  UserProfile,
} from '../types/bkta';

export type ExportFormat = 'xlsx' | 'csv';

function csvEscapeCell(val: unknown): string {
  const s = String(val ?? '');
  if (s.includes('"') || s.includes(',') || s.includes('\n') || s.includes('\r')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function triggerTextDownload(
  filename: string,
  content: string,
  mimeType: string
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function autoFitColumns(rows: Record<string, unknown>[]): XLSX.ColInfo[] {
  if (rows.length === 0) return [];
  const keys = Object.keys(rows[0]);
  return keys.map((key) => {
    let maxLen = key.length;
    for (const row of rows.slice(0, 250)) {
      const len = String(row[key] ?? '').length;
      if (len > maxLen) maxLen = len;
    }
    return { wch: Math.min(48, Math.max(12, maxLen + 3)) };
  });
}

export function exportSheetRows(
  filenameBase: string,
  sheetName: string,
  rows: Record<string, unknown>[],
  format: ExportFormat
): void {
  const safeRows =
    rows.length > 0 ? rows : [{ Notice: 'No records matched the current export filter.' }];
  const stamp = new Date().toISOString().slice(0, 10);
  if (format === 'csv') {
    const headers = Object.keys(safeRows[0]);
    const csvLines = [
      headers.map(csvEscapeCell).join(','),
      ...safeRows.map((row) => headers.map((h) => csvEscapeCell(row[h])).join(',')),
    ];
    triggerTextDownload(
      `${filenameBase}-${stamp}.csv`,
      '\uFEFF' + csvLines.join('\r\n'),
      'text/csv;charset=utf-8;'
    );
    return;
  }

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(safeRows);
  ws['!cols'] = autoFitColumns(safeRows);
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  XLSX.writeFile(wb, `${filenameBase}-${stamp}.xlsx`);
}

export function exportWorkbookSheets(
  filenameBase: string,
  sheets: { name: string; rows: Record<string, unknown>[] }[],
  format: ExportFormat
): void {
  const stamp = new Date().toISOString().slice(0, 10);
  if (format === 'csv') {
    const sections = sheets.map(({ name, rows }) => {
      const safeRows =
        rows.length > 0 ? rows : [{ Notice: 'No records matched the current export filter.' }];
      const headers = Object.keys(safeRows[0]);
      return [
        `### ${name}`,
        headers.map(csvEscapeCell).join(','),
        ...safeRows.map((r) => headers.map((h) => csvEscapeCell(r[h])).join(',')),
      ].join('\r\n');
    });
    triggerTextDownload(
      `${filenameBase}-${stamp}.csv`,
      '\uFEFF' + sections.join('\r\n\r\n'),
      'text/csv;charset=utf-8;'
    );
    return;
  }

  const wb = XLSX.utils.book_new();
  sheets.forEach(({ name, rows }) => {
    const safeRows =
      rows.length > 0 ? rows : [{ Notice: 'No records matched the current export filter.' }];
    const ws = XLSX.utils.json_to_sheet(safeRows);
    ws['!cols'] = autoFitColumns(safeRows);
    XLSX.utils.book_append_sheet(wb, ws, name.slice(0, 31));
  });
  XLSX.writeFile(wb, `${filenameBase}-${stamp}.xlsx`);
}

export function buildFinancialTransactionRows(
  transactions: TransactionRecord[]
): Record<string, unknown>[] {
  return transactions.map((tx) => ({
    'Tx Ref': tx.txRef,
    'Date': tx.txDate,
    'Direction': tx.direction.toUpperCase(),
    'Category': tx.category.replace(/_/g, ' '),
    'Account': tx.account,
    'Party Name': tx.partyName,
    'Mobile / Wallet': tx.mobileAccount || '',
    'Amount (PKR)': tx.amountPkr,
    'Status': tx.status.toUpperCase(),
    'Notes': tx.notes || '',
    'Recorded By UID': tx.recordedBy,
    'Void Reason': tx.voidReason || '',
    'Voided By': tx.voidedBy || '',
  }));
}

export function buildIncomeExpenseSummaryRows(
  transactions: TransactionRecord[]
): Record<string, unknown>[] {
  const byCategory = new Map<
    string,
    { category: string; direction: string; count: number; completedPkr: number; pendingPkr: number }
  >();

  transactions.forEach((tx) => {
    if (tx.status === 'voided' || tx.status === 'failed') return;
    const key = `${tx.direction}:${tx.category}`;
    const current = byCategory.get(key) || {
      category: tx.category.replace(/_/g, ' '),
      direction: tx.direction.toUpperCase(),
      count: 0,
      completedPkr: 0,
      pendingPkr: 0,
    };
    current.count += 1;
    if (tx.status === 'completed') current.completedPkr += tx.amountPkr;
    else if (tx.status === 'pending') current.pendingPkr += tx.amountPkr;
    byCategory.set(key, current);
  });

  return Array.from(byCategory.values()).map((r) => ({
    'Type': r.direction,
    'Category': r.category,
    'Entries': r.count,
    'Completed (PKR)': r.completedPkr,
    'Pending (PKR)': r.pendingPkr,
    'Total (PKR)': r.completedPkr + r.pendingPkr,
  }));
}

export function buildProductionBillingRows(
  billings: ProductionBillingRecord[]
): Record<string, unknown>[] {
  return billings.map((b) => ({
    'Bill Ref': b.billRef,
    'Production House': b.productionHouseName,
    'Project Title': b.projectTitle,
    'Coordinator': b.coordinatorName || '',
    'Head Count': b.headCount,
    'Per Head Coord (PKR)': b.perHeadCoordRatePkr,
    'Coord Expense (PKR)': b.totalCoordExpensePkr,
    'Total Bill (PKR)': b.totalBillAmountPkr,
    'Cleared (PKR)': b.clearedAmountPkr,
    'Bill Status': b.billPaymentStatus.replace(/_/g, ' ').toUpperCase(),
    'Coord Payout Status': b.coordinationPayoutStatus.replace(/_/g, ' ').toUpperCase(),
    'Due Date': b.dueDate,
    'Cleared Date': b.clearedAtLabel || '',
  }));
}

export function buildArtistRows(
  artists: ArtistProfile[],
  piiMap: Record<string, ArtistPIIRecord>,
  includePii: boolean,
  users: UserProfile[] = []
): Record<string, unknown>[] {
  const userByUid = new Map<string, UserProfile>();
  users.forEach((u) => {
    if (u.uid) userByUid.set(u.uid, u);
  });

  return artists.map((a) => {
    const pii = a.id ? piiMap[a.id] : piiMap[a.uid];
    const usr = userByUid.get(a.uid);
    return {
      'Artist ID': a.artistCode,
      'Full Name': a.fullName,
      'City': a.city,
      'Area': a.area || '',
      'Age': a.age,
      'Gender': a.gender,
      'Height (ft)': formatHeightDisplay(a.heightFeet, a.heightCm),
      'Weight (kg)': a.weightKg ?? '',
      'Dialogue Type': a.dialogueType,
      'UTM Source': a.utmSource || 'direct',
      'UTM Campaign': a.utmCampaign || '',
      'Experience Tier': a.experienceTier,
      'Growth Tier': a.growthTier,
      'Categories': (a.categories || []).join(', '),
      'Skills': (a.skills || []).join(', '),
      'Languages': (a.languages || []).join(', '),
      'Verification Status': a.verificationStatus,
      'Fee Status': a.registrationFeeStatus,
      'Fee Amount (PKR)': a.registrationFeeAmount ?? '',
      'Payment Method': a.paymentMethod || '',
      'Discount (PKR)': a.discountAppliedPkr ?? 0,
      'Shoots Completed': a.shootsCompleted,
      'Rating': a.rating,
      'App Rating Points': a.appRatingPoints ?? 0,
      'Total Earned (PKR)': a.totalEarned,
      'Total Paid (PKR)': a.totalPaid,
      'Referrals': a.referredCount || 0,
      'Referral Earnings (PKR)': a.referralEarningsPkr || 0,
      'Audition Date': a.auditionDate || '',
      'Availability': a.available ? 'Available' : 'Busy',
      ...(includePii
        ? {
            'Email': pii?.email || usr?.email || '',
            'Mobile 1': pii?.mobile1 || '',
            'WhatsApp': pii?.mobile1Whatsapp ? 'Yes' : 'No',
            'Mobile 2': pii?.mobile2 || '',
            'Father / Husband': pii?.fatherOrHusbandName || '',
            'DOB': pii?.dob || '',
            'CNIC / B-Form': pii?.cnic || pii?.maskedCnic || '',
            'Residential Address': pii?.residentialAddress || '',
            'Guardian Name': pii?.guardianName || '',
            'Guardian CNIC': pii?.guardianCnic || '',
          }
        : {}),
    };
  });
}

export function buildProjectRows(projects: ProjectRecord[]): Record<string, unknown>[] {
  return projects.map((p) => ({
    'Project Code': p.projectCode,
    'Title': p.title,
    'Production House': p.productionHouse,
    'City': p.city,
    'Shoot Date': p.shootDate,
    'Call Time': p.callTime || '',
    'Required Cast': p.requiredCount,
    'Senior %': p.seniorRatioPct,
    'Fresh %': p.freshRatioPct,
    'Production Rate (PKR)': p.productionRatePkr,
    'Artist Rate (PKR)': p.artistRatePkr,
    'Project Status': p.status,
    'Invoice Status': p.invoiceStatus,
    'Total Billed (PKR)': p.totalBilledPkr ?? 0,
    'Total Received (PKR)': p.totalReceivedPkr ?? 0,
    'Location': p.locationAddress || '',
    'Notes': p.notes || '',
  }));
}

export function buildAssignmentRows(
  assignments: ProjectAssignmentRecord[]
): Record<string, unknown>[] {
  return assignments.map((a) => ({
    'Project Title': a.projectTitle,
    'Production House': a.productionHouse,
    'Shoot Date': a.shootDate,
    'Artist Code': a.artistCode || '',
    'Artist Name': a.artistName,
    'Experience Tier': a.experienceTier,
    'Role': a.roleLabel || '',
    'Offer Status': a.offerStatus,
    'Shoot Attendance': a.attendanceStatus,
    'AD Rating': a.adRating ?? '',
    'Artist Rate (PKR)': a.artistRatePkr,
    'Production Rate (PKR)': a.productionRatePkr,
    'Payout Status': a.payoutStatus,
    'Payout Ref': a.payoutRef || '',
    'WhatsApp Dispatch': a.whatsappStatus || '',
  }));
}

export function buildAuditionRows(auditions: AuditionRecord[]): Record<string, unknown>[] {
  return auditions.map((au) => ({
    'Artist Code': au.artistCode,
    'Artist Name': au.artistName,
    'Audition Date': au.auditionDate,
    'Time Slot': au.auditionTime || '',
    'Studio Location': au.studioLocation,
    'Officer': au.officerName,
    'Status': au.status,
    'Video Clip URL': au.videoClipUrl || '',
    'Notes': au.notes || '',
  }));
}

export function buildCastingCallRows(calls: CastingCallRecord[]): Record<string, unknown>[] {
  return calls.map((c) => ({
    'Title': c.title,
    'Production House': c.productionHouse,
    'Project Type': c.projectType,
    'City': c.city,
    'Dialogue': c.roleType,
    'Required Count': c.requiredCount,
    'Shoot Date': c.shootDate || '',
    'Visibility': c.visibility,
    'Status': c.status,
    'Description': c.description || '',
  }));
}

export function buildProductionLedgerRows(
  ledgers: ProductionLedgerRecord[]
): Record<string, unknown>[] {
  return ledgers.map((l) => ({
    'Type': l.entityType.replace(/_/g, ' '),
    'Entity Name': l.name,
    'Contact Person': l.contactPerson,
    'Phone': l.contactPhone,
    'Email': l.contactEmail || '',
    'City': l.city,
    'Per Head Coord (PKR)': l.defaultPerHeadCoordPkr,
    'Total Billed (PKR)': l.totalBilledPkr,
    'Total Cleared (PKR)': l.totalClearedPkr,
    'Coord Expense (PKR)': l.totalCoordExpensePkr,
    'Coord Paid (PKR)': l.totalCoordPaidPkr,
  }));
}
