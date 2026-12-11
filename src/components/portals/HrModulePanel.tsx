import { useEffect, useState, type FormEvent } from 'react';
import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  CheckCircle2,
  FileSignature,
  Printer,
  ShieldCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../firebase';
import { useCompanySettings } from '../../context/CompanySettingsContext';
import {
  BKTA_AGENCY_INFO,
  STAFF_ROLE_DEFINITIONS,
  formatCnicInput,
  formatPkr,
  getStaffRoleLabel,
  safeTruncate,
  type HrEmploymentStatus,
  type HrRecord,
  type StaffRoleType,
} from '../../types/bkta';

interface HrModulePanelProps {
  currentUserUid: string;
  isSuperAdmin: boolean;
  isOwner: boolean;
  isAgencyManager?: boolean;
}

const HR_DESIGNATIONS: StaffRoleType[] = [
  'agency_manager',
  'receptionist',
  'registration_officer',
  'talent_manager',
  'social_media',
  'owner',
];

function generateEmployeeCode(): string {
  const yr = new Date().getFullYear();
  const rnd = String(Math.floor(100 + Math.random() * 899));
  return `BKTA-EMP-${yr}-${rnd}`;
}

export function HrModulePanel({
  currentUserUid,
  isSuperAdmin,
  isOwner,
  isAgencyManager = false,
}: HrModulePanelProps) {
  const { settings } = useCompanySettings();
  const canEditHr = isSuperAdmin || isAgencyManager;
  const [records, setRecords] = useState<HrRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [agreementModalRecord, setAgreementModalRecord] = useState<HrRecord | null>(null);

  // Joining Form State
  const [fullName, setFullName] = useState('');
  const [fatherOrGuardianName, setFatherOrGuardianName] = useState('');
  const [cnic, setCnic] = useState('');
  const [contactWhatsapp, setContactWhatsapp] = useState('');
  const [email, setEmail] = useState('');
  const [designation, setDesignation] = useState<StaffRoleType>('agency_manager');
  const [joiningDate, setJoiningDate] = useState(new Date().toISOString().slice(0, 10));
  const [monthlySalaryPkr, setMonthlySalaryPkr] = useState(45000);
  const [emergencyContact, setEmergencyContact] = useState('');
  const [dutiesSummary, setDutiesSummary] = useState(STAFF_ROLE_DEFINITIONS.agency_manager.duties);
  const [termsNotes, setTermsNotes] = useState(
    'Full-time Karachi studio & field commitment, strict artist data & financial confidentiality, 30-day notice period.'
  );

  async function loadHrRecords() {
    setLoading(true);
    try {
      const snap = await getDocs(query(collection(db, 'hr_records'), limit(100)));
      const rows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as HrRecord) }));
      rows.sort((a, b) => (b.joiningDate || '').localeCompare(a.joiningDate || ''));
      setRecords(rows);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'hr_records');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadHrRecords();
  }, []);

  function handleDesignationChange(nextRole: StaffRoleType) {
    setDesignation(nextRole);
    setDutiesSummary(STAFF_ROLE_DEFINITIONS[nextRole]?.duties || '');
  }

  async function handleCreateHrRecord(e: FormEvent) {
    e.preventDefault();
    if (!canEditHr) return;
    setBusy(true);
    setStatusMsg(null);

    const empCode = generateEmployeeCode();
    try {
      const payload: Omit<HrRecord, 'id'> = {
        employeeCode: empCode,
        fullName: safeTruncate(fullName, 120),
        fatherOrGuardianName: safeTruncate(fatherOrGuardianName, 120),
        cnic: safeTruncate(cnic, 24),
        contactWhatsapp: safeTruncate(contactWhatsapp, 24),
        email: safeTruncate(email.toLowerCase(), 180),
        designation,
        joiningDate: safeTruncate(joiningDate, 40),
        monthlySalaryPkr: Math.max(0, Math.round(monthlySalaryPkr)),
        emergencyContact: safeTruncate(emergencyContact, 120),
        dutiesSummary: safeTruncate(dutiesSummary, 1000),
        termsNotes: safeTruncate(termsNotes, 1000),
        agreementStatus: 'pending_signature',
        createdBy: currentUserUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      await setDoc(doc(db, 'hr_records', empCode), payload);
      setStatusMsg(
        `Employee Joining Record (${empCode}) created for ${payload.fullName}. Print their Employment Agreement below.`
      );
      setFullName('');
      setFatherOrGuardianName('');
      setCnic('');
      setContactWhatsapp('');
      setEmail('');
      setEmergencyContact('');
      await loadHrRecords();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `hr_records/${empCode}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateAgreementStatus(
    record: HrRecord,
    nextStatus: HrEmploymentStatus
  ) {
    if (!canEditHr || !record.id) return;
    setBusy(true);
    setStatusMsg(null);
    const today = new Date().toISOString().slice(0, 10);
    try {
      await updateDoc(doc(db, 'hr_records', record.id), {
        agreementStatus: nextStatus,
        ...(nextStatus === 'signed' || nextStatus === 'active'
          ? { signedAtLabel: record.signedAtLabel || today }
          : {}),
        updatedAt: serverTimestamp(),
      });
      setStatusMsg(`${record.fullName} updated to ${nextStatus.replace(/_/g, ' ')}.`);
      await loadHrRecords();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `hr_records/${record.id}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="no-print bkta-glass border border-[#D4AF37]/30 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <p className="text-[11px] uppercase tracking-[0.2em] text-[#D4AF37] font-semibold">
            Human Resources &amp; Compliance
          </p>
          <h3 className="font-display text-2xl sm:text-3xl font-bold text-[#F3E5AB]">
            Employee Joining Forms &amp; Employment Agreements
          </h3>
          <p className="text-xs text-[#A8A6B3] mt-1">
            Onboard agency personnel with CNIC &amp; emergency records, assign designation duties,
            track signed status and print official BKTA employment agreements.
          </p>
        </div>
        {isOwner && !canEditHr && (
          <span className="text-xs font-mono text-[#F3E5AB] border border-[#D4AF37]/40 px-3 py-1.5 shrink-0">
            Executive View (Editing: Super Admin / Agency Manager)
          </span>
        )}
      </div>

      {statusMsg && (
        <div className="no-print border border-emerald-500/60 bg-emerald-950/40 px-4 py-3 text-xs text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      {/* Employee Joining Form */}
      {canEditHr && (
        <form
          onSubmit={handleCreateHrRecord}
          className="no-print bkta-glass border border-[#D4AF37]/25 border-t-2 border-t-[#D4AF37] p-5 sm:p-6 space-y-5"
        >
          <div className="flex items-center justify-between gap-2 border-b border-[#D4AF37]/20 pb-3">
            <h4 className="font-display text-2xl font-bold text-[#F7F3E8] flex items-center gap-2">
              <UserPlus className="w-5 h-5 text-[#D4AF37]" /> New Employee Joining Form
            </h4>
            <span className="text-[11px] font-mono text-[#D4AF37]">Generates Printable Contract</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
            <label className="block text-[#A8A6B3]">
              Employee Full Name *
              <input
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                maxLength={120}
                placeholder="Full Name as per CNIC"
                className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-sm text-[#F7F3E8]"
              />
            </label>
            <label className="block text-[#A8A6B3]">
              Parentage / Father or Guardian Name *
              <input
                required
                value={fatherOrGuardianName}
                onChange={(e) => setFatherOrGuardianName(e.target.value)}
                maxLength={120}
                className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-sm text-[#F7F3E8]"
              />
            </label>
            <label className="block text-[#A8A6B3]">
              CNIC Number *
              <input
                required
                value={cnic}
                onChange={(e) => setCnic(formatCnicInput(e.target.value))}
                maxLength={15}
                inputMode="numeric"
                placeholder="42101-1234567-1"
                className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-sm font-mono text-[#F7F3E8]"
              />
            </label>
            <label className="block text-[#A8A6B3]">
              Contact / WhatsApp Number *
              <input
                required
                value={contactWhatsapp}
                onChange={(e) => setContactWhatsapp(e.target.value)}
                maxLength={24}
                placeholder="03XXXXXXXXX"
                className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-sm font-mono text-[#F7F3E8]"
              />
            </label>
            <label className="block text-[#A8A6B3]">
              Official Email *
              <input
                required
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                maxLength={180}
                placeholder="staff@bktalentagency.com"
                className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-sm text-[#F7F3E8]"
              />
            </label>
            <label className="block text-[#A8A6B3]">
              Designation *
              <select
                value={designation}
                onChange={(e) => handleDesignationChange(e.target.value as StaffRoleType)}
                className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-sm text-[#F7F3E8]"
              >
                {HR_DESIGNATIONS.map((role) => (
                  <option key={role} value={role}>
                    {getStaffRoleLabel(role)}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-[#A8A6B3]">
              Joining Date *
              <input
                required
                type="date"
                value={joiningDate}
                onChange={(e) => setJoiningDate(e.target.value)}
                className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-sm font-mono text-[#F7F3E8]"
              />
            </label>
            <label className="block text-[#A8A6B3]">
              Monthly Compensation (PKR) *
              <input
                required
                type="number"
                min={0}
                value={monthlySalaryPkr}
                onChange={(e) => setMonthlySalaryPkr(Number(e.target.value))}
                className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-sm font-mono text-[#F7F3E8] tabular-nums"
              />
            </label>
            <label className="block text-[#A8A6B3]">
              Emergency Contact (Name &amp; Phone) *
              <input
                required
                value={emergencyContact}
                onChange={(e) => setEmergencyContact(e.target.value)}
                maxLength={120}
                placeholder="Brother / Parent · 03XXXXXXXXX"
                className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-sm text-[#F7F3E8]"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
            <label className="block text-[#A8A6B3]">
              Official Role Duties &amp; Scope *
              <textarea
                required
                rows={3}
                maxLength={1000}
                value={dutiesSummary}
                onChange={(e) => setDutiesSummary(e.target.value)}
                className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
              />
            </label>
            <label className="block text-[#A8A6B3]">
              Salary, Confidentiality &amp; Employment Terms
              <textarea
                rows={3}
                maxLength={1000}
                value={termsNotes}
                onChange={(e) => setTermsNotes(e.target.value)}
                className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
              />
            </label>
          </div>

          <button
            type="submit"
            disabled={busy}
            className="min-h-[44px] inline-flex items-center gap-2 bkta-gold-gradient text-[#070709] font-bold px-6 py-2.5 text-xs cursor-pointer hover:brightness-110 disabled:opacity-50"
          >
            <FileSignature className="w-4 h-4" />
            {busy ? 'Saving HR Record...' : 'Save Joining Form & Generate Agreement'}
          </button>
        </form>
      )}

      {/* Employee Directory & Agreement Status List */}
      <div className="no-print bkta-glass border border-[#D4AF37]/25 p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="font-display text-2xl font-bold text-[#F7F3E8]">
            Staff &amp; HR Agreement Registry ({records.length})
          </h4>
          <span className="text-xs font-mono text-[#D4AF37]">
            Active Staff:{' '}
            {records.filter((r) => r.agreementStatus === 'active' || r.agreementStatus === 'signed').length}
          </span>
        </div>

        {loading ? (
          <p className="text-xs text-[#A8A6B3]">Loading HR files...</p>
        ) : records.length === 0 ? (
          <p className="text-xs text-[#A8A6B3]">
            No employee joining records filed yet. Submit the form above to generate an official
            employment record &amp; printable contract.
          </p>
        ) : (
          <div className="space-y-3">
            {records.map((rec) => {
              const badgeTone =
                rec.agreementStatus === 'active'
                  ? 'border-emerald-500/60 bg-emerald-950/40 text-emerald-300'
                  : rec.agreementStatus === 'signed'
                    ? 'border-[#D4AF37] bg-[#D4AF37]/10 text-[#F3E5AB]'
                    : rec.agreementStatus === 'inactive'
                      ? 'border-[#E11D48]/50 bg-[#E11D48]/10 text-rose-300'
                      : 'border-amber-500/50 bg-amber-950/30 text-amber-200';
              return (
                <div
                  key={rec.employeeCode}
                  className="bg-[#070709] border border-[#D4AF37]/25 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-xs"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[#D4AF37] font-semibold">
                        {rec.employeeCode}
                      </span>
                      <span className={`px-2 py-0.5 text-[10px] font-mono uppercase border ${badgeTone}`}>
                        {rec.agreementStatus.replace(/_/g, ' ')}
                      </span>
                      {rec.signedAtLabel && (
                        <span className="text-[11px] font-mono text-[#A8A6B3]">
                          Signed: {rec.signedAtLabel}
                        </span>
                      )}
                    </div>
                    <div className="text-sm font-bold text-[#F7F3E8]">
                      {rec.fullName}{' '}
                      <span className="text-xs font-normal text-[#A8A6B3]">
                        (s/o, d/o {rec.fatherOrGuardianName})
                      </span>
                    </div>
                    <div className="text-[#F3E5AB] font-semibold">
                      {getStaffRoleLabel(rec.designation)} · Joined {rec.joiningDate} · Salary:{' '}
                      <span className="font-mono">{formatPkr(rec.monthlySalaryPkr)}/mo</span>
                    </div>
                    <div className="text-[11px] text-[#A8A6B3] font-mono">
                      CNIC: {rec.cnic} · WhatsApp: {rec.contactWhatsapp} · Email: {rec.email}
                    </div>
                    <div className="text-[11px] text-[#A8A6B3]">
                      Emergency: {rec.emergencyContact}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {canEditHr && (
                      <select
                        value={rec.agreementStatus}
                        disabled={busy}
                        onChange={(e) =>
                          void handleUpdateAgreementStatus(
                            rec,
                            e.target.value as HrEmploymentStatus
                          )
                        }
                        className="min-h-[38px] bg-[#111116] border border-[#D4AF37]/30 px-2.5 py-1.5 text-xs text-[#F7F3E8]"
                      >
                        <option value="pending_signature">Pending Signature</option>
                        <option value="signed">Agreement Signed</option>
                        <option value="active">Active Employee</option>
                        <option value="inactive">Inactive / Relieved</option>
                      </select>
                    )}
                    <button
                      type="button"
                      onClick={() => setAgreementModalRecord(rec)}
                      className="min-h-[38px] inline-flex items-center gap-1.5 bkta-gold-gradient text-[#070709] font-bold px-3.5 py-1.5 text-xs cursor-pointer hover:brightness-110"
                    >
                      <Printer className="w-3.5 h-3.5" /> Employment Agreement
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Printable Official Employment Agreement Preview Modal */}
      {agreementModalRecord && (
        <div
          className="fixed inset-0 z-50 bg-[#070709]/92 flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-w-3xl w-full max-h-[94vh] overflow-y-auto bg-[#FBF8F1] text-[#111116] border-2 border-[#D4AF37] p-6 sm:p-8 space-y-6 print-only-card relative">
            <button
              type="button"
              onClick={() => setAgreementModalRecord(null)}
              aria-label="Close agreement modal"
              className="no-print absolute right-3 top-3 min-h-[38px] min-w-[38px] inline-flex items-center justify-center border border-slate-300 text-slate-700 hover:bg-slate-200 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="flex items-center justify-between border-b-2 border-[#C59B27] pb-4 pr-8">
              <div className="flex items-center gap-3">
                <img src="/bkta-logo.png" alt="BKTA" className="h-10 w-auto bg-[#070709] p-1" />
                <div>
                  <div className="font-display text-xl font-bold text-[#070709]">
                    {settings.agencyName}
                  </div>
                  <div className="text-[11px] text-slate-600">
                    NTN: {settings.ntn} · {settings.headOfficeAddress}
                  </div>
                </div>
              </div>
              <div className="text-right font-mono text-xs">
                <div className="font-bold text-[#8A6914]">EMPLOYMENT AGREEMENT</div>
                <div>{agreementModalRecord.employeeCode}</div>
              </div>
            </div>

            <div className="space-y-4 text-xs leading-relaxed text-slate-800">
              <p>
                This Employment Agreement is executed on{' '}
                <strong>{agreementModalRecord.joiningDate}</strong> between{' '}
                <strong>{settings.agencyName}</strong> (Karachi) and{' '}
                <strong>{agreementModalRecord.fullName}</strong>, Son/Daughter/Spouse of{' '}
                <strong>{agreementModalRecord.fatherOrGuardianName}</strong>, holding CNIC{' '}
                <strong className="font-mono">{agreementModalRecord.cnic}</strong>.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-100 border border-slate-300 p-4">
                <div>
                  <div className="text-[10px] uppercase text-slate-500">Designation</div>
                  <div className="font-bold text-slate-900">
                    {getStaffRoleLabel(agreementModalRecord.designation)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase text-slate-500">Monthly Remuneration</div>
                  <div className="font-mono font-bold text-slate-900">
                    {formatPkr(agreementModalRecord.monthlySalaryPkr)} / Month
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase text-slate-500">Official Contact &amp; Email</div>
                  <div className="font-mono">
                    {agreementModalRecord.contactWhatsapp} · {agreementModalRecord.email}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase text-slate-500">Emergency Contact</div>
                  <div>{agreementModalRecord.emergencyContact}</div>
                </div>
              </div>

              <div>
                <h5 className="font-bold uppercase tracking-wider text-[11px] text-[#8A6914] mb-1">
                  1. Core Responsibilities &amp; Duties
                </h5>
                <p>{agreementModalRecord.dutiesSummary}</p>
              </div>

              <div>
                <h5 className="font-bold uppercase tracking-wider text-[11px] text-[#8A6914] mb-1">
                  2. Confidentiality, Talent Safety &amp; Compensation Terms
                </h5>
                <p>
                  {agreementModalRecord.termsNotes ||
                    'Strict confidentiality of artist CNIC/contact records, transparent daily cashbook reporting and adherence to BKTA zero-exploitation casting standards.'}{' '}
                  All fee receipts, artist payments and production ledgers must be logged through
                  official BKTA accounts. Unauthorized collection or solicitation from artists is
                  strictly prohibited and grounds for immediate termination.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-8">
                <div className="border-t border-slate-400 pt-2">
                  <div className="font-display text-lg font-bold text-slate-900">
                    {settings.proprietorName} &amp; {settings.superAdminName}
                  </div>
                  <div className="text-[11px] text-slate-600">
                    Authorized Signatory · BKTA Management (Karachi)
                  </div>
                </div>
                <div className="border-t border-slate-400 pt-2">
                  <div className="font-bold text-slate-900">{agreementModalRecord.fullName}</div>
                  <div className="text-[11px] text-slate-600">
                    Employee Signature · CNIC {agreementModalRecord.cnic}
                  </div>
                </div>
              </div>
            </div>

            <div className="no-print flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-300">
              <span className="inline-flex items-center gap-1.5 text-xs text-slate-700 font-semibold">
                <ShieldCheck className="w-4 h-4 text-emerald-700" />
                Status: {agreementModalRecord.agreementStatus.replace(/_/g, ' ').toUpperCase()}
              </span>
              <button
                type="button"
                onClick={() => window.print()}
                className="min-h-[42px] inline-flex items-center gap-2 bg-[#070709] text-[#F3E5AB] font-bold px-5 py-2 text-xs cursor-pointer hover:bg-slate-800"
              >
                <Printer className="w-4 h-4" /> Print / Save PDF Employment Agreement
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
