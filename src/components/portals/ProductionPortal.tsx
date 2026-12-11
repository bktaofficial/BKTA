import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { type User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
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
  Building2,
  CheckCircle2,
  Clock,
  FileText,
  FolderKanban,
  Lock,
  MapPin,
  PlusCircle,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Smartphone,
  Star,
  Users,
  Wallet,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../firebase';
import { useCompanySettings } from '../../context/CompanySettingsContext';
import { SUPER_ADMIN_EMAILS } from '../../utils/portalSession';
import {
  PAKISTAN_CITIES,
  computeOverallRubric,
  formatPkr,
  safeTruncate,
  type ArtistProfile,
  type ArtistShowcaseRecord,
  type ProductionLeadRecord,
  type ProductionRegistrationRecord,
  type ProjectRecord,
  type StaffRoleRecord,
  type TalentHireRequestRecord,
} from '../../types/bkta';
import { BktaLocationMap } from '../common/BktaLocationMap';
import { CastingDirectory } from './CastingDirectory';
import { ProductionBillingModule } from './ProductionBillingModule';
import { AndroidAppCompanionPanel } from '../common/AndroidAppCompanionPanel';

interface ProductionPortalProps {
  user: User;
  onNavigateBrief: (requestedArtist?: ArtistShowcaseRecord) => void;
}

export function ProductionPortal({ user, onNavigateBrief }: ProductionPortalProps) {
  const { settings } = useCompanySettings();
  const [activeTab, setActiveTab] = useState<'workspace' | 'directory' | 'billing_ratings' | 'android_app'>(
    'workspace'
  );
  const [clearanceChecked, setClearanceChecked] = useState(false);
  const [isApprovedPartner, setIsApprovedPartner] = useState(false);
  const [prodRegistration, setProdRegistration] = useState<ProductionRegistrationRecord | null>(
    null
  );

  // Onboarding Registration Form State
  const [entityType, setEntityType] = useState<'production_house' | 'coordinator'>(
    'production_house'
  );
  const [companyName, setCompanyName] = useState('');
  const [contactPerson, setContactPerson] = useState(user.displayName || '');
  const [contactPhone, setContactPhone] = useState('');
  const [contactEmail, setContactEmail] = useState(user.email || '');
  const [regCity, setRegCity] = useState('Karachi');
  const [ntnOrPortfolio, setNtnOrPortfolio] = useState('');
  const [regBio, setRegBio] = useState('');
  const [regBusy, setRegBusy] = useState(false);
  const [regNotice, setRegNotice] = useState<string | null>(null);

  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [leads, setLeads] = useState<ProductionLeadRecord[]>([]);
  const [talentRequests, setTalentRequests] = useState<TalentHireRequestRecord[]>([]);
  const [artists, setArtists] = useState<ArtistProfile[]>([]);
  const [loading, setLoading] = useState(true);

  // Talent Rating Rubric State
  const [artistSearch, setArtistSearch] = useState('');
  const [selectedArtist, setSelectedArtist] = useState<ArtistProfile | null>(null);
  const [actingSkill, setActingSkill] = useState(4);
  const [cameraConfidence, setCameraConfidence] = useState(4);
  const [punctuality, setPunctuality] = useState(4);
  const [professionalism, setProfessionalism] = useState(4);
  const [ratingNotes, setRatingNotes] = useState('');
  const [ratingBusy, setRatingBusy] = useState(false);
  const [ratingMsg, setRatingMsg] = useState<string | null>(null);

  const loadProductionPortal = useCallback(async () => {
    setLoading(true);
    try {
      const emailLower = (user.email || '').toLowerCase();
      const superAdminMatch =
        emailLower === settings.superAdminEmail.toLowerCase() ||
        SUPER_ADMIN_EMAILS.has(emailLower);

      const [staffSnap, adminSnap, regSnap] = await Promise.all([
        getDoc(doc(db, 'staff_roles', user.uid)).catch(() => null),
        getDoc(doc(db, 'admins', user.uid)).catch(() => null),
        getDoc(doc(db, 'production_registrations', user.uid)).catch(() => null),
      ]);

      const staffData = staffSnap?.exists() ? (staffSnap.data() as StaffRoleRecord) : null;
      const regData = regSnap?.exists()
        ? ({ id: regSnap.id, ...regSnap.data() } as ProductionRegistrationRecord)
        : null;
      setProdRegistration(regData);

      const approved =
        superAdminMatch ||
        Boolean(adminSnap?.exists()) ||
        Boolean(staffData?.active && staffData.role === 'production_house');

      setIsApprovedPartner(approved);
      setClearanceChecked(true);

      if (!approved) {
        setLoading(false);
        return;
      }

      const [projSnap, leadSnap, reqSnap, artistSnap] = await Promise.all([
        getDocs(
          query(collection(db, 'projects'), where('productionHouseUid', '==', user.uid), limit(40))
        ),
        getDocs(
          query(
            collection(db, 'production_leads'),
            where('submittedBy', '==', user.uid),
            limit(40)
          )
        ),
        getDocs(
          query(
            collection(db, 'talent_requests'),
            where('productionHouseUid', '==', user.uid),
            limit(40)
          )
        ).catch(() => null),
        getDocs(query(collection(db, 'artists'), limit(100))).catch(() => null),
      ]);

      setProjects(projSnap.docs.map((d) => ({ id: d.id, ...(d.data() as ProjectRecord) })));
      setLeads(leadSnap.docs.map((d) => ({ id: d.id, ...(d.data() as ProductionLeadRecord) })));
      if (reqSnap) {
        setTalentRequests(
          reqSnap.docs.map((d) => ({ id: d.id, ...(d.data() as TalentHireRequestRecord) }))
        );
      }
      if (artistSnap) {
        setArtists(
          artistSnap.docs
            .map((d) => ({ id: d.id, ...(d.data() as ArtistProfile) }))
            .filter((a) => a.verificationStatus === 'verified')
        );
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'projects');
    } finally {
      setLoading(false);
    }
  }, [settings.superAdminEmail, user.email, user.uid]);

  useEffect(() => {
    void loadProductionPortal();
  }, [loadProductionPortal]);

  async function handleSubmitOnboarding(e: FormEvent) {
    e.preventDefault();
    if (!companyName.trim() || !contactPerson.trim() || !contactPhone.trim() || !contactEmail.trim()) {
      return;
    }
    setRegBusy(true);
    setRegNotice(null);
    try {
      const payload: ProductionRegistrationRecord = {
        uid: user.uid,
        entityType,
        companyName: safeTruncate(companyName, 140),
        contactPerson: safeTruncate(contactPerson, 120),
        contactPhone: safeTruncate(contactPhone, 30),
        contactEmail: safeTruncate(contactEmail, 180),
        city: safeTruncate(regCity, 80),
        ntnOrPortfolio: safeTruncate(ntnOrPortfolio, 200),
        bio: safeTruncate(regBio, 1000),
        status: 'pending_approval',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'production_registrations', user.uid), payload);
      setProdRegistration(payload);
      setRegNotice(
        'Your Production House / Coordinator details have been submitted to BKTA Agency Owner Bushra Khan for verification.'
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `production_registrations/${user.uid}`);
    } finally {
      setRegBusy(false);
    }
  }

  function selectArtistForRating(artist: ArtistProfile) {
    setSelectedArtist(artist);
    const ir = artist.internalRating;
    setActingSkill(ir?.actingSkill || 4);
    setCameraConfidence(ir?.cameraConfidence || 4);
    setPunctuality(ir?.punctuality || 4);
    setProfessionalism(ir?.professionalism || 4);
    setRatingNotes(ir?.notes || '');
    setRatingMsg(null);
  }

  async function handleSubmitTalentRating(e: FormEvent) {
    e.preventDefault();
    if (!selectedArtist?.id) return;
    setRatingBusy(true);
    setRatingMsg(null);
    const overall = computeOverallRubric({
      actingSkill,
      cameraConfidence,
      punctuality,
      professionalism,
    });
    const stamp = new Date().toISOString().slice(0, 10);

    try {
      await updateDoc(doc(db, 'artists', selectedArtist.id), {
        rating: overall,
        ratingCount: increment(1),
        internalRating: {
          actingSkill: Math.min(5, Math.max(1, actingSkill)),
          cameraConfidence: Math.min(5, Math.max(1, cameraConfidence)),
          punctuality: Math.min(5, Math.max(1, punctuality)),
          professionalism: Math.min(5, Math.max(1, professionalism)),
          overall,
          notes: safeTruncate(ratingNotes, 500),
          ratedBy: safeTruncate(user.displayName || user.email || 'Production House', 140),
          ratedByRole: 'production_house',
          updatedAtLabel: stamp,
        },
        updatedAt: serverTimestamp(),
      });

      setArtists((prev) =>
        prev.map((a) =>
          a.id === selectedArtist.id
            ? {
                ...a,
                rating: overall,
                internalRating: {
                  actingSkill,
                  cameraConfidence,
                  punctuality,
                  professionalism,
                  overall,
                  notes: ratingNotes,
                  ratedBy: user.displayName || user.email || 'Production House',
                  ratedByRole: 'production_house',
                  updatedAtLabel: stamp,
                },
              }
            : a
        )
      );
      setRatingMsg(
        `Submitted internal rating (${overall.toFixed(1)}/5 ★) for ${selectedArtist.fullName}. Saved to BKTA Casting Records.`
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `artists/${selectedArtist.id}`);
    } finally {
      setRatingBusy(false);
    }
  }

  const filteredArtists = useMemo(() => {
    const q = artistSearch.trim().toLowerCase();
    if (!q) return artists.slice(0, 40);
    return artists
      .filter(
        (a) =>
          a.fullName.toLowerCase().includes(q) ||
          a.artistCode.toLowerCase().includes(q) ||
          a.city.toLowerCase().includes(q)
      )
      .slice(0, 40);
  }, [artists, artistSearch]);

  const totalBilled = projects.reduce((sum, p) => sum + (p.totalBilledPkr || 0), 0);
  const totalReceived = projects.reduce((sum, p) => sum + (p.totalReceivedPkr || 0), 0);
  const balanceDue = Math.max(0, totalBilled - totalReceived);

  if (!clearanceChecked && loading) {
    return (
      <section className="max-w-4xl mx-auto px-4 sm:px-5 py-14 text-sm text-[#A8A6B3]">
        Checking Production House onboarding &amp; approval status...
      </section>
    );
  }

  // Gate 1: Production House / Coordinator MUST submit company/coordinator details before accessing talent directory
  if (!isApprovedPartner) {
    return (
      <section className="max-w-4xl mx-auto px-4 sm:px-5 py-8 sm:py-12 space-y-6">
        <div className="border-b border-[#D4AF37]/25 pb-5">
          <p className="text-xs uppercase tracking-[0.2em] text-[#D4AF37] font-semibold">
            Production House &amp; Coordinator Onboarding
          </p>
          <h2 className="font-display text-3xl sm:text-4xl font-bold text-[#F3E5AB] mt-1">
            Register Your Production House / Coordinator Profile
          </h2>
          <p className="text-xs sm:text-sm text-[#A8A6B3] mt-2 leading-relaxed">
            To protect BKTA talent privacy, Production Houses and Casting Coordinators must first
            submit verified production details for Agency Owner approval before browsing the
            private Casting Directory or sending talent hire requests.
          </p>
        </div>

        {regNotice && (
          <div className="border border-emerald-500/60 bg-emerald-950/40 p-4 text-xs text-emerald-200 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{regNotice}</span>
          </div>
        )}

        {prodRegistration && prodRegistration.status === 'pending_approval' ? (
          <div className="bkta-glass border-2 border-[#D4AF37]/60 p-6 sm:p-8 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-[#F3E5AB]">
                <Clock className="w-6 h-6 text-[#D4AF37]" />
                <div>
                  <h3 className="font-display text-2xl font-bold text-[#F7F3E8]">
                    Onboarding Application Pending Owner Approval
                  </h3>
                  <p className="text-xs text-[#A8A6B3]">
                    Submitted by {prodRegistration.contactPerson} ({prodRegistration.companyName})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void loadProductionPortal()}
                className="min-h-[40px] inline-flex items-center gap-1.5 border border-[#D4AF37]/40 px-4 py-2 text-xs text-[#F3E5AB] hover:border-[#D4AF37] cursor-pointer shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Refresh Approval Status
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 bg-[#070709] border border-[#D4AF37]/20 p-4 text-xs">
              <div>
                <div className="text-[#A8A6B3]">Account Type</div>
                <div className="font-semibold text-[#F7F3E8] mt-0.5 capitalize">
                  {prodRegistration.entityType.replace(/_/g, ' ')}
                </div>
              </div>
              <div>
                <div className="text-[#A8A6B3]">Company / Production House</div>
                <div className="font-semibold text-[#F7F3E8] mt-0.5">
                  {prodRegistration.companyName}
                </div>
              </div>
              <div>
                <div className="text-[#A8A6B3]">City &amp; Contact</div>
                <div className="font-mono text-[#D4AF37] mt-0.5">
                  {prodRegistration.city} · {prodRegistration.contactPhone}
                </div>
              </div>
            </div>

            <div className="border border-[#D4AF37]/25 bg-[#111116] p-4 text-xs text-[#A8A6B3] flex items-start gap-2.5">
              <Lock className="w-4 h-4 text-[#D4AF37] shrink-0 mt-0.5" />
              <span>
                Once Agency Owner {settings.superAdminName} approves your application, your private Casting
                Directory, Talent Request Desk and Billing Ledger unlock automatically. For urgent
                clearance, call {settings.phoneDisplay}.
              </span>
            </div>
          </div>
        ) : prodRegistration && prodRegistration.status === 'rejected' ? (
          <div className="bkta-glass border border-[#E11D48]/60 p-6 space-y-3 text-xs">
            <div className="flex items-center gap-2 text-rose-300 font-semibold text-sm">
              <ShieldAlert className="w-5 h-5" /> Onboarding Application Not Approved
            </div>
            <p className="text-[#A8A6B3]">
              {prodRegistration.rejectionReason ||
                `Please contact BKTA Agency Owner on ${settings.phoneDisplay} to verify production credentials.`}
            </p>
          </div>
        ) : (
          <form
            onSubmit={handleSubmitOnboarding}
            className="bkta-glass border border-[#D4AF37]/30 border-t-2 border-t-[#D4AF37] p-6 sm:p-8 space-y-4"
          >
            <h3 className="font-display text-2xl font-bold text-[#F7F3E8]">
              Production Partner Onboarding Details
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <label className="block text-[#A8A6B3]">
                Account Role Type *
                <select
                  value={entityType}
                  onChange={(e) =>
                    setEntityType(e.target.value as 'production_house' | 'coordinator')
                  }
                  className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm text-[#F7F3E8]"
                >
                  <option value="production_house">Production House / Brand / Agency</option>
                  <option value="coordinator">Casting Coordinator / Line Producer</option>
                </select>
              </label>
              <label className="block text-[#A8A6B3]">
                Production House / Coordinator Firm Name *
                <input
                  required
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  maxLength={140}
                  placeholder="e.g. Big Bang Entertainment / Dreamweaver Films"
                  className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm text-[#F7F3E8]"
                />
              </label>
              <label className="block text-[#A8A6B3]">
                Authorized Contact Person *
                <input
                  required
                  value={contactPerson}
                  onChange={(e) => setContactPerson(e.target.value)}
                  maxLength={120}
                  className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm text-[#F7F3E8]"
                />
              </label>
              <label className="block text-[#A8A6B3]">
                Official Mobile / WhatsApp *
                <input
                  required
                  type="tel"
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  maxLength={30}
                  placeholder="03XXXXXXXXX"
                  className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm font-mono text-[#F7F3E8]"
                />
              </label>
              <label className="block text-[#A8A6B3]">
                Official Email *
                <input
                  required
                  type="email"
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  maxLength={180}
                  className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm text-[#F7F3E8]"
                />
              </label>
              <label className="block text-[#A8A6B3]">
                Primary City *
                <select
                  value={regCity}
                  onChange={(e) => setRegCity(e.target.value)}
                  className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm text-[#F7F3E8]"
                >
                  {PAKISTAN_CITIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-[#A8A6B3] sm:col-span-2">
                NTN / Portfolio Link / Recent Broadcast Projects
                <input
                  value={ntnOrPortfolio}
                  onChange={(e) => setNtnOrPortfolio(e.target.value)}
                  maxLength={200}
                  placeholder="Website, YouTube channel, or drama/commercial credits..."
                  className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm text-[#F7F3E8]"
                />
              </label>
              <label className="block text-[#A8A6B3] sm:col-span-2">
                Production Profile &amp; Typical Casting Requirements
                <textarea
                  rows={3}
                  value={regBio}
                  onChange={(e) => setRegBio(e.target.value)}
                  maxLength={1000}
                  placeholder="Briefly describe the types of projects and talent you cast for..."
                  className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm text-[#F7F3E8]"
                />
              </label>
            </div>
            <button
              type="submit"
              disabled={regBusy}
              className="w-full sm:w-auto min-h-[46px] inline-flex items-center justify-center gap-2 bkta-gold-gradient text-[#070709] font-bold px-6 py-3 text-xs cursor-pointer hover:brightness-110 disabled:opacity-50"
            >
              <Send className="w-4 h-4" />
              {regBusy ? 'Submitting Profile...' : 'Submit Details for Owner Approval'}
            </button>
          </form>
        )}
      </section>
    );
  }

  return (
    <section className="max-w-6xl mx-auto px-4 sm:px-5 py-8 sm:py-10 space-y-6 sm:space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#D4AF37]/25 pb-5">
        <div className="min-w-0">
          <p className="text-xs uppercase tracking-[0.2em] text-[#D4AF37] font-semibold">
            Production House Partner Workspace
          </p>
          <h2 className="font-display text-3xl sm:text-4xl font-bold text-[#F3E5AB] break-words">
            {prodRegistration?.companyName || user.displayName || user.email}
          </h2>
        </div>
        <button
          type="button"
          onClick={() => onNavigateBrief()}
          className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 bkta-gold-gradient text-[#070709] font-bold px-5 py-2.5 text-xs cursor-pointer hover:brightness-110 shrink-0"
        >
          <PlusCircle className="w-4 h-4" /> Submit New Casting Brief
        </button>
      </div>

      {/* Workspace / Casting Directory / Billing & Ratings Switcher */}
      <div className="flex overflow-x-auto sm:flex-wrap gap-2 border-b border-[#D4AF37]/20 pb-3 -mx-1 px-1">
        <button
          type="button"
          onClick={() => setActiveTab('workspace')}
          className={`min-h-[40px] inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold border cursor-pointer whitespace-nowrap shrink-0 ${
            activeTab === 'workspace'
              ? 'bkta-gold-gradient text-[#070709] border-[#D4AF37] font-bold'
              : 'bkta-glass text-[#F7F3E8] border-[#D4AF37]/25 hover:border-[#D4AF37]'
          }`}
        >
          <FolderKanban className="w-3.5 h-3.5" /> Projects, Briefs &amp; Requests (
          {talentRequests.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('directory')}
          className={`min-h-[40px] inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold border cursor-pointer whitespace-nowrap shrink-0 ${
            activeTab === 'directory'
              ? 'bkta-gold-gradient text-[#070709] border-[#D4AF37] font-bold'
              : 'bkta-glass text-[#F7F3E8] border-[#D4AF37]/25 hover:border-[#D4AF37]'
          }`}
        >
          <Users className="w-3.5 h-3.5" /> Private Casting Directory
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('billing_ratings')}
          className={`min-h-[40px] inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold border cursor-pointer whitespace-nowrap shrink-0 ${
            activeTab === 'billing_ratings'
              ? 'bkta-gold-gradient text-[#070709] border-[#D4AF37] font-bold'
              : 'bkta-glass text-[#F7F3E8] border-[#D4AF37]/25 hover:border-[#D4AF37]'
          }`}
        >
          <Wallet className="w-3.5 h-3.5" /> Billing Ledger &amp; Talent Rating
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('android_app')}
          className={`min-h-[40px] inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold border cursor-pointer whitespace-nowrap shrink-0 ${
            activeTab === 'android_app'
              ? 'bkta-gold-gradient text-[#070709] border-[#D4AF37] font-bold'
              : 'bkta-glass text-[#F7F3E8] border-[#D4AF37]/25 hover:border-[#D4AF37]'
          }`}
        >
          <Smartphone className="w-3.5 h-3.5" /> Android App &amp; Live Sync
        </button>
      </div>

      {activeTab === 'android_app' && (
        <AndroidAppCompanionPanel
          defaultPreviewHash="#portal/production"
          portalLabel="Production Partner App"
        />
      )}

      {activeTab === 'directory' && (
        <CastingDirectory
          compactHeader
          productionUserUid={user.uid}
          productionCompanyName={prodRegistration?.companyName || user.displayName || user.email || 'Production House'}
          coordinatorName={prodRegistration?.contactPerson || user.displayName || 'Coordinator'}
          onRequestSubmitted={() => void loadProductionPortal()}
        />
      )}

      {activeTab === 'billing_ratings' && (
        <div className="space-y-8">
          {/* Structured Internal Talent Rating Rubric (Private from Artist View) */}
          <div className="bkta-glass border border-[#D4AF37]/25 border-t-2 border-t-[#D4AF37] p-5 sm:p-6 space-y-5">
            <div>
              <p className="text-[11px] uppercase tracking-[0.2em] text-[#D4AF37] font-semibold">
                Internal Agency &amp; Production Review
              </p>
              <h3 className="font-display text-2xl sm:text-3xl font-bold text-[#F7F3E8]">
                Rate On-Set Talent Performance (1–5 ★ Rubric)
              </h3>
              <p className="text-xs text-[#A8A6B3] mt-1">
                Structured scoring across Acting Skill, Camera Confidence, Punctuality and
                Professionalism. Internal rubric notes remain strictly confidential from public
                artist portals.
              </p>
            </div>

            {ratingMsg && (
              <div className="border border-emerald-500/60 bg-emerald-950/40 px-4 py-3 text-xs text-emerald-200 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{ratingMsg}</span>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
              <div className="lg:col-span-2 space-y-3">
                <div className="flex items-center gap-2 bg-[#070709] border border-[#D4AF37]/30 px-3 py-2">
                  <Search className="w-4 h-4 text-[#D4AF37]" />
                  <input
                    value={artistSearch}
                    onChange={(e) => setArtistSearch(e.target.value)}
                    placeholder="Search verified artist or BKTA code..."
                    className="flex-1 bg-transparent text-xs text-[#F7F3E8] outline-none"
                  />
                </div>
                <div className="border border-[#D4AF37]/25 bg-[#070709] divide-y divide-[#D4AF37]/15 max-h-80 overflow-y-auto">
                  {filteredArtists.length === 0 ? (
                    <div className="p-4 text-xs text-[#A8A6B3]">No verified artists matched.</div>
                  ) : (
                    filteredArtists.map((a) => (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => selectArtistForRating(a)}
                        className={`w-full text-left p-3 text-xs cursor-pointer transition-colors flex items-center justify-between gap-2 ${
                          selectedArtist?.id === a.id
                            ? 'bg-[#D4AF37]/15 border-l-2 border-l-[#D4AF37]'
                            : 'hover:bg-[#111116]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-[#F7F3E8] truncate">{a.fullName}</div>
                          <div className="font-mono text-[11px] text-[#A8A6B3]">
                            {a.artistCode} · {a.city}
                          </div>
                        </div>
                        <span className="font-mono text-[#F3E5AB] shrink-0">
                          ★ {(a.rating || 0).toFixed(1)}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              </div>

              <div className="lg:col-span-3 bg-[#070709] border border-[#D4AF37]/25 p-5">
                {!selectedArtist ? (
                  <p className="text-xs text-[#A8A6B3]">
                    Select any verified artist from the left list to submit an internal on-set
                    performance rating.
                  </p>
                ) : (
                  <form onSubmit={handleSubmitTalentRating} className="space-y-4 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D4AF37]/20 pb-3">
                      <div>
                        <div className="font-mono text-[#D4AF37]">{selectedArtist.artistCode}</div>
                        <div className="font-display text-2xl font-bold text-[#F7F3E8]">
                          {selectedArtist.fullName}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-[11px] text-[#A8A6B3]">Computed Score</div>
                        <div className="font-mono text-xl font-bold text-[#F3E5AB] tabular-nums">
                          ★{' '}
                          {computeOverallRubric({
                            actingSkill,
                            cameraConfidence,
                            punctuality,
                            professionalism,
                          }).toFixed(1)}{' '}
                          / 5.0
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {(
                        [
                          ['Acting Skill', actingSkill, setActingSkill],
                          ['Camera Confidence', cameraConfidence, setCameraConfidence],
                          ['Punctuality', punctuality, setPunctuality],
                          ['Professionalism', professionalism, setProfessionalism],
                        ] as const
                      ).map(([label, val, setter]) => (
                        <div key={label} className="space-y-1.5">
                          <div className="flex justify-between text-[#A8A6B3]">
                            <span>{label}</span>
                            <span className="font-mono text-[#F3E5AB]">{val} / 5</span>
                          </div>
                          <div className="flex gap-1.5">
                            {[1, 2, 3, 4, 5].map((star) => (
                              <button
                                key={star}
                                type="button"
                                onClick={() => setter(star)}
                                className={`flex-1 py-1.5 border flex items-center justify-center cursor-pointer transition-colors ${
                                  star <= val
                                    ? 'border-[#D4AF37] bg-[#D4AF37]/20 text-[#F3E5AB]'
                                    : 'border-[#D4AF37]/20 bg-[#111116] text-[#A8A6B3]/50'
                                }`}
                              >
                                <Star className={`w-3.5 h-3.5 ${star <= val ? 'fill-[#D4AF37]' : ''}`} />
                              </button>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>

                    <label className="block text-[#A8A6B3]">
                      Production Director Notes (Internal Agency Record Only)
                      <textarea
                        rows={2}
                        maxLength={500}
                        value={ratingNotes}
                        onChange={(e) => setRatingNotes(e.target.value)}
                        placeholder="Camera presence, dialogue delivery, call-time discipline..."
                        className="mt-1.5 w-full bg-[#111116] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
                      />
                    </label>

                    <button
                      type="submit"
                      disabled={ratingBusy}
                      className="min-h-[42px] bkta-gold-gradient text-[#070709] font-bold px-5 py-2 text-xs cursor-pointer hover:brightness-110 disabled:opacity-50"
                    >
                      {ratingBusy ? 'Saving Rubric...' : 'Save Internal Talent Rating'}
                    </button>
                  </form>
                )}
              </div>
            </div>
          </div>

          {/* Dedicated Production Billing & Coordination Ledger */}
          <ProductionBillingModule
            currentUserUid={user.uid}
            isSuperAdmin={false}
            isOwner={false}
            isProductionHouse={true}
            productionHouseUid={user.uid}
            projects={projects}
          />
        </div>
      )}

      {activeTab === 'workspace' && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bkta-glass border border-[#D4AF37]/25 p-5">
              <div className="text-xs text-[#A8A6B3]">Total Billed</div>
              <div className="font-display text-3xl font-bold text-[#F7F3E8] tabular-nums mt-1">
                {formatPkr(totalBilled)}
              </div>
            </div>
            <div className="bkta-glass border border-[#D4AF37]/25 p-5">
              <div className="text-xs text-[#A8A6B3]">Cleared / Paid</div>
              <div className="font-display text-3xl font-bold text-emerald-400 tabular-nums mt-1">
                {formatPkr(totalReceived)}
              </div>
            </div>
            <div className="bkta-glass border border-[#D4AF37]/25 p-5">
              <div className="text-xs text-[#A8A6B3]">Balance Payable</div>
              <div className="font-display text-3xl font-bold text-[#F3E5AB] tabular-nums mt-1">
                {formatPkr(balanceDue)}
              </div>
            </div>
          </div>

          {loading ? (
            <p className="text-sm text-[#A8A6B3]">Loading production records...</p>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bkta-glass border border-[#D4AF37]/25 p-6">
                <h3 className="font-display text-2xl font-bold text-[#F7F3E8] mb-4 flex items-center gap-2">
                  <Building2 className="w-5 h-5 text-[#D4AF37]" /> Active &amp; Closed Projects
                </h3>
                {projects.length === 0 ? (
                  <p className="text-xs text-[#A8A6B3]">
                    No opened projects are linked to your UID yet. Once BKTA opens a project from
                    your brief, call-sheet progress and invoices appear here automatically.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {projects.map((p) => (
                      <div key={p.id} className="bg-[#070709] border border-[#D4AF37]/25 p-4 text-xs">
                        <div className="flex justify-between font-mono text-[#D4AF37] mb-1">
                          <span>{p.projectCode}</span>
                          <span>
                            {p.status} · {p.invoiceStatus}
                          </span>
                        </div>
                        <div className="text-sm font-semibold text-[#F7F3E8]">{p.title}</div>
                        <div className="text-[#A8A6B3] mt-1">
                          Shoot: {p.shootDate} · City: {p.city} · Cast Size: {p.requiredCount}
                        </div>
                        {typeof p.totalBilledPkr === 'number' && (
                          <div className="mt-2 font-mono text-[#F3E5AB] tabular-nums">
                            Billed: {formatPkr(p.totalBilledPkr)} · Paid:{' '}
                            {formatPkr(p.totalReceivedPkr || 0)}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="bkta-glass border border-[#D4AF37]/25 p-6">
                <h3 className="font-display text-2xl font-bold text-[#F7F3E8] mb-4 flex items-center gap-2">
                  <FileText className="w-5 h-5 text-[#D4AF37]" /> Submitted Casting Briefs
                </h3>
                {leads.length === 0 ? (
                  <p className="text-xs text-[#A8A6B3]">No briefs submitted yet under this account.</p>
                ) : (
                  <div className="space-y-3">
                    {leads.map((l) => (
                      <div key={l.id} className="bg-[#070709] border border-[#D4AF37]/25 p-4 text-xs">
                        <div className="flex justify-between font-mono text-[#D4AF37] mb-1">
                          <span>{l.productionHouse}</span>
                          <span>{l.status}</span>
                        </div>
                        <div className="text-sm font-semibold text-[#F7F3E8]">{l.projectTitle}</div>
                        <div className="text-[#A8A6B3] mt-1">
                          {l.city} · Required: {l.requiredCount} · Dates:{' '}
                          {l.shootDates || 'Flexible'}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Sent Talent Hire Requests (Handled Confidentially via Agency Owner Bushra Khan) */}
              <div className="lg:col-span-2 bkta-glass border border-[#D4AF37]/30 border-t-2 border-t-[#D4AF37] p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display text-2xl font-bold text-[#F7F3E8] flex items-center gap-2">
                      <Send className="w-5 h-5 text-[#D4AF37]" /> Sent Talent Requests to Agency
                      Owner
                    </h3>
                    <p className="text-xs text-[#A8A6B3] mt-0.5">
                      Track direct talent hire requests routed to Agency Owner Bushra Khan. Artist
                      contacts are never exposed directly — Owner lines up approved talent for your
                      call-sheet.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('directory')}
                    className="min-h-[38px] px-4 py-2 text-xs font-bold border border-[#D4AF37]/50 text-[#F3E5AB] hover:bg-[#D4AF37]/10 cursor-pointer shrink-0"
                  >
                    Browse Directory to Request Talent
                  </button>
                </div>

                {talentRequests.length === 0 ? (
                  <p className="text-xs text-[#A8A6B3]">
                    No individual artist hire requests sent yet. Open the Private Casting Directory
                    to select &amp; request artists via Agency Owner.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {talentRequests.map((req) => (
                      <div
                        key={req.id || req.requestRef}
                        className="bg-[#070709] border border-[#D4AF37]/25 p-4 text-xs space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2 font-mono">
                          <span className="text-[#D4AF37]">{req.requestRef}</span>
                          <span
                            className={`px-2 py-0.5 border text-[10px] font-bold uppercase ${
                              req.status === 'approved_lined_up'
                                ? 'border-emerald-500/60 bg-emerald-950/40 text-emerald-300'
                                : req.status === 'declined'
                                  ? 'border-rose-500/60 bg-rose-950/40 text-rose-300'
                                  : 'border-[#D4AF37]/50 bg-[#D4AF37]/15 text-[#F3E5AB]'
                            }`}
                          >
                            {req.status === 'approved_lined_up'
                              ? 'Approved & Lined Up'
                              : req.status === 'declined'
                                ? 'Unavailable'
                                : 'Pending Owner Review'}
                          </span>
                        </div>
                        <div className="text-sm font-semibold text-[#F7F3E8]">
                          {req.requestedArtistName}{' '}
                          <span className="font-mono text-xs text-[#D4AF37]">
                            ({req.requestedArtistCode})
                          </span>
                        </div>
                        <div className="text-[#A8A6B3]">
                          Project: <span className="text-[#F7F3E8]">{req.projectTitle}</span> ·{' '}
                          {req.city} · {req.shootDates || 'Flexible dates'}
                        </div>
                        {req.ownerNotes && (
                          <div className="border-t border-[#D4AF37]/15 pt-1.5 text-[#F3E5AB]">
                            Owner Line-Up Note: {req.ownerNotes}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
              {/* Shoot City & BKTA Karachi Office Map */}
              <div className="lg:col-span-2 bkta-glass border border-[#D4AF37]/25 p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display text-2xl font-bold text-[#F7F3E8] flex items-center gap-2">
                      <MapPin className="w-5 h-5 text-[#D4AF37]" /> Shoot Hub &amp; BKTA Karachi Coordination Desk
                    </h3>
                    <p className="text-xs text-[#A8A6B3] mt-0.5">
                      {projects[0]
                        ? `Active project base: ${projects[0].title} (${projects[0].city}) · Head Office: ${settings.headOfficeAddress}`
                        : `BKTA Head Office: ${settings.headOfficeAddress} · Tel: ${settings.phoneDisplay}`}
                    </p>
                  </div>
                </div>
                <BktaLocationMap
                  title={
                    projects[0]
                      ? `${projects[0].title} — ${projects[0].city}`
                      : `${settings.agencyName} — Head Office`
                  }
                  address={projects[0]?.locationAddress || settings.headOfficeAddress}
                  city={projects[0]?.city || prodRegistration?.city || 'Karachi'}
                  heightClass="h-[280px]"
                  enableRoutePlanner={true}
                />
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
