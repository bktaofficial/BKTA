import { useEffect, useState, type FormEvent } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { Award, CheckCircle2, Clock, Search, ShieldAlert, ShieldCheck, Star } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../firebase';
import { useCompanySettings } from '../../context/CompanySettingsContext';
import {
  VALIDATION_PATTERNS,
  type PublicVerificationRecord,
} from '../../types/bkta';

interface VerifyIdPageProps {
  initialCode?: string;
}

export function VerifyIdPage({ initialCode = '' }: VerifyIdPageProps) {
  const { settings } = useCompanySettings();
  const [queryCode, setQueryCode] = useState(initialCode.toUpperCase());
  const [loading, setLoading] = useState(false);
  const [record, setRecord] = useState<PublicVerificationRecord | null>(null);
  const [searchedCode, setSearchedCode] = useState<string | null>(null);
  const [validationMsg, setValidationMsg] = useState<string | null>(null);

  async function runLookup(codeToCheck: string) {
    const clean = codeToCheck.trim().toUpperCase();
    setValidationMsg(null);
    setRecord(null);

    if (!VALIDATION_PATTERNS.artistCode.test(clean)) {
      setValidationMsg('Enter a valid BKTA Artist Code in format BKTA-YYYY-NNNNN (e.g. BKTA-2026-00128).');
      return;
    }

    setLoading(true);
    setSearchedCode(clean);
    try {
      const snap = await getDoc(doc(db, 'public_verifications', clean));
      if (snap.exists()) {
        setRecord({ id: snap.id, ...(snap.data() as PublicVerificationRecord) });
      } else {
        setRecord(null);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `public_verifications/${clean}`);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (initialCode && VALIDATION_PATTERNS.artistCode.test(initialCode.toUpperCase())) {
      setQueryCode(initialCode.toUpperCase());
      void runLookup(initialCode);
    }
  }, [initialCode]);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void runLookup(queryCode);
  }

  return (
    <section className="max-w-4xl mx-auto px-4 sm:px-5 py-8 sm:py-12">
      <div className="mb-6 sm:mb-8">
        <p className="text-xs uppercase tracking-[0.2em] text-[#D4AF37] font-semibold mb-2">
          Public Authenticity Check
        </p>
        <h2 className="font-display text-3xl sm:text-4xl font-bold text-[#F3E5AB] mb-3">
          Verify Artist ID &amp; Certificate
        </h2>
        <p className="text-[#A8A6B3] max-w-2xl text-sm leading-relaxed">
          Scan any BKTA QR code or enter the unique Artist Code (for example{' '}
          <span className="font-mono text-[#F7F3E8]">BKTA-2026-00128</span>) to verify active agency
          registration, official tier and shoot record. Personal CNIC and phone numbers are never
          exposed publicly.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="bkta-glass border-t-2 border-t-[#D4AF37] p-6 mb-8"
      >
        <label className="block text-xs uppercase tracking-wider text-[#A8A6B3] mb-2">
          BKTA Artist Code (Also Referral Code)
        </label>
        <div className="flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            value={queryCode}
            onChange={(e) => setQueryCode(e.target.value.toUpperCase())}
            placeholder="BKTA-2026-00128"
            maxLength={32}
            className="flex-1 bg-[#070709] border border-[#D4AF37]/30 px-4 py-3 text-sm font-mono text-[#F7F3E8] focus:border-[#D4AF37] outline-none"
          />
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center justify-center gap-2 bkta-gold-gradient font-bold px-6 py-3 text-sm cursor-pointer hover:brightness-110 transition-all disabled:opacity-60"
          >
            <Search className="w-4 h-4" />
            {loading ? 'Checking Registry...' : 'Verify Record'}
          </button>
        </div>
        {validationMsg && <p className="text-xs text-[#F3E5AB] mt-3">{validationMsg}</p>}
      </form>

      {searchedCode && !loading && !record && (
        <div className="bkta-glass p-6 flex items-start gap-4">
          <ShieldAlert className="w-6 h-6 text-[#D4AF37] shrink-0 mt-0.5" />
          <div>
            <h3 className="font-display text-xl font-bold text-[#F7F3E8] mb-1">
              No Official Record Found for {searchedCode}
            </h3>
            <p className="text-sm text-[#A8A6B3]">
              This code does not match an active verified record in BKTA’s official database. If
              someone presented this ID or casting call claiming to represent BKTA, contact our
              Karachi office immediately at {settings.phoneDisplay}.
            </p>
          </div>
        </div>
      )}

      {record && (
        <div className="bkta-glass border-t-2 border-t-[#D4AF37] p-5 sm:p-8">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[#D4AF37]/20">
            <div className="flex items-center gap-3">
              {record.verificationStatus === 'verified' ? (
                <ShieldCheck className="w-8 h-8 text-emerald-400 shrink-0" />
              ) : (
                <Clock className="w-8 h-8 text-[#F3E5AB] shrink-0" />
              )}
              <div>
                <p className="font-mono text-xs text-[#D4AF37]">{record.artistCode}</p>
                <h3 className="font-display text-2xl sm:text-3xl font-bold text-[#F7F3E8] leading-tight">
                  {record.fullName}
                </h3>
              </div>
            </div>
            <div className="sm:text-right">
              <div className="text-xs uppercase tracking-wider text-[#A8A6B3]">
                Verification Status
              </div>
              <div
                className={`text-sm font-bold ${
                  record.verificationStatus === 'verified'
                    ? 'text-emerald-400'
                    : record.verificationStatus === 'rejected'
                      ? 'text-rose-400'
                      : 'text-[#F3E5AB]'
                }`}
              >
                {record.verificationStatus === 'verified'
                  ? 'Verified BKTA Artist'
                  : record.verificationStatus === 'pending_office_verification'
                    ? 'Pending Office Audition'
                    : record.verificationStatus === 'rejected'
                      ? 'Suspended / Rejected'
                      : 'Pending Payment Confirmation'}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 sm:gap-6 pt-6">
            <div>
              <div className="text-xs text-[#A8A6B3] mb-1">Experience &amp; Growth Tier</div>
              <div className="text-sm font-semibold text-[#F7F3E8]">
                {record.experienceTier} · {record.growthTier}
              </div>
            </div>
            <div>
              <div className="text-xs text-[#A8A6B3] mb-1">Official Status</div>
              <div className="text-sm font-semibold text-[#F3E5AB] tabular-nums inline-flex items-center gap-1.5">
                <Star className="w-4 h-4 fill-[#D4AF37] text-[#D4AF37]" />
                {record.rating > 0 ? `${record.rating.toFixed(1)} / 5.0` : 'Verified Talent'}
              </div>
            </div>
            <div>
              <div className="text-xs text-[#A8A6B3] mb-1">Shoots Completed</div>
              <div className="text-sm font-semibold text-[#F7F3E8] tabular-nums">
                {record.shootsCompleted} Verified Shoots
              </div>
            </div>
            <div>
              <div className="text-xs text-[#A8A6B3] mb-1">Experience Certificate</div>
              <div className="text-sm font-semibold text-[#F7F3E8] inline-flex items-center gap-1.5">
                {record.certificateIssued ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" /> Issued &amp; Genuine
                  </>
                ) : (
                  <>
                    <Award className="w-4 h-4 text-[#A8A6B3]" /> Active Registry
                  </>
                )}
              </div>
            </div>
          </div>

          {(record.city || (record.categories && record.categories.length > 0)) && (
            <div className="mt-6 pt-4 border-t border-[#D4AF37]/20 text-xs text-[#A8A6B3] flex flex-wrap gap-x-6 gap-y-2">
              {record.city && <span>Base City: {record.city}</span>}
              {record.categories && record.categories.length > 0 && (
                <span>Categories: {record.categories.join(' · ')}</span>
              )}
              {record.performanceTags && record.performanceTags.length > 0 && (
                <span>Badges: {record.performanceTags.join(' · ')}</span>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
