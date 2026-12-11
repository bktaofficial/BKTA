import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  collection,
  doc,
  getDocs,
  increment,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  BellRing,
  Building2,
  CheckCircle2,
  Download,
  Lock,
  Mail,
  MessageCircle,
  PlusCircle,
  ShieldAlert,
  Unlock,
  Wallet,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../firebase';
import { useCompanySettings } from '../../context/CompanySettingsContext';
import {
  FINANCIAL_ACCOUNTS,
  formatPkr,
  safeTruncate,
  type BillPaymentStatus,
  type FinancialAccount,
  type ProductionBillingRecord,
  type ProductionLedgerRecord,
  type ProjectRecord,
} from '../../types/bkta';

interface ProductionBillingModuleProps {
  currentUserUid: string;
  isSuperAdmin: boolean;
  isOwner: boolean;
  isAccountsManager?: boolean;
  isAgencyManager?: boolean;
  isProductionHouse?: boolean;
  productionHouseUid?: string;
  projects?: ProjectRecord[];
  onRefreshAccounts?: () => Promise<void>;
}

function getBillingBadge(status: BillPaymentStatus) {
  if (status === 'cleared' || status === 'paid') {
    return {
      label: status === 'cleared' ? 'Payment Cleared' : 'Payment Cleared / Paid',
      className: 'border-emerald-500/60 bg-emerald-950/40 text-emerald-300',
    };
  }
  if (status === 'partially_paid') {
    return {
      label: 'Partially Paid',
      className: 'border-amber-500/60 bg-amber-950/40 text-amber-200',
    };
  }
  return {
    label: 'Payment Pending',
    className: 'border-[#E11D48]/60 bg-[#E11D48]/15 text-rose-200',
  };
}

export function ProductionBillingModule({
  currentUserUid,
  isSuperAdmin,
  isOwner,
  isAccountsManager = false,
  isAgencyManager = false,
  isProductionHouse = false,
  productionHouseUid,
  projects = [],
  onRefreshAccounts,
}: ProductionBillingModuleProps) {
  const { settings } = useCompanySettings();
  const canManageLedgers = !isProductionHouse && (isSuperAdmin || isAccountsManager || isAgencyManager);
  const canSendReminder = canManageLedgers || isOwner;

  const [ledgers, setLedgers] = useState<ProductionLedgerRecord[]>([]);
  const [billings, setBillings] = useState<ProductionBillingRecord[]>([]);
  const [selectedLedgerId, setSelectedLedgerId] = useState<string>('ALL');
  const [payoutAccount, setPayoutAccount] = useState<FinancialAccount>('Meezan Bank');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [reminderLaunchLink, setReminderLaunchLink] = useState<{
    label: string;
    href: string;
  } | null>(null);

  // Create Individual Production House / Coordinator Ledger Form
  const [entityType, setEntityType] = useState<'production_house' | 'coordinator'>('production_house');
  const [ledgerName, setLedgerName] = useState('');
  const [contactPerson, setContactPerson] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [ledgerCity, setLedgerCity] = useState('Karachi');
  const [defaultPerHeadRate, setDefaultPerHeadRate] = useState(300);

  // Create Billing + Per-Head Coordination Expense Row Form
  const [billLedgerId, setBillLedgerId] = useState('');
  const [billProjectId, setBillProjectId] = useState('');
  const [billProjectTitle, setBillProjectTitle] = useState('');
  const [coordinatorName, setCoordinatorName] = useState('');
  const [headCount, setHeadCount] = useState(12);
  const [perHeadRate, setPerHeadRate] = useState(300);
  const [totalBillAmountPkr, setTotalBillAmountPkr] = useState(45000);
  const [dueDate, setDueDate] = useState(new Date().toISOString().slice(0, 10));
  const [billNotes, setBillNotes] = useState('');

  const computedCoordExpensePkr = Math.max(0, Math.round(headCount) * Math.round(perHeadRate));

  async function loadProductionLedgers() {
    setLoading(true);
    try {
      const ledgerQ =
        isProductionHouse && productionHouseUid
          ? query(
              collection(db, 'production_ledgers'),
              where('ownerUid', '==', productionHouseUid),
              limit(30)
            )
          : query(collection(db, 'production_ledgers'), limit(100));

      const billingQ = query(collection(db, 'production_billings'), limit(160));

      const [ledgerSnap, billingSnap] = await Promise.all([getDocs(ledgerQ), getDocs(billingQ)]);

      const loadedLedgers = ledgerSnap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as ProductionLedgerRecord),
      }));
      const loadedBillings = billingSnap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as ProductionBillingRecord),
      }));

      loadedBillings.sort((a, b) => (b.dueDate || '').localeCompare(a.dueDate || ''));
      setLedgers(loadedLedgers);
      if (isProductionHouse && loadedLedgers.length > 0) {
        const myLedgerIds = new Set(loadedLedgers.map((l) => l.id));
        setBillings(loadedBillings.filter((b) => myLedgerIds.has(b.ledgerId)));
      } else {
        setBillings(loadedBillings);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'production_billings');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadProductionLedgers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isProductionHouse, productionHouseUid]);

  async function handleCreateLedger(e: FormEvent) {
    e.preventDefault();
    if (!canManageLedgers) return;
    setBusy(true);
    setStatusMsg(null);

    const ledgerId = `LEDGER-${Date.now().toString(36).toUpperCase()}`;
    try {
      await setDoc(doc(db, 'production_ledgers', ledgerId), {
        entityType,
        name: safeTruncate(ledgerName, 140),
        contactPerson: safeTruncate(contactPerson, 120),
        contactPhone: safeTruncate(contactPhone, 30),
        ...(contactEmail.trim() ? { contactEmail: safeTruncate(contactEmail, 180) } : {}),
        city: safeTruncate(ledgerCity, 80),
        defaultPerHeadCoordPkr: Math.max(0, Math.round(defaultPerHeadRate)),
        totalBilledPkr: 0,
        totalClearedPkr: 0,
        totalCoordExpensePkr: 0,
        totalCoordPaidPkr: 0,
        createdBy: currentUserUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setStatusMsg(`Dedicated account ledger created for ${ledgerName}.`);
      setLedgerName('');
      setContactPerson('');
      setContactPhone('');
      setContactEmail('');
      await loadProductionLedgers();
      setBillLedgerId(ledgerId);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `production_ledgers/${ledgerId}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateBilling(e: FormEvent) {
    e.preventDefault();
    if (!canManageLedgers) return;
    const ledger = ledgers.find((l) => l.id === billLedgerId);
    if (!ledger || !ledger.id) {
      setStatusMsg('Select a Production House or Coordinator account first.');
      return;
    }

    setBusy(true);
    setStatusMsg(null);
    const billRef = `BILL-${Date.now().toString(36).toUpperCase()}`;
    const totalCoord = computedCoordExpensePkr;
    const billTotal = Math.max(0, Math.round(totalBillAmountPkr));

    try {
      await setDoc(doc(db, 'production_billings', billRef), {
        billRef,
        ledgerId: ledger.id,
        productionHouseName: safeTruncate(ledger.name, 140),
        ...(coordinatorName.trim() ? { coordinatorName: safeTruncate(coordinatorName, 120) } : {}),
        projectTitle: safeTruncate(billProjectTitle, 160),
        ...(billProjectId ? { projectId: billProjectId } : {}),
        headCount: Math.max(0, Math.round(headCount)),
        perHeadCoordRatePkr: Math.max(0, Math.round(perHeadRate)),
        totalCoordExpensePkr: totalCoord,
        totalBillAmountPkr: billTotal,
        clearedAmountPkr: 0,
        billPaymentStatus: 'pending',
        coordinationPayoutStatus: 'locked_until_bill_cleared',
        dueDate: safeTruncate(dueDate, 40),
        reminderCount: 0,
        ...(billNotes.trim() ? { notes: safeTruncate(billNotes, 500) } : {}),
        createdBy: currentUserUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await updateDoc(doc(db, 'production_ledgers', ledger.id), {
        totalBilledPkr: increment(billTotal),
        totalCoordExpensePkr: increment(totalCoord),
        updatedAt: serverTimestamp(),
      });

      setStatusMsg(
        `Billing ${billRef} issued (${formatPkr(billTotal)}). Production Coordination Expense (${formatPkr(totalCoord)}) stays locked until bill payment is cleared.`
      );
      setBillProjectTitle('');
      setBillNotes('');
      await loadProductionLedgers();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `production_billings/${billRef}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateBillPaymentStatus(
    bill: ProductionBillingRecord,
    nextBillStatus: BillPaymentStatus
  ) {
    if (!canManageLedgers || !bill.id) return;
    setBusy(true);
    setStatusMsg(null);
    const nowLabel = new Date().toISOString().slice(0, 10);
    const isNowCleared = nextBillStatus === 'cleared' || nextBillStatus === 'paid';
    const nextClearedAmount = isNowCleared
      ? bill.totalBillAmountPkr
      : nextBillStatus === 'partially_paid'
        ? Math.round(bill.totalBillAmountPkr / 2)
        : 0;
    const clearedDelta = nextClearedAmount - (bill.clearedAmountPkr || 0);

    // Crucial business rule: coordination expense unlocks ONLY when bill payment is cleared or paid!
    const nextCoordStatus =
      bill.coordinationPayoutStatus === 'paid' && isNowCleared
        ? 'paid'
        : isNowCleared
          ? 'eligible_payable'
          : 'locked_until_bill_cleared';

    try {
      await updateDoc(doc(db, 'production_billings', bill.id), {
        billPaymentStatus: nextBillStatus,
        clearedAmountPkr: nextClearedAmount,
        coordinationPayoutStatus: nextCoordStatus,
        ...(isNowCleared ? { clearedAtLabel: bill.clearedAtLabel || nowLabel } : {}),
        updatedAt: serverTimestamp(),
      });

      if (clearedDelta !== 0 && bill.ledgerId) {
        await updateDoc(doc(db, 'production_ledgers', bill.ledgerId), {
          totalClearedPkr: increment(clearedDelta),
          updatedAt: serverTimestamp(),
        });
      }

      if (isNowCleared && clearedDelta > 0) {
        const txRef = `BKTA-BILLCLR-${bill.billRef}`;
        await setDoc(doc(db, 'transactions', txRef), {
          txRef,
          direction: 'inflow',
          category: 'production_receivable',
          account: payoutAccount,
          amountPkr: Math.round(clearedDelta),
          status: 'completed',
          productionHouseId: bill.ledgerId,
          ...(bill.projectId ? { projectId: bill.projectId } : {}),
          partyName: safeTruncate(bill.productionHouseName, 160),
          notes: `Bill ${bill.billRef} cleared for ${bill.projectTitle}`,
          txDate: nowLabel,
          recordedBy: currentUserUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      setStatusMsg(
        isNowCleared
          ? `Bill ${bill.billRef} marked CLEARED. Production Coordination Expense (${formatPkr(bill.totalCoordExpensePkr)}) is now Eligible / Payable.`
          : `Bill ${bill.billRef} updated to ${nextBillStatus.replace(/_/g, ' ')}. Coordination payout locked until bill cleared.`
      );
      await loadProductionLedgers();
      if (onRefreshAccounts) await onRefreshAccounts();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `production_billings/${bill.id}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleReleaseCoordinationExpense(bill: ProductionBillingRecord) {
    if (!canManageLedgers || !bill.id) return;
    if (bill.billPaymentStatus !== 'cleared' && bill.billPaymentStatus !== 'paid') {
      setStatusMsg('Blocked: Production Coordination Expense cannot be paid until client bill payment is Cleared / Paid.');
      return;
    }
    if (bill.coordinationPayoutStatus === 'paid') return;

    setBusy(true);
    setStatusMsg(null);
    const today = new Date().toISOString().slice(0, 10);
    const txRef = `BKTA-COORD-${bill.billRef}`;

    try {
      await setDoc(doc(db, 'transactions', txRef), {
        txRef,
        direction: 'outflow',
        category: 'production_coordination_expense',
        account: payoutAccount,
        amountPkr: Math.max(1, Math.round(bill.totalCoordExpensePkr)),
        status: 'completed',
        productionHouseId: bill.ledgerId,
        ...(bill.projectId ? { projectId: bill.projectId } : {}),
        partyName: safeTruncate(bill.coordinatorName || bill.productionHouseName, 160),
        notes: `Production Coordination Expense (${bill.headCount} heads × ${formatPkr(bill.perHeadCoordRatePkr)}) · ${bill.projectTitle}`,
        txDate: today,
        recordedBy: currentUserUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await updateDoc(doc(db, 'production_billings', bill.id), {
        coordinationPayoutStatus: 'paid',
        coordPaidAtLabel: today,
        updatedAt: serverTimestamp(),
      });

      if (bill.ledgerId) {
        await updateDoc(doc(db, 'production_ledgers', bill.ledgerId), {
          totalCoordPaidPkr: increment(Math.round(bill.totalCoordExpensePkr)),
          updatedAt: serverTimestamp(),
        });
      }

      setStatusMsg(
        `Paid Production Coordination Expense of ${formatPkr(bill.totalCoordExpensePkr)} (${txRef}) from ${payoutAccount}.`
      );
      await loadProductionLedgers();
      if (onRefreshAccounts) await onRefreshAccounts();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `production_billings/${bill.id}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleSendPaymentReminder(
    bill: ProductionBillingRecord,
    channel: 'WhatsApp' | 'Email'
  ) {
    if (!canSendReminder || !bill.id) return;
    setBusy(true);
    setStatusMsg(null);
    setReminderLaunchLink(null);
    const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');
    const ledger = ledgers.find((l) => l.id === bill.ledgerId);
    const outstanding = Math.max(0, bill.totalBillAmountPkr - (bill.clearedAmountPkr || 0));

    try {
      await updateDoc(doc(db, 'production_billings', bill.id), {
        reminderCount: (bill.reminderCount || 0) + 1,
        lastReminderAtLabel: stamp,
        lastReminderChannel: channel,
        updatedAt: serverTimestamp(),
      });

      const msgBody = `Assalam-o-Alaikum ${ledger?.contactPerson || bill.productionHouseName}, gentle payment reminder from ${settings.agencyName} regarding invoice ${bill.billRef} (${bill.projectTitle}). Pending balance: ${formatPkr(outstanding)} (Due: ${bill.dueDate}). Please share clearance slip via WhatsApp ${settings.phoneDisplay}.`;

      if (channel === 'WhatsApp') {
        const cleanDigits = (ledger?.contactPhone || '').replace(/\D/g, '');
        const waDigits = cleanDigits.startsWith('03')
          ? `92${cleanDigits.slice(1)}`
          : cleanDigits || settings.whatsappRaw;
        setReminderLaunchLink({
          label: `Open WhatsApp Reminder for ${bill.productionHouseName}`,
          href: `https://wa.me/${waDigits}?text=${encodeURIComponent(msgBody)}`,
        });
      } else {
        const mailto = `mailto:${encodeURIComponent(ledger?.contactEmail || '')}?subject=${encodeURIComponent(
          `BKTA Invoice Reminder · ${bill.billRef}`
        )}&body=${encodeURIComponent(msgBody)}`;
        setReminderLaunchLink({
          label: `Open Email Reminder for ${bill.productionHouseName}`,
          href: mailto,
        });
      }

      setStatusMsg(
        `Reminder #${(bill.reminderCount || 0) + 1} (${channel}) logged at ${stamp} for ${bill.billRef}.`
      );
      await loadProductionLedgers();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `production_billings/${bill.id}`);
    } finally {
      setBusy(false);
    }
  }

  const visibleBillings = useMemo(() => {
    if (selectedLedgerId === 'ALL') return billings;
    return billings.filter((b) => b.ledgerId === selectedLedgerId);
  }, [billings, selectedLedgerId]);

  const totals = useMemo(() => {
    return visibleBillings.reduce(
      (acc, b) => {
        acc.billed += b.totalBillAmountPkr || 0;
        acc.cleared += b.clearedAmountPkr || 0;
        acc.coordTotal += b.totalCoordExpensePkr || 0;
        if (b.coordinationPayoutStatus === 'eligible_payable') {
          acc.coordPayable += b.totalCoordExpensePkr || 0;
        }
        if (b.coordinationPayoutStatus === 'locked_until_bill_cleared') {
          acc.coordLocked += b.totalCoordExpensePkr || 0;
        }
        return acc;
      },
      { billed: 0, cleared: 0, coordTotal: 0, coordPayable: 0, coordLocked: 0 }
    );
  }, [visibleBillings]);

  function exportProductionBillingCsv() {
    const csvCell = (val: string | number | undefined | null) =>
      `"${(val == null ? '' : String(val)).replace(/"/g, '""')}"`;

    const lines: string[] = [
      [csvCell(settings.agencyName), csvCell('Production House & Coordinator Ledgers')].join(','),
      [csvCell(`Exported: ${new Date().toISOString().slice(0, 10)}`)].join(','),
      '',
      ['DEDICATED LEDGER ACCOUNTS'].map(csvCell).join(','),
      [
        'Entity_Type',
        'Account_Name',
        'Contact_Person',
        'Contact_Phone',
        'City',
        'Total_Billed_PKR',
        'Total_Cleared_PKR',
        'Pending_Receivable_PKR',
        'Coord_Accrued_PKR',
        'Coord_Paid_PKR',
      ].join(','),
      ...ledgers.map((l) => {
        const pendingBal = Math.max(0, (l.totalBilledPkr || 0) - (l.totalClearedPkr || 0));
        return [
          csvCell(l.entityType),
          csvCell(l.name),
          csvCell(l.contactPerson),
          csvCell(l.contactPhone),
          csvCell(l.city),
          String(l.totalBilledPkr || 0),
          String(l.totalClearedPkr || 0),
          String(pendingBal),
          String(l.totalCoordExpensePkr || 0),
          String(l.totalCoordPaidPkr || 0),
        ].join(',');
      }),
      '',
      ['BILLING & COORDINATION EXPENSE HISTORY'].map(csvCell).join(','),
      [
        'Bill_Ref',
        'Due_Date',
        'Production_House',
        'Coordinator',
        'Project_Title',
        'Head_Count',
        'Per_Head_Rate_PKR',
        'Total_Coord_Expense_PKR',
        'Total_Bill_PKR',
        'Cleared_Amount_PKR',
        'Outstanding_PKR',
        'Bill_Status',
        'Coordination_Payout_Status',
        'Notes',
      ].join(','),
      ...visibleBillings.map((b) => {
        const outstanding = Math.max(0, b.totalBillAmountPkr - (b.clearedAmountPkr || 0));
        return [
          csvCell(b.billRef),
          csvCell(b.dueDate),
          csvCell(b.productionHouseName),
          csvCell(b.coordinatorName || ''),
          csvCell(b.projectTitle),
          String(b.headCount || 0),
          String(b.perHeadCoordRatePkr || 0),
          String(b.totalCoordExpensePkr || 0),
          String(b.totalBillAmountPkr || 0),
          String(b.clearedAmountPkr || 0),
          String(outstanding),
          csvCell(b.billPaymentStatus),
          csvCell(b.coordinationPayoutStatus),
          csvCell(b.notes || ''),
        ].join(',');
      }),
    ];

    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `bkta-production-ledgers-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bkta-glass border border-[#D4AF37]/25 p-4">
          <div className="text-xs text-[#A8A6B3]">Total Client Billings</div>
          <div className="font-display text-2xl font-bold text-[#F7F3E8] tabular-nums mt-1">
            {formatPkr(totals.billed)}
          </div>
          <div className="text-[11px] text-[#A8A6B3] mt-0.5">{visibleBillings.length} billing(s)</div>
        </div>
        <div className="bkta-glass border border-[#D4AF37]/25 p-4">
          <div className="text-xs text-[#A8A6B3]">Cleared / Paid Receivables</div>
          <div className="font-display text-2xl font-bold text-emerald-400 tabular-nums mt-1">
            {formatPkr(totals.cleared)}
          </div>
          <div className="text-[11px] text-[#E11D48] font-mono mt-0.5">
            Pending: {formatPkr(Math.max(0, totals.billed - totals.cleared))}
          </div>
        </div>
        <div className="bkta-glass border border-[#D4AF37]/25 p-4">
          <div className="text-xs text-[#A8A6B3]">Coord. Expense Eligible</div>
          <div className="font-display text-2xl font-bold text-[#F3E5AB] tabular-nums mt-1">
            {formatPkr(totals.coordPayable)}
          </div>
          <div className="text-[11px] text-emerald-400 mt-0.5">Bills cleared &amp; unlocked</div>
        </div>
        <div className="bkta-glass border border-[#D4AF37]/25 p-4">
          <div className="text-xs text-[#A8A6B3]">Locked Coordination Pool</div>
          <div className="font-display text-2xl font-bold text-amber-300 tabular-nums mt-1">
            {formatPkr(totals.coordLocked)}
          </div>
          <div className="text-[11px] text-[#A8A6B3] mt-0.5">Locked until bill cleared</div>
        </div>
      </div>

      {statusMsg && (
        <div className="border border-emerald-500/60 bg-emerald-950/40 px-4 py-3 text-xs text-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <span>{statusMsg}</span>
          {reminderLaunchLink && (
            <a
              href={reminderLaunchLink.href}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 bg-emerald-600 text-white font-bold px-3 py-1.5 text-xs hover:bg-emerald-500 shrink-0"
            >
              <MessageCircle className="w-3.5 h-3.5" /> {reminderLaunchLink.label}
            </a>
          )}
        </div>
      )}

      {/* Individual Ledgers Selector Cards */}
      <div className="bkta-glass border border-[#D4AF37]/25 p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[11px] uppercase tracking-[0.2em] text-[#D4AF37] font-semibold">
              Dedicated Accounts &amp; Ledgers
            </p>
            <h3 className="font-display text-2xl font-bold text-[#F7F3E8]">
              Production Houses &amp; Coordinators ({ledgers.length})
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={exportProductionBillingCsv}
              className="min-h-[38px] inline-flex items-center gap-1.5 border border-[#D4AF37]/35 bg-[#111116] text-[#F3E5AB] px-3 py-1.5 text-xs font-semibold cursor-pointer hover:border-[#D4AF37]"
            >
              <Download className="w-3.5 h-3.5 text-[#D4AF37]" /> Export Ledgers CSV
            </button>
            {canManageLedgers && (
              <select
                value={payoutAccount}
                onChange={(e) => setPayoutAccount(e.target.value as FinancialAccount)}
                className="bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
              >
                {FINANCIAL_ACCOUNTS.map((acct) => (
                  <option key={acct} value={acct}>
                    Settlement Account: {acct}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {loading ? (
          <p className="text-xs text-[#A8A6B3]">Loading dedicated production ledgers...</p>
        ) : ledgers.length === 0 ? (
          <p className="text-xs text-[#A8A6B3]">
            No dedicated production house or coordinator ledgers created yet.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {ledgers.map((l) => {
              const active = selectedLedgerId === l.id;
              const pendingBal = Math.max(0, (l.totalBilledPkr || 0) - (l.totalClearedPkr || 0));
              return (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => setSelectedLedgerId(active ? 'ALL' : l.id || 'ALL')}
                  className={`text-left p-4 border cursor-pointer transition-colors space-y-2 ${
                    active
                      ? 'bg-[#15151d] border-[#D4AF37] border-t-2 border-t-[#D4AF37]'
                      : 'bg-[#070709] border-[#D4AF37]/25 hover:border-[#D4AF37]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                    <span className="text-[#D4AF37] uppercase">
                      {l.entityType === 'coordinator' ? 'Coordinator' : 'Production House'}
                    </span>
                    <span className="text-[#A8A6B3]">
                      Default {formatPkr(l.defaultPerHeadCoordPkr)}/head
                    </span>
                  </div>
                  <div className="font-display text-xl font-bold text-[#F7F3E8] truncate">
                    {l.name}
                  </div>
                  <div className="text-[11px] text-[#A8A6B3] truncate">
                    {l.contactPerson} · {l.contactPhone} · {l.city}
                  </div>
                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#D4AF37]/15 text-[11px] font-mono tabular-nums">
                    <div>
                      <span className="text-[#A8A6B3] block">Billed / Pending</span>
                      <span className="text-[#F7F3E8]">{formatPkr(l.totalBilledPkr)}</span>{' '}
                      <span className="text-rose-300">({formatPkr(pendingBal)})</span>
                    </div>
                    <div>
                      <span className="text-[#A8A6B3] block">Coord. Accrued / Paid</span>
                      <span className="text-[#F3E5AB]">{formatPkr(l.totalCoordExpensePkr)}</span>{' '}
                      <span className="text-emerald-400">({formatPkr(l.totalCoordPaidPkr)})</span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Create Ledger & Issue Billing Forms (Admin / Accounts / Agency Manager) */}
      {canManageLedgers && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Form A: New Dedicated Ledger */}
          <form
            onSubmit={handleCreateLedger}
            className="bkta-glass border border-[#D4AF37]/25 p-5 sm:p-6 space-y-4 text-xs"
          >
            <h4 className="font-display text-2xl font-bold text-[#F7F3E8] flex items-center gap-2">
              <Building2 className="w-5 h-5 text-[#D4AF37]" /> Open Dedicated Production / Coordinator Account
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block text-[#A8A6B3]">
                Account Type
                <select
                  value={entityType}
                  onChange={(e) =>
                    setEntityType(e.target.value as 'production_house' | 'coordinator')
                  }
                  className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-[#F7F3E8]"
                >
                  <option value="production_house">Production House</option>
                  <option value="coordinator">Production Coordinator</option>
                </select>
              </label>
              <label className="block text-[#A8A6B3]">
                Default Per-Head Coord. Rate (PKR)
                <input
                  type="number"
                  min={0}
                  value={defaultPerHeadRate}
                  onChange={(e) => setDefaultPerHeadRate(Number(e.target.value))}
                  className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 font-mono text-[#F7F3E8] tabular-nums"
                />
              </label>
              <label className="block text-[#A8A6B3] sm:col-span-2">
                Production House / Coordinator Name *
                <input
                  required
                  value={ledgerName}
                  onChange={(e) => setLedgerName(e.target.value)}
                  maxLength={140}
                  placeholder="e.g. Big Bang Entertainment / Imran Coord."
                  className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-[#F7F3E8]"
                />
              </label>
              <label className="block text-[#A8A6B3]">
                Contact Person *
                <input
                  required
                  value={contactPerson}
                  onChange={(e) => setContactPerson(e.target.value)}
                  maxLength={120}
                  className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-[#F7F3E8]"
                />
              </label>
              <label className="block text-[#A8A6B3]">
                WhatsApp / Contact Phone *
                <input
                  required
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  maxLength={30}
                  placeholder="03XXXXXXXXX"
                  className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 font-mono text-[#F7F3E8]"
                />
              </label>
              <label className="block text-[#A8A6B3]">
                Billing Email
                <input
                  type="email"
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  maxLength={180}
                  className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-[#F7F3E8]"
                />
              </label>
              <label className="block text-[#A8A6B3]">
                City *
                <input
                  required
                  value={ledgerCity}
                  onChange={(e) => setLedgerCity(e.target.value)}
                  maxLength={80}
                  className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-[#F7F3E8]"
                />
              </label>
            </div>
            <button
              type="submit"
              disabled={busy}
              className="min-h-[42px] inline-flex items-center gap-2 bkta-gold-gradient text-[#070709] font-bold px-5 py-2 text-xs cursor-pointer hover:brightness-110 disabled:opacity-50"
            >
              <PlusCircle className="w-4 h-4" /> Create Dedicated Ledger
            </button>
          </form>

          {/* Form B: New Billing + Per-Head Production Coordination Expense */}
          <form
            onSubmit={handleCreateBilling}
            className="bkta-glass border border-[#D4AF37]/25 p-5 sm:p-6 space-y-4 text-xs"
          >
            <h4 className="font-display text-2xl font-bold text-[#F7F3E8] flex items-center gap-2">
              <Wallet className="w-5 h-5 text-[#D4AF37]" /> Log Project Bill &amp; Coordination Expense
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block text-[#A8A6B3] sm:col-span-2">
                Select Dedicated Ledger Account *
                <select
                  required
                  value={billLedgerId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setBillLedgerId(id);
                    const found = ledgers.find((l) => l.id === id);
                    if (found) setPerHeadRate(found.defaultPerHeadCoordPkr);
                  }}
                  className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-[#F7F3E8]"
                >
                  <option value="">-- Choose Production House / Coordinator --</option>
                  {ledgers.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name} ({l.entityType === 'coordinator' ? 'Coordinator' : 'Production'})
                    </option>
                  ))}
                </select>
              </label>

              {projects.length > 0 && (
                <label className="block text-[#A8A6B3]">
                  Link Existing Project
                  <select
                    value={billProjectId}
                    onChange={(e) => {
                      const pid = e.target.value;
                      setBillProjectId(pid);
                      const proj = projects.find((p) => p.id === pid);
                      if (proj) {
                        setBillProjectTitle(proj.title);
                        setHeadCount(proj.requiredCount || 1);
                      }
                    }}
                    className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-[#F7F3E8]"
                  >
                    <option value="">Custom Project Title</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.projectCode} · {p.title}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <label className="block text-[#A8A6B3]">
                Project / Shoot Title *
                <input
                  required
                  value={billProjectTitle}
                  onChange={(e) => setBillProjectTitle(e.target.value)}
                  maxLength={160}
                  placeholder="Drama Shoot / Brand TVC"
                  className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-[#F7F3E8]"
                />
              </label>

              <label className="block text-[#A8A6B3]">
                Coordinator Name
                <input
                  value={coordinatorName}
                  onChange={(e) => setCoordinatorName(e.target.value)}
                  maxLength={120}
                  className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-[#F7F3E8]"
                />
              </label>

              <label className="block text-[#A8A6B3]">
                Artist / Head Count *
                <input
                  type="number"
                  required
                  min={0}
                  max={5000}
                  value={headCount}
                  onChange={(e) => setHeadCount(Number(e.target.value))}
                  className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 font-mono text-[#F7F3E8] tabular-nums"
                />
              </label>

              <label className="block text-[#A8A6B3]">
                Per-Head Coordination Expense (PKR) *
                <input
                  type="number"
                  required
                  min={0}
                  value={perHeadRate}
                  onChange={(e) => setPerHeadRate(Number(e.target.value))}
                  className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 font-mono text-[#F7F3E8] tabular-nums"
                />
              </label>

              <label className="block text-[#A8A6B3]">
                Total Production House Bill (PKR) *
                <input
                  type="number"
                  required
                  min={0}
                  value={totalBillAmountPkr}
                  onChange={(e) => setTotalBillAmountPkr(Number(e.target.value))}
                  className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 font-mono text-[#F7F3E8] tabular-nums"
                />
              </label>

              <label className="block text-[#A8A6B3]">
                Bill Due Date *
                <input
                  type="date"
                  required
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 font-mono text-[#F7F3E8]"
                />
              </label>
            </div>

            <div className="bg-[#070709] border border-[#D4AF37]/30 p-3 flex items-center justify-between">
              <span className="text-[#A8A6B3]">
                Calculated Production Coordination Expense ({headCount} × {formatPkr(perHeadRate)}):
              </span>
              <span className="font-mono font-bold text-[#F3E5AB] tabular-nums">
                {formatPkr(computedCoordExpensePkr)}
              </span>
            </div>

            <label className="block text-[#A8A6B3]">
              Notes
              <input
                value={billNotes}
                onChange={(e) => setBillNotes(e.target.value)}
                maxLength={500}
                className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-[#F7F3E8]"
              />
            </label>

            <button
              type="submit"
              disabled={busy || ledgers.length === 0}
              className="min-h-[42px] inline-flex items-center gap-2 bkta-gold-gradient text-[#070709] font-bold px-5 py-2 text-xs cursor-pointer hover:brightness-110 disabled:opacity-50"
            >
              <PlusCircle className="w-4 h-4" /> Issue Bill &amp; Lock Coordination Expense
            </button>
          </form>
        </div>
      )}

      {/* Side-by-Side Billing & Payment Status List */}
      <div className="bkta-glass border border-[#D4AF37]/25 p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="font-display text-2xl font-bold text-[#F7F3E8]">
              Billing &amp; Payment Status List ({visibleBillings.length})
            </h4>
            <p className="text-xs text-[#A8A6B3]">
              Production Coordination Expenses remain <strong className="text-amber-200">Locked Until Bill Cleared</strong> and become payable only after the production house bill is Cleared / Paid.
            </p>
          </div>
          {selectedLedgerId !== 'ALL' && (
            <button
              type="button"
              onClick={() => setSelectedLedgerId('ALL')}
              className="text-xs text-[#F3E5AB] underline cursor-pointer"
            >
              Show All Accounts
            </button>
          )}
        </div>

        {visibleBillings.length === 0 ? (
          <p className="text-xs text-[#A8A6B3]">No production billing records found.</p>
        ) : (
          <div className="space-y-3">
            {visibleBillings.map((b) => {
              const billBadge = getBillingBadge(b.billPaymentStatus);
              const isCleared =
                b.billPaymentStatus === 'cleared' || b.billPaymentStatus === 'paid';
              const outstanding = Math.max(0, b.totalBillAmountPkr - (b.clearedAmountPkr || 0));

              return (
                <div
                  key={b.billRef}
                  className="bg-[#070709] border border-[#D4AF37]/25 p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-4 text-xs"
                >
                  {/* Left: Project & Coordination Expense Formula */}
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 font-mono">
                      <span className="text-[#D4AF37] font-bold">{b.billRef}</span>
                      <span className={`px-2 py-0.5 text-[10px] font-bold uppercase border ${billBadge.className}`}>
                        {billBadge.label}
                      </span>
                      <span
                        className={`px-2 py-0.5 text-[10px] font-bold uppercase border inline-flex items-center gap-1 ${
                          b.coordinationPayoutStatus === 'paid'
                            ? 'border-emerald-500/60 bg-emerald-950/40 text-emerald-300'
                            : b.coordinationPayoutStatus === 'eligible_payable'
                              ? 'border-[#D4AF37] bg-[#D4AF37]/15 text-[#F3E5AB]'
                              : 'border-amber-500/50 bg-amber-950/30 text-amber-200'
                        }`}
                      >
                        {b.coordinationPayoutStatus === 'locked_until_bill_cleared' ? (
                          <>
                            <Lock className="w-3 h-3" /> Locked Until Bill Cleared
                          </>
                        ) : b.coordinationPayoutStatus === 'eligible_payable' ? (
                          <>
                            <Unlock className="w-3 h-3" /> Coord. Eligible / Payable
                          </>
                        ) : (
                          <>
                            <CheckCircle2 className="w-3 h-3" /> Coord. Paid ({b.coordPaidAtLabel})
                          </>
                        )}
                      </span>
                    </div>

                    <div className="text-sm font-bold text-[#F7F3E8]">
                      {b.productionHouseName} — {b.projectTitle}
                      {b.coordinatorName ? ` (Coord: ${b.coordinatorName})` : ''}
                    </div>

                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-[#A8A6B3] font-mono tabular-nums">
                      <span>
                        Bill: <strong className="text-[#F7F3E8]">{formatPkr(b.totalBillAmountPkr)}</strong>
                      </span>
                      <span>
                        Cleared: <strong className="text-emerald-400">{formatPkr(b.clearedAmountPkr)}</strong>
                      </span>
                      <span>
                        Pending: <strong className="text-rose-300">{formatPkr(outstanding)}</strong>
                      </span>
                      <span>
                        Prod. Coordination Expense:{' '}
                        <strong className="text-[#F3E5AB]">
                          {b.headCount} × {formatPkr(b.perHeadCoordRatePkr)} ={' '}
                          {formatPkr(b.totalCoordExpensePkr)}
                        </strong>
                      </span>
                    </div>

                    <div className="text-[11px] text-[#A8A6B3]">
                      Due: <span className="font-mono">{b.dueDate}</span>
                      {b.reminderCount > 0 && (
                        <span className="ml-3 text-[#F3E5AB]">
                          · Reminders Sent: {b.reminderCount} ({b.lastReminderChannel} at{' '}
                          {b.lastReminderAtLabel})
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Right: Side-by-Side Status Switcher, Coordination Release, One-Click Reminder */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {canManageLedgers && (
                      <select
                        value={b.billPaymentStatus}
                        disabled={busy}
                        onChange={(e) =>
                          void handleUpdateBillPaymentStatus(b, e.target.value as BillPaymentStatus)
                        }
                        aria-label={`Billing status for ${b.billRef}`}
                        className="min-h-[38px] bg-[#111116] border border-[#D4AF37]/30 px-2.5 py-1.5 text-xs text-[#F7F3E8]"
                      >
                        <option value="pending">Status: Payment Pending</option>
                        <option value="partially_paid">Status: Partially Paid</option>
                        <option value="cleared">Status: Payment Cleared</option>
                        <option value="paid">Status: Payment Cleared / Paid</option>
                      </select>
                    )}

                    {canManageLedgers &&
                      b.coordinationPayoutStatus !== 'paid' && (
                        <button
                          type="button"
                          disabled={busy || !isCleared}
                          onClick={() => void handleReleaseCoordinationExpense(b)}
                          title={
                            isCleared
                              ? 'Release Production Coordination Expense'
                              : 'Locked until Production House bill payment is cleared'
                          }
                          className={`min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold cursor-pointer ${
                            isCleared
                              ? 'bkta-gold-gradient text-[#070709] hover:brightness-110'
                              : 'border border-amber-500/40 text-amber-200/70 cursor-not-allowed opacity-70'
                          }`}
                        >
                          {isCleared ? (
                            <>
                              <Wallet className="w-3.5 h-3.5" /> Pay Coord. Expense
                            </>
                          ) : (
                            <>
                              <ShieldAlert className="w-3.5 h-3.5" /> Locked
                            </>
                          )}
                        </button>
                      )}

                    {canSendReminder && !isCleared && (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleSendPaymentReminder(b, 'WhatsApp')}
                          className="min-h-[38px] inline-flex items-center gap-1.5 border border-[#D4AF37]/50 text-[#F3E5AB] px-3 py-1.5 text-xs font-semibold cursor-pointer hover:bg-[#D4AF37]/10"
                        >
                          <BellRing className="w-3.5 h-3.5 text-[#E11D48]" /> Remind (WhatsApp)
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleSendPaymentReminder(b, 'Email')}
                          className="min-h-[38px] inline-flex items-center gap-1.5 border border-[#D4AF37]/30 text-[#A8A6B3] px-3 py-1.5 text-xs font-semibold cursor-pointer hover:border-[#D4AF37] hover:text-[#F7F3E8]"
                        >
                          <Mail className="w-3.5 h-3.5" /> Email Reminder
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
