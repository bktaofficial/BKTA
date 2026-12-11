import { useMemo, useState, type FormEvent } from 'react';
import {
  collection,
  doc,
  getDoc,
  increment,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Ban,
  Download,
  FileDown,
  Gift,
  Landmark,
  Printer,
  RotateCcw,
  ShieldAlert,
  Wallet,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../firebase';
import { useCompanySettings } from '../../context/CompanySettingsContext';
import {
  buildFinancialTransactionRows,
  buildIncomeExpenseSummaryRows,
  exportSheetRows,
  exportWorkbookSheets,
} from '../../utils/exportSpreadsheets';
import {
  BKTA_AGENCY_INFO,
  FINANCIAL_ACCOUNTS,
  formatPkr,
  safeTruncate,
  type ArtistProfile,
  type FinancialAccount,
  type ProjectAssignmentRecord,
  type ProjectRecord,
  type TransactionCategory,
  type TransactionRecord,
} from '../../types/bkta';

interface DailyAccountsModuleProps {
  currentUserUid: string;
  currentUserEmail?: string;
  isSuperAdmin?: boolean;
  isOwner?: boolean;
  canWriteAccounts?: boolean;
  transactions: TransactionRecord[];
  projects: ProjectRecord[];
  assignments: ProjectAssignmentRecord[];
  artists?: ArtistProfile[];
  onRefresh: () => Promise<void>;
}

const EXPENSE_CATEGORIES: { value: TransactionCategory; label: string }[] = [
  { value: 'office_rent', label: 'Office Rent' },
  { value: 'staff_salary', label: 'Staff Salaries' },
  { value: 'utilities', label: 'Utilities (Electric / Internet)' },
  { value: 'marketing', label: 'Marketing & Ads' },
  { value: 'onset_conveyance_food', label: 'On-Set Conveyance & Food' },
  { value: 'studio_equipment', label: 'Studio Equipment' },
  { value: 'production_coordination_expense', label: 'Production Coordination Expense' },
  { value: 'misc_expense', label: 'Miscellaneous Expense' },
];

const CATEGORY_LABELS: Record<TransactionCategory, string> = {
  registration_fee: 'Registration Fee',
  certificate_fee: 'Certificate Fee',
  audition_fee: 'Audition / Portfolio Fee',
  production_receivable: 'Production Receivable',
  artist_payout: 'Artist Payout',
  referral_commission: 'Referral Commission (PKR 100)',
  production_coordination_expense: 'Production Coordination Expense',
  office_rent: 'Office Rent',
  staff_salary: 'Staff Salary',
  utilities: 'Utilities',
  marketing: 'Marketing & Ads',
  onset_conveyance_food: 'On-Set Conveyance & Food',
  studio_equipment: 'Studio Equipment',
  misc_expense: 'Misc Expense',
};

export function DailyAccountsModule({
  currentUserUid,
  currentUserEmail,
  isSuperAdmin = false,
  isOwner = false,
  canWriteAccounts,
  transactions,
  projects,
  assignments,
  artists = [],
  onRefresh,
}: DailyAccountsModuleProps) {
  const { settings } = useCompanySettings();
  const canWrite = canWriteAccounts ?? (isSuperAdmin || !isOwner);
  const canVoid = isSuperAdmin;

  const [subTab, setSubTab] = useState<'ledger' | 'payouts' | 'receivables' | 'expenses'>('ledger');
  const [filterMonth, setFilterMonth] = useState('');
  const [filterAccount, setFilterAccount] = useState<string>('ALL');
  const [filterProjectId, setFilterProjectId] = useState<string>('ALL');
  const [ledgerStatusFilter, setLedgerStatusFilter] = useState<
    'all' | 'all_history' | 'completed' | 'voided'
  >('all');

  // Expense entry form
  const [expCategory, setExpCategory] = useState<TransactionCategory>('onset_conveyance_food');
  const [expAccount, setExpAccount] = useState<FinancialAccount>('Petty Cash');
  const [expAmount, setExpAmount] = useState(1500);
  const [expParty, setExpParty] = useState('');
  const [expProjectId, setExpProjectId] = useState('');
  const [expDate, setExpDate] = useState(new Date().toISOString().slice(0, 10));
  const [expNotes, setExpNotes] = useState('');

  // Payout mode & account
  const [payoutAccount, setPayoutAccount] = useState<FinancialAccount>('JazzCash Merchant');
  const [payoutRefInput, setPayoutRefInput] = useState('');

  // Receivable collection form
  const [recvProjectId, setRecvProjectId] = useState('');
  const [recvAccount, setRecvAccount] = useState<FinancialAccount>('Meezan Bank');
  const [recvAmount, setRecvAmount] = useState(0);
  const [recvRef, setRecvRef] = useState('');

  // Super Admin Void Modal
  const [voidTargetTx, setVoidTargetTx] = useState<TransactionRecord | null>(null);
  const [voidReasonInput, setVoidReasonInput] = useState('');

  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const completedTx = useMemo(
    () => transactions.filter((t) => t.status === 'completed'),
    [transactions]
  );

  const voidedTx = useMemo(
    () => transactions.filter((t) => t.status === 'voided'),
    [transactions]
  );

  const pendingInflows = useMemo(
    () => transactions.filter((t) => t.status === 'pending' && t.direction === 'inflow'),
    [transactions]
  );

  const pendingReferralArtists = useMemo(
    () =>
      artists.filter(
        (a) =>
          a.registrationFeeStatus === 'paid' &&
          Boolean(a.referredByUid) &&
          a.referredByUid !== a.uid &&
          !a.referralRewardPaid
      ),
    [artists]
  );

  // Live Account Balances across JazzCash, Easypaisa, Meezan, HBL, Petty Cash (strictly excludes voided)
  const accountBalances = useMemo(() => {
    const map: Record<FinancialAccount, { inflow: number; outflow: number; balance: number }> = {
      'JazzCash Merchant': { inflow: 0, outflow: 0, balance: 0 },
      'Easypaisa Merchant': { inflow: 0, outflow: 0, balance: 0 },
      'Meezan Bank': { inflow: 0, outflow: 0, balance: 0 },
      HBL: { inflow: 0, outflow: 0, balance: 0 },
      'Petty Cash': { inflow: 0, outflow: 0, balance: 0 },
    };
    for (const tx of completedTx) {
      const slot = map[tx.account];
      if (!slot) continue;
      if (tx.direction === 'inflow') slot.inflow += tx.amountPkr;
      else slot.outflow += tx.amountPkr;
      slot.balance = slot.inflow - slot.outflow;
    }
    return map;
  }, [completedTx]);

  const filteredTx = useMemo(() => {
    return transactions.filter((tx) => {
      if (
        ledgerStatusFilter !== 'all_history' &&
        (tx.status === 'pending' || tx.status === 'failed')
      ) {
        return false;
      }
      if (ledgerStatusFilter === 'completed' && tx.status !== 'completed') return false;
      if (ledgerStatusFilter === 'voided' && tx.status !== 'voided') return false;
      if (filterMonth && !tx.txDate.startsWith(filterMonth)) return false;
      if (filterAccount !== 'ALL' && tx.account !== filterAccount) return false;
      if (filterProjectId !== 'ALL' && tx.projectId !== filterProjectId) return false;
      return true;
    });
  }, [transactions, ledgerStatusFilter, filterMonth, filterAccount, filterProjectId]);

  const completedFilteredTx = useMemo(
    () => filteredTx.filter((t) => t.status === 'completed'),
    [filteredTx]
  );

  const summary = useMemo(() => {
    let totalInflow = 0;
    let totalOutflow = 0;
    let artistPayoutsPaid = 0;
    let operatingExpenses = 0;
    let referralCommissionPaid = 0;
    let referralCount = 0;
    let coordExpensesPaid = 0;

    for (const tx of completedFilteredTx) {
      if (tx.direction === 'inflow') {
        totalInflow += tx.amountPkr;
      } else {
        totalOutflow += tx.amountPkr;
        if (tx.category === 'artist_payout') {
          artistPayoutsPaid += tx.amountPkr;
        } else if (tx.category === 'referral_commission') {
          referralCommissionPaid += tx.amountPkr;
          referralCount += 1;
        } else {
          operatingExpenses += tx.amountPkr;
          if (tx.category === 'production_coordination_expense') {
            coordExpensesPaid += tx.amountPkr;
          }
        }
      }
    }
    const netProfit = totalInflow - totalOutflow;
    return {
      totalInflow,
      totalOutflow,
      artistPayoutsPaid,
      operatingExpenses,
      referralCommissionPaid,
      referralCount,
      coordExpensesPaid,
      netProfit,
    };
  }, [completedFilteredTx]);

  const unpaidAssignments = useMemo(
    () => assignments.filter((a) => a.payoutStatus === 'earned_unpaid'),
    [assignments]
  );

  const pendingPayableTotal = useMemo(
    () => unpaidAssignments.reduce((sum, a) => sum + a.artistRatePkr, 0),
    [unpaidAssignments]
  );

  const receivableProjects = useMemo(
    () => projects.filter((p) => (p.totalBilledPkr || 0) > (p.totalReceivedPkr || 0)),
    [projects]
  );

  const totalPendingReceivable = useMemo(
    () =>
      receivableProjects.reduce(
        (sum, p) => sum + Math.max(0, (p.totalBilledPkr || 0) - (p.totalReceivedPkr || 0)),
        0
      ),
    [receivableProjects]
  );

  async function handleRecordExpense(e: FormEvent) {
    e.preventDefault();
    if (!canWrite || !expParty.trim() || expAmount <= 0) return;
    setBusy(true);
    setStatusMsg(null);
    const txRef = `BKTA-EXP-${Date.now().toString(36).toUpperCase()}`;
    try {
      await setDoc(doc(collection(db, 'transactions'), txRef), {
        txRef,
        direction: 'outflow',
        category: expCategory,
        account: expAccount,
        amountPkr: Math.round(expAmount),
        status: 'completed',
        projectId: expProjectId || '',
        partyName: safeTruncate(expParty, 160),
        notes: safeTruncate(expNotes || 'Operational expense voucher', 500),
        txDate: expDate,
        recordedBy: currentUserUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setExpParty('');
      setExpNotes('');
      setStatusMsg(`Expense logged (${txRef}) from ${expAccount}.`);
      await onRefresh();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `transactions/${txRef}`);
    } finally {
      setBusy(false);
    }
  }

  async function payAssignmentList(list: ProjectAssignmentRecord[], customRefPrefix: string) {
    if (!canWrite || list.length === 0) return;
    setBusy(true);
    setStatusMsg(null);
    const txDate = new Date().toISOString().slice(0, 10);
    try {
      for (const a of list) {
        if (!a.id) continue;
        const txRef = `${customRefPrefix}-${a.artistCode || a.artistId.slice(0, 6)}-${Date.now()
          .toString(36)
          .slice(-4)
          .toUpperCase()}`;

        await setDoc(doc(collection(db, 'transactions'), txRef), {
          txRef,
          direction: 'outflow',
          category: 'artist_payout',
          account: payoutAccount,
          amountPkr: Math.round(a.artistRatePkr),
          status: 'completed',
          artistId: a.artistId,
          artistUid: a.artistUid,
          projectId: a.projectId,
          partyName: safeTruncate(a.artistName, 160),
          notes: `Artist payout for ${a.projectTitle} (${a.shootDate})`,
          txDate,
          recordedBy: currentUserUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        await updateDoc(doc(db, 'assignments', a.id), {
          payoutStatus: 'paid',
          payoutRef: txRef,
          payoutMode: payoutAccount,
          updatedAt: serverTimestamp(),
        });

        await updateDoc(doc(db, 'artists', a.artistId), {
          totalPaid: increment(Math.round(a.artistRatePkr)),
          updatedAt: serverTimestamp(),
        });
      }
      setStatusMsg(`Paid ${list.length} artist(s) via ${payoutAccount}. Artist ledgers updated live.`);
      setPayoutRefInput('');
      await onRefresh();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'transactions');
    } finally {
      setBusy(false);
    }
  }

  async function handleRecordReceivable(e: FormEvent) {
    e.preventDefault();
    if (!canWrite) return;
    const proj = projects.find((p) => p.id === recvProjectId);
    if (!proj || !proj.id || recvAmount <= 0) return;
    setBusy(true);
    setStatusMsg(null);
    const txRef = recvRef.trim() || `BKTA-REC-${Date.now().toString(36).toUpperCase()}`;
    const txDate = new Date().toISOString().slice(0, 10);
    try {
      await setDoc(doc(collection(db, 'transactions'), txRef), {
        txRef,
        direction: 'inflow',
        category: 'production_receivable',
        account: recvAccount,
        amountPkr: Math.round(recvAmount),
        status: 'completed',
        projectId: proj.id,
        partyName: safeTruncate(proj.productionHouse, 160),
        notes: `Production receivable for ${proj.title} (${proj.projectCode})`,
        txDate,
        recordedBy: currentUserUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const nextReceived = (proj.totalReceivedPkr || 0) + Math.round(recvAmount);
      const nextInvoiceStatus =
        nextReceived >= (proj.totalBilledPkr || 0) ? 'paid' : 'billed';

      await updateDoc(doc(db, 'projects', proj.id), {
        totalReceivedPkr: nextReceived,
        invoiceStatus: nextInvoiceStatus,
        updatedAt: serverTimestamp(),
      });

      setStatusMsg(`Recorded ${formatPkr(recvAmount)} inflow from ${proj.productionHouse}.`);
      setRecvAmount(0);
      setRecvRef('');
      await onRefresh();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `projects/${proj.id}`);
    } finally {
      setBusy(false);
    }
  }

  function resolvePaymentMethod(account: FinancialAccount): 'JazzCash' | 'Easypaisa' | 'Cash' | 'Bank' {
    if (account === 'JazzCash Merchant') return 'JazzCash';
    if (account === 'Easypaisa Merchant') return 'Easypaisa';
    if (account === 'Petty Cash') return 'Cash';
    return 'Bank';
  }

  async function handleConfirmPendingPayment(tx: TransactionRecord) {
    if (!canWrite) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      await updateDoc(doc(db, 'transactions', tx.txRef), {
        status: 'completed',
        notes: safeTruncate(`${tx.notes || tx.account} · Confirmed by Accounts Desk`, 500),
        updatedAt: serverTimestamp(),
      });

      let certUnlocked = false;
      if (tx.artistId && tx.category === 'registration_fee') {
        await updateDoc(doc(db, 'artists', tx.artistId), {
          registrationFeeStatus: 'paid',
          registrationFeeAmount: tx.amountPkr,
          paymentMethod: resolvePaymentMethod(tx.account),
          updatedAt: serverTimestamp(),
        });
      } else if (tx.artistId && tx.category === 'certificate_fee') {
        const matchedArtist = artists.find((a) => a.id === tx.artistId);
        if (matchedArtist?.artistCode) {
          await updateDoc(doc(db, 'public_verifications', matchedArtist.artistCode), {
            certificateIssued: true,
            updatedAt: serverTimestamp(),
          });
          certUnlocked = true;
        }
      }

      setStatusMsg(
        `Confirmed ${formatPkr(tx.amountPkr)} (${tx.account}) from ${tx.partyName}.${
          certUnlocked ? ' Experience Certificate unlocked.' : ''
        }`
      );
      await onRefresh();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `transactions/${tx.txRef}`);
    } finally {
      setBusy(false);
    }
  }

  async function handlePayReferral(artist: ArtistProfile) {
    if (!canWrite || !artist.id || !artist.referredByUid || artist.referredByUid === artist.uid) {
      return;
    }
    setBusy(true);
    setStatusMsg(null);
    const txDate = new Date().toISOString().slice(0, 10);
    const refTxId = `BKTA-REF-${artist.uid}`;
    try {
      const refTxDoc = doc(db, 'transactions', refTxId);
      const existingRefSnap = await getDoc(refTxDoc);
      if (!existingRefSnap.exists()) {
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
          partyName: safeTruncate(
            referrer?.fullName || artist.referredByCode || 'Referrer',
            160
          ),
          notes: `Referral commission (${artist.referredByCode || 'BKTA'}) for ${artist.artistCode}`,
          txDate,
          recordedBy: currentUserUid,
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

      setStatusMsg(
        `Paid ${formatPkr(BKTA_AGENCY_INFO.referralCommissionPkr)} referral commission (${artist.referredByCode || 'Referrer'}) for ${artist.fullName}.`
      );
      await onRefresh();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `transactions/${refTxId}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmVoidTransaction(e: FormEvent) {
    e.preventDefault();
    if (!canVoid || !voidTargetTx || voidReasonInput.trim().length < 3) return;
    setBusy(true);
    setStatusMsg(null);
    const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');
    try {
      await updateDoc(doc(db, 'transactions', voidTargetTx.txRef), {
        status: 'voided',
        voidReason: safeTruncate(voidReasonInput, 300),
        voidedBy: safeTruncate(currentUserEmail || currentUserUid, 160),
        voidedAtLabel: stamp,
        updatedAt: serverTimestamp(),
      });
      setStatusMsg(
        `Entry ${voidTargetTx.txRef} reversed & locked in Reversed / Voided audit trail (Reason: ${voidReasonInput.trim()}).`
      );
      setVoidTargetTx(null);
      setVoidReasonInput('');
      await onRefresh();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `transactions/${voidTargetTx.txRef}`);
    } finally {
      setBusy(false);
    }
  }

  function csvCell(val: string | number | undefined | null): string {
    const str = val == null ? '' : String(val);
    return `"${str.replace(/"/g, '""')}"`;
  }

  function triggerCsvDownload(filename: string, lines: string[]) {
    const csvContent = '\uFEFF' + lines.join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  }

  function exportLedgerSummaryCsv() {
    const todayStr = new Date().toISOString().slice(0, 10);
    const activeProjectTitle =
      filterProjectId === 'ALL'
        ? 'All Projects & General'
        : projects.find((p) => p.id === filterProjectId)?.title || filterProjectId;

    const lines: string[] = [
      [csvCell(settings.agencyName), csvCell('Financial Ledgers & Cashbook Summary')].join(','),
      [
        csvCell(`Generated: ${todayStr}`),
        csvCell(`Month: ${filterMonth || 'All'}`),
        csvCell(`Account: ${filterAccount}`),
        csvCell(`Project: ${activeProjectTitle}`),
      ].join(','),
      '',
      ['SECTION 1: LIVE BANK & WALLET CASHBOOK'].map(csvCell).join(','),
      ['Account_Name', 'Total_Inflow_PKR', 'Total_Outflow_PKR', 'Net_Balance_PKR'].join(','),
      ...FINANCIAL_ACCOUNTS.map((acct) => {
        const st = accountBalances[acct];
        return [csvCell(acct), String(st.inflow), String(st.outflow), String(st.balance)].join(',');
      }),
      '',
      ['SECTION 2: KIA AYA / KIA GAYA P&L SUMMARY (FILTERED SCOPE)'].map(csvCell).join(','),
      ['Metric', 'Amount_PKR'].join(','),
      [csvCell('Total Inflow (Kia Aya)'), String(summary.totalInflow)].join(','),
      [csvCell('Artist Payouts Paid (Kia Gaya)'), String(summary.artistPayoutsPaid)].join(','),
      [csvCell('Operating & Coordination Expenses'), String(summary.operatingExpenses)].join(','),
      [
        csvCell(
          `Referral Commissions (${summary.referralCount} x PKR ${BKTA_AGENCY_INFO.referralCommissionPkr})`
        ),
        String(summary.referralCommissionPaid),
      ].join(','),
      [csvCell('Net Profit / Surplus'), String(summary.netProfit)].join(','),
      [csvCell('Pending Owed to Artists'), String(pendingPayableTotal)].join(','),
      [csvCell('Pending Client Receivables'), String(totalPendingReceivable)].join(','),
      '',
      ['SECTION 3: PENDING ARTIST PAYABLES'].map(csvCell).join(','),
      ['Artist_Code', 'Artist_Name', 'Project_Title', 'Shoot_Date', 'Payable_Amount_PKR'].join(','),
      ...(unpaidAssignments.length === 0
        ? [csvCell('No unpaid artist payouts')]
        : unpaidAssignments.map((a) =>
            [
              csvCell(a.artistCode || a.artistId),
              csvCell(a.artistName),
              csvCell(a.projectTitle),
              csvCell(a.shootDate),
              String(a.artistRatePkr),
            ].join(',')
          )),
      '',
      ['SECTION 4: PENDING PRODUCTION CLIENT RECEIVABLES'].map(csvCell).join(','),
      [
        'Project_Code',
        'Project_Title',
        'Production_House',
        'Total_Billed_PKR',
        'Total_Received_PKR',
        'Balance_Due_PKR',
      ].join(','),
      ...(receivableProjects.length === 0
        ? [csvCell('No pending production receivables')]
        : receivableProjects.map((p) => {
            const billed = p.totalBilledPkr || 0;
            const rec = p.totalReceivedPkr || 0;
            return [
              csvCell(p.projectCode),
              csvCell(p.title),
              csvCell(p.productionHouse),
              String(billed),
              String(rec),
              String(Math.max(0, billed - rec)),
            ].join(',');
          })),
    ];

    triggerCsvDownload(`bkta-financial-ledgers-${todayStr}.csv`, lines);
  }

    function exportWorkbookFile(
      format: 'xlsx' | 'csv',
      scope: 'filtered' | 'full',
      dataset: 'ledger' | 'transactions'
    ) {
      const todayStr = new Date().toISOString().slice(0, 10);
      const targetTx = scope === 'full' ? transactions : filteredTx;

      if (dataset === 'transactions') {
        const rows = buildFinancialTransactionRows(targetTx);
        exportSheetRows(
          `bkta-transactions-${scope}-${todayStr}`,
          'Transactions',
          rows,
          format
        );
        return;
      }

      if (format === 'csv') {
        if (scope === 'full') {
          const allSummaryRows = buildIncomeExpenseSummaryRows(transactions);
          exportSheetRows(
            `bkta-income-expense-full-${todayStr}`,
            'Income_Expense_Report',
            allSummaryRows,
            'csv'
          );
          return;
        }
        exportLedgerSummaryCsv();
        return;
      }

      const activeBalancesRows = FINANCIAL_ACCOUNTS.map((acct) => {
        const acctTx = targetTx.filter((t) => t.account === acct && t.status === 'completed');
        const inflow = acctTx
          .filter((t) => t.direction === 'inflow')
          .reduce((s, t) => s + t.amountPkr, 0);
        const outflow = acctTx
          .filter((t) => t.direction === 'outflow')
          .reduce((s, t) => s + t.amountPkr, 0);
        return {
          Account: acct,
          Inflow_PKR: inflow,
          Outflow_PKR: outflow,
          Net_Balance_PKR: inflow - outflow,
        };
      });

      const summaryRows = buildIncomeExpenseSummaryRows(targetTx);
      const txRows = buildFinancialTransactionRows(targetTx);
      const payableRows = unpaidAssignments.map((a) => ({
        Artist_Code: a.artistCode || a.artistId,
        Artist_Name: a.artistName,
        Project_Title: a.projectTitle,
        Shoot_Date: a.shootDate,
        Payable_PKR: a.artistRatePkr,
      }));
      const receivableRows = receivableProjects.map((p) => ({
        Project_Code: p.projectCode,
        Project_Title: p.title,
        Production_House: p.productionHouse,
        Total_Billed_PKR: p.totalBilledPkr || 0,
        Total_Received_PKR: p.totalReceivedPkr || 0,
        Balance_Due_PKR: Math.max(0, (p.totalBilledPkr || 0) - (p.totalReceivedPkr || 0)),
      }));

      exportWorkbookSheets(
        `bkta-financial-ledgers-${scope}-${todayStr}`,
        [
          { name: 'Income_Expense_Summary', rows: summaryRows },
          { name: 'Account_Balances', rows: activeBalancesRows },
          { name: 'Transaction_History', rows: txRows },
          { name: 'Artist_Payables', rows: payableRows },
          { name: 'Client_Receivables', rows: receivableRows },
        ],
        'xlsx'
      );
    }

  function exportPdf() {
    const docPdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const todayStr = new Date().toISOString().slice(0, 10);
    const activeProjectTitle =
      filterProjectId === 'ALL'
        ? 'All Projects & General'
        : projects.find((p) => p.id === filterProjectId)?.title || filterProjectId;

    // Header band
    docPdf.setFillColor(11, 11, 15);
    docPdf.rect(0, 0, 210, 34, 'F');
    docPdf.setDrawColor(212, 175, 55);
    docPdf.setLineWidth(0.8);
    docPdf.line(12, 33, 198, 33);

    docPdf.setTextColor(212, 175, 55);
    docPdf.setFont('helvetica', 'bold');
    docPdf.setFontSize(14);
    docPdf.text(settings.agencyName, 14, 12);

    docPdf.setTextColor(247, 243, 232);
    docPdf.setFont('helvetica', 'normal');
    docPdf.setFontSize(8.5);
    docPdf.text(settings.headOfficeAddress, 14, 18.5);
    docPdf.text(
      `Tel / Official WhatsApp: ${settings.phoneDisplay} · NTN: ${settings.ntn}`,
      14,
      24
    );
    docPdf.setTextColor(243, 229, 171);
    docPdf.text(`Daily Financial Report & Ledger · Generated ${todayStr}`, 14, 29.5);

    // Active Filters Summary
    docPdf.setTextColor(40, 40, 40);
    docPdf.setFont('helvetica', 'bold');
    docPdf.setFontSize(10);
    docPdf.text('Report Scope & Financial Summary', 14, 42);

    docPdf.setFont('helvetica', 'normal');
    docPdf.setFontSize(8.5);
    docPdf.text(
      `Month: ${filterMonth || 'All Months'}  |  Account: ${filterAccount}  |  Project: ${activeProjectTitle}  |  Status: ${ledgerStatusFilter.toUpperCase()}`,
      14,
      47.5
    );

    // Summary Table
    autoTable(docPdf, {
      startY: 51,
      head: [['Financial Metric', 'Amount (PKR)']],
      body: [
        ['Total Inflow (Kia Aya)', formatPkr(summary.totalInflow)],
        ['Artist Payouts Paid (Kia Gaya)', formatPkr(summary.artistPayoutsPaid)],
        ['Operating & Coordination Expenses', formatPkr(summary.operatingExpenses)],
        [
          `Referral Commissions (${summary.referralCount} x PKR ${BKTA_AGENCY_INFO.referralCommissionPkr})`,
          formatPkr(summary.referralCommissionPaid),
        ],
        ['Net Profit / Surplus', formatPkr(summary.netProfit)],
        ['Pending Owed to Artists', formatPkr(pendingPayableTotal)],
        ['Pending Client Receivables', formatPkr(totalPendingReceivable)],
      ],
      theme: 'grid',
      headStyles: { fillColor: [17, 17, 22], textColor: [243, 229, 171], fontSize: 8.5 },
      bodyStyles: { fontSize: 8.5, textColor: [20, 20, 25] },
      columnStyles: { 1: { halign: 'right', fontStyle: 'bold' } },
      margin: { left: 14, right: 14 },
    });

    const afterSummaryY =
      ((docPdf as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ||
        95) + 7;

    docPdf.setFont('helvetica', 'bold');
    docPdf.setFontSize(10);
    docPdf.setTextColor(30, 30, 35);
    docPdf.text('Live Bank & Wallet Balances', 14, afterSummaryY);

    autoTable(docPdf, {
      startY: afterSummaryY + 3,
      head: [['Account / Wallet', 'Total Inflow', 'Total Outflow', 'Net Balance']],
      body: FINANCIAL_ACCOUNTS.map((acct) => {
        const st = accountBalances[acct];
        return [
          acct,
          formatPkr(st.inflow),
          formatPkr(st.outflow),
          formatPkr(st.balance),
        ];
      }),
      theme: 'striped',
      headStyles: { fillColor: [17, 17, 22], textColor: [243, 229, 171], fontSize: 8 },
      bodyStyles: { fontSize: 8 },
      columnStyles: {
        1: { halign: 'right' },
        2: { halign: 'right' },
        3: { halign: 'right', fontStyle: 'bold' },
      },
      margin: { left: 14, right: 14 },
    });

    const afterBalY =
      ((docPdf as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ||
        140) + 8;

    docPdf.setFont('helvetica', 'bold');
    docPdf.setFontSize(10);
    docPdf.text(`Ledger Transactions (${filteredTx.length} Entries)`, 14, afterBalY);

    autoTable(docPdf, {
      startY: afterBalY + 3,
      head: [['Date', 'Ref', 'Category / Status', 'Account', 'Party & Notes', 'Amount']],
      body:
        filteredTx.length === 0
          ? [['—', '—', 'No entries for selected filter', '—', '—', 'PKR 0']]
          : filteredTx.map((tx) => {
              const catLabel = CATEGORY_LABELS[tx.category] || tx.category.replace(/_/g, ' ');
              const statusSuffix = tx.status === 'voided' ? ' [VOIDED]' : '';
              const sign = tx.direction === 'inflow' ? '+' : '-';
              return [
                tx.txDate,
                tx.txRef,
                `${catLabel}${statusSuffix}`,
                tx.account,
                [tx.partyName, tx.notes || ''].filter(Boolean).join(' · ').slice(0, 70),
                `${sign} ${formatPkr(tx.amountPkr)}`,
              ];
            }),
      theme: 'grid',
      headStyles: { fillColor: [17, 17, 22], textColor: [243, 229, 171], fontSize: 7.5 },
      bodyStyles: { fontSize: 7.5, textColor: [20, 20, 25] },
      columnStyles: {
        0: { cellWidth: 20 },
        1: { cellWidth: 28 },
        5: { halign: 'right', fontStyle: 'bold', cellWidth: 26 },
      },
      margin: { left: 14, right: 14 },
    });

    docPdf.save(`bkta-daily-accounts-${todayStr}.pdf`);
  }

  return (
    <div className="space-y-6">
      {!canWrite && (
        <div className="no-print border border-[#D4AF37]/40 bg-[#D4AF37]/10 px-4 py-3 text-xs text-[#F3E5AB] flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 text-[#D4AF37] shrink-0" />
          <span>
            Executive Read-Only Financial Audit · Recording new ledger settlements or voiding entries
            is reserved for Accounts Officers &amp; Super Admin ({settings.superAdminName}).
          </span>
        </div>
      )}

      {/* Live Bank & Mobile Wallet Balances */}
      <div>
        <div className="text-xs uppercase tracking-[0.2em] text-[#D4AF37] font-semibold mb-3 flex items-center gap-2">
          <Landmark className="w-4 h-4" /> Live Bank &amp; Wallet Cashbook
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {FINANCIAL_ACCOUNTS.map((acct) => {
            const st = accountBalances[acct];
            return (
              <div
                key={acct}
                className="bkta-glass border border-[#D4AF37]/25 border-t-2 border-t-[#D4AF37] p-4"
              >
                <div className="text-xs text-[#A8A6B3]">{acct}</div>
                <div className="font-display text-2xl font-bold text-[#F3E5AB] tabular-nums mt-1">
                  {formatPkr(st.balance)}
                </div>
                <div className="text-[11px] font-mono text-[#A8A6B3] tabular-nums mt-1">
                  In {formatPkr(st.inflow)} · Out {formatPkr(st.outflow)}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="no-print flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#D4AF37]/20 pb-3">
        <div className="flex overflow-x-auto sm:flex-wrap gap-2 pb-1 -mx-1 px-1">
          {[
            ['ledger', 'Kia Aya / Kia Gaya Cashbook'],
            ['payouts', `Artist Payouts (${unpaidAssignments.length})`],
            ['receivables', `Production Receivables (${receivableProjects.length})`],
            ['expenses', 'Log Daily Expense'],
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSubTab(key as typeof subTab)}
              className={`min-h-[42px] px-4 py-2 text-xs font-semibold border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                subTab === key
                  ? 'bkta-gold-gradient text-[#070709] border-[#D4AF37] font-bold'
                  : 'bg-[#111116] text-[#A8A6B3] border-[#D4AF37]/25 hover:border-[#D4AF37] hover:text-[#F7F3E8]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={exportPdf}
            className="flex-1 sm:flex-none min-h-[40px] inline-flex items-center justify-center gap-1.5 bkta-gold-gradient text-[#070709] font-bold px-3.5 py-2 text-xs cursor-pointer hover:brightness-110 whitespace-nowrap"
          >
            <FileDown className="w-3.5 h-3.5" /> Daily PDF
          </button>
          <button
            type="button"
            onClick={() => exportWorkbookFile('xlsx', 'filtered', 'ledger')}
            className="flex-1 sm:flex-none min-h-[40px] inline-flex items-center justify-center gap-1.5 border border-[#D4AF37]/60 bg-[#D4AF37]/15 text-[#F3E5AB] font-semibold px-3 py-2 text-xs cursor-pointer hover:border-[#D4AF37] whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-[#D4AF37]" /> Filtered Ledgers (.xlsx)
          </button>
          <button
            type="button"
            onClick={() => exportWorkbookFile('xlsx', 'full', 'ledger')}
            className="flex-1 sm:flex-none min-h-[40px] inline-flex items-center justify-center gap-1.5 border border-[#D4AF37]/40 bg-[#111116] text-[#F3E5AB] px-3 py-2 text-xs cursor-pointer hover:border-[#D4AF37] whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-[#D4AF37]" /> Full Ledgers (.xlsx)
          </button>
          <button
            type="button"
            onClick={() => exportWorkbookFile('csv', 'filtered', 'ledger')}
            className="flex-1 sm:flex-none min-h-[40px] inline-flex items-center justify-center gap-1.5 border border-[#D4AF37]/30 bg-[#111116] text-[#F3E5AB] px-3 py-2 text-xs cursor-pointer hover:border-[#D4AF37] whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-[#D4AF37]" /> Ledger Summary (.csv)
          </button>
          <button
            type="button"
            onClick={() => exportWorkbookFile('xlsx', 'filtered', 'transactions')}
            className="flex-1 sm:flex-none min-h-[40px] inline-flex items-center justify-center gap-1.5 border border-[#D4AF37]/30 bg-[#111116] text-[#F7F3E8] px-3 py-2 text-xs cursor-pointer hover:border-[#D4AF37] whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-[#D4AF37]" /> Filtered Transactions (.xlsx)
          </button>
          <button
            type="button"
            onClick={() => exportWorkbookFile('csv', 'full', 'transactions')}
            className="flex-1 sm:flex-none min-h-[40px] inline-flex items-center justify-center gap-1.5 border border-[#D4AF37]/30 bg-[#111116] text-[#F7F3E8] px-3 py-2 text-xs cursor-pointer hover:border-[#D4AF37] whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-[#D4AF37]" /> Full History (.csv)
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="flex-1 sm:flex-none min-h-[40px] inline-flex items-center justify-center gap-1.5 border border-[#D4AF37]/30 bg-[#111116] text-[#F7F3E8] px-3 py-2 text-xs cursor-pointer hover:border-[#D4AF37] whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5 text-[#D4AF37]" /> Print P&amp;L
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="border border-emerald-500/60 bg-emerald-950/40 px-4 py-3 text-xs text-emerald-200">
          {statusMsg}
        </div>
      )}

      {subTab === 'ledger' && (
        <div className="space-y-6">
          <div className="no-print grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 bkta-glass border border-[#D4AF37]/25 p-4">
            <label className="text-xs text-[#A8A6B3]">
              Filter by Month
              <input
                type="month"
                value={filterMonth}
                onChange={(e) => setFilterMonth(e.target.value)}
                className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
              />
            </label>
            <label className="text-xs text-[#A8A6B3]">
              Filter by Account
              <select
                value={filterAccount}
                onChange={(e) => setFilterAccount(e.target.value)}
                className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
              >
                <option value="ALL">All Banks &amp; Wallets</option>
                {FINANCIAL_ACCOUNTS.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs text-[#A8A6B3]">
              Filter by Project
              <select
                value={filterProjectId}
                onChange={(e) => setFilterProjectId(e.target.value)}
                className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
              >
                <option value="ALL">All Projects &amp; General</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.projectCode} · {p.title}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs text-[#A8A6B3]">
              Audit Entry Status
              <select
                value={ledgerStatusFilter}
                onChange={(e) =>
                  setLedgerStatusFilter(
                    e.target.value as 'all' | 'all_history' | 'completed' | 'voided'
                  )
                }
                className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
              >
                <option value="all">Completed + Reversed/Voided Audit</option>
                <option value="all_history">
                  All Transaction Histories (Incl. Pending &amp; Failed)
                </option>
                <option value="completed">Completed Entries Only</option>
                <option value="voided">Reversed / Voided Log ({voidedTx.length})</option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
            <div className="bkta-glass border border-[#D4AF37]/25 p-3.5 sm:p-4">
              <div className="text-xs text-[#A8A6B3]">Kia Aya (Total Inflow)</div>
              <div className="font-display text-xl sm:text-2xl font-bold text-emerald-400 tabular-nums mt-1">
                {formatPkr(summary.totalInflow)}
              </div>
            </div>
            <div className="bkta-glass border border-[#D4AF37]/25 p-3.5 sm:p-4">
              <div className="text-xs text-[#A8A6B3]">Kia Gaya (Artist Payouts)</div>
              <div className="font-display text-xl sm:text-2xl font-bold text-[#F7F3E8] tabular-nums mt-1">
                {formatPkr(summary.artistPayoutsPaid)}
              </div>
            </div>
            <div className="bkta-glass border border-[#D4AF37]/25 p-3.5 sm:p-4">
              <div className="text-xs text-[#A8A6B3]">Kia Gaya (Expenses)</div>
              <div className="font-display text-xl sm:text-2xl font-bold text-rose-300 tabular-nums mt-1">
                {formatPkr(summary.operatingExpenses)}
              </div>
            </div>
            <div className="bkta-glass border border-[#D4AF37]/25 p-3.5 sm:p-4">
              <div className="text-xs text-[#A8A6B3] flex items-center gap-1">
                <Gift className="w-3.5 h-3.5 text-[#D4AF37]" /> Referral Commissions
              </div>
              <div className="font-display text-xl sm:text-2xl font-bold text-[#F3E5AB] tabular-nums mt-1">
                {formatPkr(summary.referralCommissionPaid)}
              </div>
              <div className="text-[11px] font-mono text-[#A8A6B3] mt-0.5">
                {summary.referralCount} × {formatPkr(BKTA_AGENCY_INFO.referralCommissionPkr)}
              </div>
            </div>
            <div className="bkta-glass border border-[#D4AF37]/25 p-3.5 sm:p-4">
              <div className="text-xs text-[#A8A6B3]">Net Profit / Surplus</div>
              <div
                className={`font-display text-xl sm:text-2xl font-bold tabular-nums mt-1 ${
                  summary.netProfit >= 0 ? 'text-[#F3E5AB]' : 'text-rose-400'
                }`}
              >
                {formatPkr(summary.netProfit)}
              </div>
            </div>
            <div className="bkta-glass border border-[#D4AF37]/25 p-3.5 sm:p-4">
              <div className="text-xs text-[#A8A6B3]">Payable / Receivable</div>
              <div className="text-xs font-mono text-[#F7F3E8] tabular-nums mt-2">
                Owed Cast: {formatPkr(pendingPayableTotal)}
              </div>
              <div className="text-xs font-mono text-emerald-400 tabular-nums">
                Due Clients: {formatPkr(totalPendingReceivable)}
              </div>
            </div>
          </div>

          {pendingInflows.length > 0 && (
            <div className="bkta-glass border border-[#D4AF37] p-4 space-y-3">
              <div className="text-xs uppercase tracking-[0.18em] text-[#F3E5AB] font-semibold">
                Pending Payment Confirmations — Wallet TID &amp; Cash ({pendingInflows.length})
              </div>
              <div className="divide-y divide-[#D4AF37]/20 border border-[#D4AF37]/25">
                {pendingInflows.map((tx) => (
                  <div
                    key={tx.txRef}
                    className="p-3 bg-[#070709] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                  >
                    <div className="space-y-0.5">
                      <div className="font-semibold text-[#F7F3E8] flex flex-wrap items-center gap-2">
                        <span>{tx.partyName}</span>
                        <span className="font-mono text-[#D4AF37]">({tx.txRef})</span>
                        <span className="font-mono text-[10px] px-2 py-0.5 bg-[#D4AF37]/15 border border-[#D4AF37]/40 text-[#F3E5AB]">
                          {tx.account}
                        </span>
                      </div>
                      <div className="text-[#A8A6B3]">
                        {tx.txDate} · {tx.category.replace(/_/g, ' ')} ·{' '}
                        {tx.mobileAccount || 'No mobile'} ·{' '}
                        <span className="font-mono text-[#F3E5AB]">{formatPkr(tx.amountPkr)}</span>
                      </div>
                      {tx.notes && (
                        <div className="text-[11px] font-mono text-emerald-300/90">{tx.notes}</div>
                      )}
                    </div>
                    {canWrite && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleConfirmPendingPayment(tx)}
                        className="w-full sm:w-auto min-h-[40px] bg-emerald-500 text-[#070709] font-bold px-4 py-2 text-xs cursor-pointer hover:bg-emerald-400 disabled:opacity-50 shrink-0"
                      >
                        Confirm Payment
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {pendingReferralArtists.length > 0 && (
            <div className="bkta-glass border border-[#D4AF37]/50 p-4 space-y-3">
              <div className="text-xs uppercase tracking-[0.18em] text-[#F3E5AB] font-semibold">
                Pending Referral Payouts — PKR {BKTA_AGENCY_INFO.referralCommissionPkr} ({pendingReferralArtists.length})
              </div>
              <div className="divide-y divide-[#D4AF37]/20 border border-[#D4AF37]/25">
                {pendingReferralArtists.map((a) => (
                  <div
                    key={a.id || a.uid}
                    className="p-3 bg-[#070709] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <div className="font-semibold text-[#F7F3E8]">
                        {a.fullName}{' '}
                        <span className="font-mono text-[#D4AF37]">({a.artistCode})</span>
                      </div>
                      <div className="text-[#A8A6B3] mt-0.5">
                        Referred by <span className="font-mono text-[#F3E5AB]">{a.referredByCode || a.referredByUid}</span> · Registration Fee Confirmed
                      </div>
                    </div>
                    {canWrite && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handlePayReferral(a)}
                        className="w-full sm:w-auto min-h-[40px] bkta-gold-gradient text-[#070709] font-bold px-4 py-2 text-xs cursor-pointer hover:brightness-110 disabled:opacity-50 shrink-0"
                      >
                        Pay Referral ({formatPkr(BKTA_AGENCY_INFO.referralCommissionPkr)})
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="bkta-glass border border-[#D4AF37]/25">
            {/* Mobile Card View */}
            <div className="md:hidden divide-y divide-[#D4AF37]/20">
              {filteredTx.length === 0 ? (
                <div className="p-6 text-center text-xs text-[#A8A6B3]">
                  No transactions recorded for this filter.
                </div>
              ) : (
                filteredTx.map((tx) => {
                  const isVoided = tx.status === 'voided';
                  return (
                    <div
                      key={tx.txRef}
                      className={`p-4 text-xs space-y-1.5 ${isVoided ? 'bg-[#E11D48]/5 opacity-80' : ''}`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[#D4AF37] truncate">
                          {tx.txDate} · {tx.txRef}
                        </span>
                        <span
                          className={`font-mono font-bold tabular-nums shrink-0 ${
                            isVoided
                              ? 'line-through text-rose-400'
                              : tx.direction === 'inflow'
                                ? 'text-emerald-400'
                                : 'text-rose-300'
                          }`}
                        >
                          {tx.direction === 'inflow' ? '+' : '-'} {formatPkr(tx.amountPkr)}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-[#F7F3E8]">{tx.partyName}</span>
                        {isVoided && (
                          <span className="px-2 py-0.5 text-[10px] font-mono font-bold uppercase border border-[#E11D48]/60 bg-[#E11D48]/15 text-rose-200">
                            Reversed / Voided
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#A8A6B3]">
                        <span
                          className={`inline-flex items-center gap-1 ${
                            isVoided
                              ? 'text-rose-300'
                              : tx.direction === 'inflow'
                                ? 'text-emerald-400'
                                : 'text-rose-300'
                          }`}
                        >
                          {tx.direction === 'inflow' ? (
                            <ArrowDownLeft className="w-3.5 h-3.5" />
                          ) : (
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          )}
                          {CATEGORY_LABELS[tx.category] || tx.category.replace(/_/g, ' ')}
                        </span>
                        <span>{tx.account}</span>
                      </div>
                      {tx.notes && <div className="text-[11px] text-[#A8A6B3]">{tx.notes}</div>}
                      {isVoided && tx.voidReason && (
                        <div className="text-[11px] text-rose-200 font-mono">
                          Void Reason: {tx.voidReason} ({tx.voidedBy} · {tx.voidedAtLabel})
                        </div>
                      )}
                      {canVoid && tx.status === 'completed' && (
                        <button
                          type="button"
                          onClick={() => {
                            setVoidTargetTx(tx);
                            setVoidReasonInput('');
                          }}
                          className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-rose-300 border border-[#E11D48]/50 px-2.5 py-1 cursor-pointer hover:bg-[#E11D48]/15"
                        >
                          <RotateCcw className="w-3 h-3" /> Void / Reverse Entry
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {/* Desktop Table View */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#D4AF37]/25 text-[#A8A6B3] uppercase tracking-wider">
                  <tr>
                    <th className="p-3">Date</th>
                    <th className="p-3">Ref</th>
                    <th className="p-3">Type</th>
                    <th className="p-3">Account</th>
                    <th className="p-3">Party / Notes / Audit</th>
                    <th className="p-3 text-right">Amount</th>
                    {canVoid && <th className="no-print p-3 text-right">Super Admin</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#D4AF37]/15">
                  {filteredTx.length === 0 ? (
                    <tr>
                      <td colSpan={canVoid ? 7 : 6} className="p-6 text-center text-[#A8A6B3]">
                        No transactions recorded for this filter.
                      </td>
                    </tr>
                  ) : (
                    filteredTx.map((tx) => {
                      const isVoided = tx.status === 'voided';
                      return (
                        <tr
                          key={tx.txRef}
                          className={
                            isVoided ? 'bg-[#E11D48]/5 opacity-80' : 'hover:bg-[#070709]/60'
                          }
                        >
                          <td className="p-3 font-mono whitespace-nowrap">{tx.txDate}</td>
                          <td className="p-3 font-mono text-[#D4AF37] whitespace-nowrap">
                            <div>{tx.txRef}</div>
                            {isVoided && (
                              <span className="mt-1 inline-block px-1.5 py-0.5 text-[10px] font-bold uppercase border border-[#E11D48]/60 bg-[#E11D48]/15 text-rose-200">
                                Reversed / Voided
                              </span>
                            )}
                          </td>
                          <td className="p-3 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1 ${
                                isVoided
                                  ? 'text-rose-300'
                                  : tx.direction === 'inflow'
                                    ? 'text-emerald-400'
                                    : 'text-rose-300'
                              }`}
                            >
                              {tx.direction === 'inflow' ? (
                                <ArrowDownLeft className="w-3.5 h-3.5" />
                              ) : (
                                <ArrowUpRight className="w-3.5 h-3.5" />
                              )}
                              {CATEGORY_LABELS[tx.category] || tx.category.replace(/_/g, ' ')}
                            </span>
                          </td>
                          <td className="p-3 whitespace-nowrap">{tx.account}</td>
                          <td className="p-3">
                            <div className="font-medium text-[#F7F3E8]">{tx.partyName}</div>
                            {tx.notes && <div className="text-[11px] text-[#A8A6B3]">{tx.notes}</div>}
                            {isVoided && tx.voidReason && (
                              <div className="text-[11px] text-rose-200 font-mono mt-0.5">
                                Reversed ({tx.voidedAtLabel}): {tx.voidReason} — by {tx.voidedBy}
                              </div>
                            )}
                          </td>
                          <td
                            className={`p-3 text-right font-mono font-bold tabular-nums whitespace-nowrap ${
                              isVoided
                                ? 'line-through text-rose-400'
                                : tx.direction === 'inflow'
                                  ? 'text-emerald-400'
                                  : 'text-rose-300'
                            }`}
                          >
                            {tx.direction === 'inflow' ? '+' : '-'} {formatPkr(tx.amountPkr)}
                          </td>
                          {canVoid && (
                            <td className="no-print p-3 text-right whitespace-nowrap">
                              {tx.status === 'completed' ? (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => {
                                    setVoidTargetTx(tx);
                                    setVoidReasonInput('');
                                  }}
                                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-300 border border-[#E11D48]/50 px-2.5 py-1 cursor-pointer hover:bg-[#E11D48]/15"
                                >
                                  <Ban className="w-3 h-3" /> Void / Reverse
                                </button>
                              ) : (
                                <span className="text-[10px] font-mono text-[#A8A6B3]">Locked Log</span>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {subTab === 'payouts' && (
        <div className="bkta-glass border border-[#D4AF37]/25 p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="font-display text-2xl font-bold text-[#F7F3E8]">
                Artist Payables (Post Owner Closure)
              </h3>
              <p className="text-xs text-[#A8A6B3]">
                Total Earned Unpaid:{' '}
                <span className="font-mono text-[#F3E5AB]">{formatPkr(pendingPayableTotal)}</span>
              </p>
            </div>
            {canWrite && (
              <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 w-full lg:w-auto">
                <select
                  value={payoutAccount}
                  onChange={(e) => setPayoutAccount(e.target.value as FinancialAccount)}
                  className="min-h-[42px] bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
                >
                  {FINANCIAL_ACCOUNTS.map((a) => (
                    <option key={a} value={a}>
                      Pay From: {a}
                    </option>
                  ))}
                </select>
                <input
                  value={payoutRefInput}
                  onChange={(e) => setPayoutRefInput(e.target.value)}
                  placeholder="Batch / Voucher Prefix (opt)"
                  className="min-h-[42px] bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs font-mono text-[#F7F3E8]"
                />
                <button
                  type="button"
                  disabled={busy || unpaidAssignments.length === 0}
                  onClick={() =>
                    payAssignmentList(unpaidAssignments, payoutRefInput.trim() || 'BKTA-PAY')
                  }
                  className="min-h-[44px] inline-flex items-center justify-center gap-2 bkta-gold-gradient text-[#070709] font-bold px-4 py-2 text-xs cursor-pointer hover:brightness-110 disabled:opacity-50"
                >
                  <Wallet className="w-4 h-4" />
                  Pay All Attended Cast ({unpaidAssignments.length})
                </button>
              </div>
            )}
          </div>

          {unpaidAssignments.length === 0 ? (
            <p className="text-xs text-[#A8A6B3]">
              All closed-project artists have been paid, or projects are awaiting Owner Closure
              Approval.
            </p>
          ) : (
            <div className="divide-y divide-[#D4AF37]/20 border border-[#D4AF37]/25">
              {unpaidAssignments.map((a) => (
                <div
                  key={a.id}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs bg-[#070709]/60"
                >
                  <div>
                    <div className="font-semibold text-[#F7F3E8]">
                      {a.artistName}{' '}
                      <span className="font-mono text-[#D4AF37]">({a.artistCode})</span>
                    </div>
                    <div className="text-[#A8A6B3]">
                      {a.projectTitle} · {a.productionHouse} · Shoot {a.shootDate} · Attendance:{' '}
                      {a.attendanceStatus}
                    </div>
                  </div>
                  <div className="flex items-center justify-between sm:justify-end gap-4">
                    <span className="font-mono font-bold text-[#F3E5AB] tabular-nums">
                      {formatPkr(a.artistRatePkr)}
                    </span>
                    {canWrite && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => payAssignmentList([a], payoutRefInput.trim() || 'BKTA-PAY')}
                        className="min-h-[40px] border border-[#D4AF37] text-[#F3E5AB] px-3 py-1.5 text-xs font-semibold cursor-pointer hover:bg-[#D4AF37] hover:text-[#070709]"
                      >
                        Pay Individual
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {subTab === 'receivables' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {canWrite && (
            <form
              onSubmit={handleRecordReceivable}
              className="bkta-glass border border-[#D4AF37]/25 p-5 sm:p-6 space-y-4"
            >
              <h3 className="font-display text-2xl font-bold text-[#F7F3E8]">
                Collect Production House Bill
              </h3>
              <label className="block text-xs text-[#A8A6B3]">
                Select Billed Project *
                <select
                  required
                  value={recvProjectId}
                  onChange={(e) => {
                    const pid = e.target.value;
                    setRecvProjectId(pid);
                    const found = projects.find((p) => p.id === pid);
                    if (found) {
                      setRecvAmount(
                        Math.max(0, (found.totalBilledPkr || 0) - (found.totalReceivedPkr || 0))
                      );
                    }
                  }}
                  className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-xs text-[#F7F3E8]"
                >
                  <option value="">-- Choose Project --</option>
                  {receivableProjects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.projectCode} · {p.productionHouse} (Due:{' '}
                      {formatPkr(Math.max(0, (p.totalBilledPkr || 0) - (p.totalReceivedPkr || 0)))})
                    </option>
                  ))}
                </select>
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block text-xs text-[#A8A6B3]">
                  Deposit Account
                  <select
                    value={recvAccount}
                    onChange={(e) => setRecvAccount(e.target.value as FinancialAccount)}
                    className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
                  >
                    {FINANCIAL_ACCOUNTS.map((a) => (
                      <option key={a} value={a}>
                        {a}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-xs text-[#A8A6B3]">
                  Amount Received (PKR)
                  <input
                    type="number"
                    min={1}
                    required
                    value={recvAmount}
                    onChange={(e) => setRecvAmount(Number(e.target.value))}
                    className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs font-mono text-[#F7F3E8] tabular-nums"
                  />
                </label>
              </div>
              <label className="block text-xs text-[#A8A6B3]">
                Bank Slip / Cheque / Wallet Ref
                <input
                  value={recvRef}
                  onChange={(e) => setRecvRef(e.target.value)}
                  placeholder="Auto-generated if blank"
                  className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs font-mono text-[#F7F3E8]"
                />
              </label>
              <button
                type="submit"
                disabled={busy}
                className="w-full sm:w-auto min-h-[44px] bkta-gold-gradient text-[#070709] font-bold px-5 py-2.5 text-xs cursor-pointer hover:brightness-110"
              >
                Record Production Inflow
              </button>
            </form>
          )}

          <div
            className={`bkta-glass border border-[#D4AF37]/25 p-6 space-y-3 ${
              !canWrite ? 'lg:col-span-2' : ''
            }`}
          >
            <h3 className="font-display text-2xl font-bold text-[#F7F3E8]">
              Pending Bills Tracker
            </h3>
            {receivableProjects.length === 0 ? (
              <p className="text-xs text-[#A8A6B3]">No overdue or pending client invoices.</p>
            ) : (
              receivableProjects.map((p) => {
                const due = Math.max(0, (p.totalBilledPkr || 0) - (p.totalReceivedPkr || 0));
                return (
                  <div key={p.id} className="bg-[#070709] border border-[#D4AF37]/25 p-4 text-xs">
                    <div className="flex justify-between font-mono text-[#D4AF37]">
                      <span>{p.projectCode}</span>
                      <span>Balance Due: {formatPkr(due)}</span>
                    </div>
                    <div className="font-semibold text-[#F7F3E8] mt-1">
                      {p.productionHouse} — {p.title}
                    </div>
                    <div className="text-[#A8A6B3] mt-1 tabular-nums">
                      Total Billed: {formatPkr(p.totalBilledPkr || 0)} · Received:{' '}
                      {formatPkr(p.totalReceivedPkr || 0)}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {subTab === 'expenses' && (
        <div className="max-w-2xl">
          {!canWrite ? (
            <div className="bkta-glass border border-[#D4AF37]/25 p-6 text-xs text-[#A8A6B3]">
              Expense entry creation is restricted to Accounts Officers and Super Admin.
            </div>
          ) : (
            <form
              onSubmit={handleRecordExpense}
              className="bkta-glass border border-[#D4AF37]/25 p-6 space-y-4"
            >
              <h3 className="font-display text-2xl font-bold text-[#F7F3E8]">
                Log Daily or Project Expense (Kia Gaya)
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="block text-xs text-[#A8A6B3]">
                  Expense Category
                  <select
                    value={expCategory}
                    onChange={(e) => setExpCategory(e.target.value as TransactionCategory)}
                    className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
                  >
                    {EXPENSE_CATEGORIES.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-xs text-[#A8A6B3]">
                  Paid From Account
                  <select
                    value={expAccount}
                    onChange={(e) => setExpAccount(e.target.value as FinancialAccount)}
                    className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
                  >
                    {FINANCIAL_ACCOUNTS.map((a) => (
                      <option key={a} value={a}>
                        {a}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-xs text-[#A8A6B3]">
                  Amount (PKR) *
                  <input
                    type="number"
                    required
                    min={1}
                    value={expAmount}
                    onChange={(e) => setExpAmount(Number(e.target.value))}
                    className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs font-mono text-[#F7F3E8] tabular-nums"
                  />
                </label>
                <label className="block text-xs text-[#A8A6B3]">
                  Expense Date *
                  <input
                    type="date"
                    required
                    value={expDate}
                    onChange={(e) => setExpDate(e.target.value)}
                    className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
                  />
                </label>
                <label className="block text-xs text-[#A8A6B3]">
                  Vendor / Payee Name *
                  <input
                    required
                    value={expParty}
                    onChange={(e) => setExpParty(e.target.value)}
                    placeholder="e.g. Set Catering / Staff / Landlord"
                    className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
                  />
                </label>
                <label className="block text-xs text-[#A8A6B3]">
                  Linked Project
                  <select
                    value={expProjectId}
                    onChange={(e) => setExpProjectId(e.target.value)}
                    className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
                  >
                    <option value="">General Office Expense</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.projectCode} · {p.title}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="block text-xs text-[#A8A6B3]">
                Voucher / Bill Notes
                <input
                  value={expNotes}
                  onChange={(e) => setExpNotes(e.target.value)}
                  maxLength={500}
                  className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
                />
              </label>
              <button
                type="submit"
                disabled={busy}
                className="bkta-gold-gradient text-[#070709] font-bold px-6 py-2.5 text-xs cursor-pointer hover:brightness-110 disabled:opacity-60"
              >
                {busy ? 'Recording...' : 'Record Expense Outflow'}
              </button>
            </form>
          )}
        </div>
      )}

      {/* Super Admin Void / Reversal Audit Modal */}
      {voidTargetTx && canVoid && (
        <div
          className="fixed inset-0 z-50 bg-[#070709]/92 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleConfirmVoidTransaction}
            className="max-w-md w-full bkta-glass border border-[#E11D48]/60 p-6 space-y-4 text-xs relative"
          >
            <button
              type="button"
              onClick={() => setVoidTargetTx(null)}
              aria-label="Close void dialog"
              className="absolute right-3 top-3 text-[#A8A6B3] hover:text-[#F7F3E8] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
            <div className="text-[11px] uppercase tracking-[0.2em] text-[#E11D48] font-bold flex items-center gap-1.5">
              <Ban className="w-4 h-4" /> Super Admin Audit Reversal
            </div>
            <h4 className="font-display text-2xl font-bold text-[#F7F3E8]">
              Void Entry {voidTargetTx.txRef}
            </h4>
            <p className="text-[#A8A6B3] leading-relaxed">
              This preserves <strong className="text-[#F7F3E8]">{voidTargetTx.txRef}</strong> (
              <strong className="font-mono text-[#F3E5AB]">
                {formatPkr(voidTargetTx.amountPkr)}
              </strong>{' '}
              · {voidTargetTx.partyName}) permanently in the ledger with a{' '}
              <span className="text-rose-300 font-semibold">REVERSED / VOIDED</span> stamp and
              excludes it from balances.
            </p>
            <label className="block text-[#A8A6B3]">
              Mandatory Audit Reason *
              <textarea
                required
                minLength={3}
                maxLength={300}
                rows={3}
                value={voidReasonInput}
                onChange={(e) => setVoidReasonInput(e.target.value)}
                placeholder="e.g. Duplicate entry logged twice by mistake; actual cash collected once."
                className="mt-1.5 w-full bg-[#070709] border border-[#E11D48]/50 px-3 py-2 text-xs text-[#F7F3E8]"
              />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setVoidTargetTx(null)}
                className="px-4 py-2 border border-[#D4AF37]/30 text-[#A8A6B3] cursor-pointer hover:text-[#F7F3E8]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy || voidReasonInput.trim().length < 3}
                className="bg-[#E11D48] text-white font-bold px-4 py-2 cursor-pointer hover:brightness-110 disabled:opacity-50"
              >
                {busy ? 'Voiding...' : 'Confirm Void & Log Reason'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
