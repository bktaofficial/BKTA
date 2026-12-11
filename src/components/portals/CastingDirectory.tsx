import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { formatHeightDisplay } from '../../utils/growthMetrics';
import { addDoc, collection, getDocs, limit, query, serverTimestamp, where } from 'firebase/firestore';
import {
  CheckCircle2,
  Clapperboard,
  ExternalLink,
  Film,
  Lock,
  MapPin,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Star,
  Tag,
  UserCheck,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../firebase';
import { useCompanySettings } from '../../context/CompanySettingsContext';
import {
  PAKISTAN_CITIES,
  PERFORMANCE_TAGS,
  getActiveCategories,
  getActiveSkills,
  safeTruncate,
  type ArtistShowcaseRecord,
  type DialogueType,
  type GenderType,
  type ShowcaseWorkItem,
} from '../../types/bkta';

interface CastingDirectoryProps {
  onRequestArtist?: (showcase: ArtistShowcaseRecord) => void;
  onRequestSubmitted?: () => void;
  productionUserUid?: string;
  productionCompanyName?: string;
  coordinatorName?: string;
  compactHeader?: boolean;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'BK';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function CastingDirectory({
  onRequestArtist,
  onRequestSubmitted,
  productionUserUid,
  productionCompanyName,
  coordinatorName,
  compactHeader = false,
}: CastingDirectoryProps) {
  const { settings } = useCompanySettings();
  const activeCategories = useMemo(() => getActiveCategories(settings), [settings]);
  const activeSkills = useMemo(() => getActiveSkills(settings), [settings]);
  const [showcases, setShowcases] = useState<ArtistShowcaseRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filters
  const [searchTerm, setSearchTerm] = useState('');
  const [cityFilter, setCityFilter] = useState('All');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [dialogueFilter, setDialogueFilter] = useState<'All' | DialogueType>('All');
  const [genderFilter, setGenderFilter] = useState<'All' | GenderType>('All');
  const [ageMin, setAgeMin] = useState<number | ''>('');
  const [ageMax, setAgeMax] = useState<number | ''>('');
  const [selectedPerformanceTags, setSelectedPerformanceTags] = useState<string[]>([]);
  const [selectedSkills, setSelectedSkills] = useState<string[]>([]);
  const [availableOnly, setAvailableOnly] = useState(false);
  const [sortBy, setSortBy] = useState<'rating' | 'shoots' | 'works'>('rating');

  // Active detail modal, enlarged image lightbox & hire request modal
  const [selectedArtist, setSelectedArtist] = useState<ArtistShowcaseRecord | null>(null);
  const [lightboxItem, setLightboxItem] = useState<ShowcaseWorkItem | null>(null);
  const [requestTarget, setRequestTarget] = useState<ArtistShowcaseRecord | null>(null);
  const [reqProjectTitle, setReqProjectTitle] = useState('');
  const [reqShootDates, setReqShootDates] = useState('');
  const [reqCity, setReqCity] = useState('Karachi');
  const [reqBudgetPkr, setReqBudgetPkr] = useState(5000);
  const [reqRoleNotes, setReqRoleNotes] = useState('');
  const [reqBusy, setReqBusy] = useState(false);
  const [reqConfirmation, setReqConfirmation] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function fetchDirectory() {
      setLoading(true);
      setLoadError(null);
      try {
        const snap = await getDocs(
          query(
            collection(db, 'artist_showcases'),
            where('published', '==', true),
            limit(80)
          )
        );
        if (!active) return;
        const rows = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as ArtistShowcaseRecord),
        }));
        setShowcases(rows);
      } catch {
        if (active) {
          setLoadError('Unable to load the Casting Directory right now. Please refresh shortly.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    void fetchDirectory();
    return () => {
      active = false;
    };
  }, []);

  const availableTagOptions = useMemo(() => {
    const tagSet = new Set<string>(PERFORMANCE_TAGS);
    showcases.forEach((s) => {
      (s.performanceTags || []).forEach((tg) => {
        if (tg.trim()) tagSet.add(tg.trim());
      });
    });
    return Array.from(tagSet);
  }, [showcases]);

  function togglePerformanceTag(tag: string) {
    setSelectedPerformanceTags((prev) =>
      prev.includes(tag) ? prev.filter((item) => item !== tag) : [...prev, tag]
    );
  }

  function toggleSkillFilter(skill: string) {
    setSelectedSkills((prev) =>
      prev.includes(skill) ? prev.filter((item) => item !== skill) : [...prev, skill]
    );
  }

  const availableSkillOptions = useMemo(() => {
    const skillSet = new Set<string>(activeSkills);
    showcases.forEach((s) => {
      (s.skills || []).forEach((sk) => {
        if (sk.trim()) skillSet.add(sk.trim());
      });
    });
    return Array.from(skillSet);
  }, [showcases, activeSkills]);

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const list = showcases.filter((s) => {
      if (cityFilter !== 'All' && s.city.toLowerCase() !== cityFilter.toLowerCase()) return false;
      if (categoryFilter !== 'All' && !s.categories.includes(categoryFilter)) return false;
      if (dialogueFilter !== 'All' && s.dialogueType !== dialogueFilter) return false;
      if (genderFilter !== 'All' && s.gender !== genderFilter) return false;
      if (ageMin !== '' && Number.isFinite(ageMin) && s.age < ageMin) return false;
      if (ageMax !== '' && Number.isFinite(ageMax) && s.age > ageMax) return false;
      if (availableOnly && !s.available) return false;
      if (selectedPerformanceTags.length > 0) {
        const artistTags = s.performanceTags || [];
        if (!selectedPerformanceTags.every((tg) => artistTags.includes(tg))) return false;
      }
      if (selectedSkills.length > 0) {
        const artistSkills = s.skills || [];
        if (!selectedSkills.every((sk) => artistSkills.includes(sk))) return false;
      }

      if (q) {
        const haystack = [
          s.fullName,
          s.artistCode,
          s.headline,
          s.bio || '',
          s.city,
          s.categories.join(' '),
          s.skills.join(' '),
          (s.performanceTags || []).join(' '),
          s.languages.join(' '),
          (s.items || []).map((i) => `${i.title} ${i.production || ''} ${i.role || ''}`).join(' '),
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (sortBy === 'shoots') return (b.shootsCompleted || 0) - (a.shootsCompleted || 0);
      if (sortBy === 'works') return (b.items?.length || 0) - (a.items?.length || 0);
      if ((b.rating || 0) !== (a.rating || 0)) return (b.rating || 0) - (a.rating || 0);
      return (b.shootsCompleted || 0) - (a.shootsCompleted || 0);
    });
    return list;
  }, [
    showcases,
    searchTerm,
    cityFilter,
    categoryFilter,
    dialogueFilter,
    genderFilter,
    ageMin,
    ageMax,
    selectedPerformanceTags,
    selectedSkills,
    availableOnly,
    sortBy,
  ]);

  function resetFilters() {
    setSearchTerm('');
    setCityFilter('All');
    setCategoryFilter('All');
    setDialogueFilter('All');
    setGenderFilter('All');
    setAgeMin('');
    setAgeMax('');
    setSelectedPerformanceTags([]);
    setSelectedSkills([]);
    setAvailableOnly(false);
  }

  function openHireRequestModal(artist: ArtistShowcaseRecord) {
    if (!productionUserUid && onRequestArtist) {
      onRequestArtist(artist);
      return;
    }
    setRequestTarget(artist);
    setReqCity(artist.city || 'Karachi');
    setReqProjectTitle('');
    setReqShootDates('');
    setReqBudgetPkr(5000);
    setReqRoleNotes(`Requesting ${artist.fullName} (${artist.artistCode}) for upcoming shoot.`);
  }

  async function handleSubmitHireRequest(e: FormEvent) {
    e.preventDefault();
    if (!requestTarget || !productionUserUid) return;
    if (!reqProjectTitle.trim() || !reqRoleNotes.trim()) return;
    setReqBusy(true);
    try {
      const requestRef = `BKTA-REQ-${Date.now().toString().slice(-6)}`;
      await addDoc(collection(db, 'talent_requests'), {
        requestRef,
        productionHouseUid: productionUserUid,
        productionHouseName: safeTruncate(
          productionCompanyName || 'Verified Production House',
          140
        ),
        coordinatorName: safeTruncate(
          coordinatorName || productionCompanyName || 'Production Coordinator',
          120
        ),
        projectTitle: safeTruncate(reqProjectTitle, 160),
        shootDates: safeTruncate(reqShootDates || 'TBD', 80),
        city: safeTruncate(reqCity || requestTarget.city || 'Karachi', 80),
        roleNotes: safeTruncate(reqRoleNotes, 1000),
        offeredBudgetPkr: Math.max(0, Number(reqBudgetPkr) || 0),
        requestedArtistId: requestTarget.artistId || requestTarget.uid,
        requestedArtistCode: requestTarget.artistCode,
        requestedArtistName: requestTarget.fullName,
        requestedArtistCity: safeTruncate(requestTarget.city, 80),
        status: 'pending_owner_review',
        ownerNotes: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setReqConfirmation(
        `Request ${requestRef} for ${requestTarget.fullName} (${requestTarget.artistCode}) has been dispatched to Agency Owner Bushra Khan for line-up confirmation.`
      );
      setRequestTarget(null);
      onRequestSubmitted?.();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'talent_requests');
    } finally {
      setReqBusy(false);
    }
  }

  return (
    <section
      className={compactHeader ? 'space-y-6' : 'max-w-6xl mx-auto px-4 sm:px-5 py-8 sm:py-12 space-y-8'}
    >
      {/* Directory Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-[#D4AF37]/20 pb-5">
        <div>
          <p className="text-xs uppercase tracking-[0.22em] text-[#D4AF37] font-semibold mb-1.5">
            Producers &amp; Casting Directors (Private Access)
          </p>
          <h2
            className={`font-display font-bold text-[#F3E5AB] ${
              compactHeader ? 'text-2xl sm:text-3xl' : 'text-3xl sm:text-5xl'
            }`}
          >
            Verified Casting Directory
          </h2>
          <p className="text-sm text-[#A8A6B3] mt-2 max-w-2xl">
            Browse verified BKTA artists, filter by BKTA performance tags &amp; skill badges, inspect
            work reels and send talent booking requests directly to Agency Owner Bushra Khan.
          </p>
        </div>
        <div className="text-xs font-mono text-[#F3E5AB] tabular-nums shrink-0">
          {loading ? 'Loading roster...' : `${filtered.length} of ${showcases.length} Portfolios`}
        </div>
      </div>

      {/* Agency Privacy & Line-Up Guardrail Notice */}
      <div className="bkta-glass border border-[#D4AF37]/40 p-4 flex items-start gap-3 text-xs text-[#F3E5AB]">
        <Lock className="w-4 h-4 text-[#D4AF37] shrink-0 mt-0.5" />
        <div>
          <strong className="text-[#F7F3E8]">BKTA Confidentiality &amp; Owner Line-Up Policy:</strong>{' '}
          Artist mobile numbers, CNIC and WhatsApp contacts are never exposed directly to
          production houses or coordinators. Selecting any artist sends an official hire request
          to Agency Owner Bushra Khan, who confirms availability and lines up the talent.
        </div>
      </div>

      {reqConfirmation && (
        <div className="border border-emerald-500/60 bg-emerald-950/40 p-4 text-xs text-emerald-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
            <span>{reqConfirmation}</span>
          </div>
          <button
            type="button"
            onClick={() => setReqConfirmation(null)}
            className="text-emerald-300 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Filter Toolbar */}
      <div className="bkta-glass border border-[#D4AF37]/25 p-4 sm:p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 text-xs">
          <label className="sm:col-span-2 block text-[#A8A6B3]">
            Search Talent, Tags, Skills or Credits
            <div className="relative mt-1">
              <Search className="w-3.5 h-3.5 text-[#D4AF37] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Name, BKTA code, tag, skill, production..."
                className="w-full bg-[#070709] border border-[#D4AF37]/30 pl-9 pr-3 py-2 text-sm text-[#F7F3E8]"
              />
            </div>
          </label>

          <label className="block text-[#A8A6B3]">
            City
            <select
              value={cityFilter}
              onChange={(e) => setCityFilter(e.target.value)}
              className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-sm text-[#F7F3E8]"
            >
              <option value="All">All Cities</option>
              {PAKISTAN_CITIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-[#A8A6B3]">
            Category
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-sm text-[#F7F3E8]"
            >
              <option value="All">All Categories</option>
              {activeCategories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-[#A8A6B3]">
            Dialogue
            <select
              value={dialogueFilter}
              onChange={(e) => setDialogueFilter(e.target.value as 'All' | DialogueType)}
              className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-sm text-[#F7F3E8]"
            >
              <option value="All">All Types</option>
              <option value="Talky">Talky</option>
              <option value="Mute">Mute</option>
              <option value="Both">Both</option>
            </select>
          </label>

          <label className="block text-[#A8A6B3]">
            Gender
            <select
              value={genderFilter}
              onChange={(e) => setGenderFilter(e.target.value as 'All' | GenderType)}
              className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-sm text-[#F7F3E8]"
            >
              <option value="All">All</option>
              <option value="Male">Male</option>
              <option value="Female">Female</option>
              <option value="Other">Other</option>
            </select>
          </label>
        </div>

        {/* Age Range Filter Row */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs pt-2 border-t border-[#D4AF37]/15">
          <label className="block text-[#A8A6B3]">
            Minimum Age (Yrs)
            <input
              type="number"
              min={1}
              max={100}
              value={ageMin}
              onChange={(e) =>
                setAgeMin(e.target.value === '' ? '' : Math.max(1, Number(e.target.value)))
              }
              placeholder="Any min"
              className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-sm font-mono text-[#F7F3E8]"
            />
          </label>
          <label className="block text-[#A8A6B3]">
            Maximum Age (Yrs)
            <input
              type="number"
              min={1}
              max={100}
              value={ageMax}
              onChange={(e) =>
                setAgeMax(e.target.value === '' ? '' : Math.min(100, Number(e.target.value)))
              }
              placeholder="Any max"
              className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-sm font-mono text-[#F7F3E8]"
            />
          </label>
          <div className="col-span-2 flex items-end text-[11px] text-[#A8A6B3] pb-2">
            Shortlist exact age brackets (e.g. 6–12 child star, 22–32 lead, 45–65 parent roles).
          </div>
        </div>

        {/* Performance Tags Filter */}
        <div className="pt-2 border-t border-[#D4AF37]/15 space-y-2">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="text-[#D4AF37] font-semibold inline-flex items-center gap-1.5">
              <Tag className="w-3.5 h-3.5" /> Filter by BKTA Performance Tags
            </span>
            {selectedPerformanceTags.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedPerformanceTags([])}
                className="text-[11px] text-[#F3E5AB] hover:underline cursor-pointer"
              >
                Clear Tags ({selectedPerformanceTags.length})
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {availableTagOptions.map((tag) => {
              const active = selectedPerformanceTags.includes(tag);
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => togglePerformanceTag(tag)}
                  className={`px-2.5 py-1 text-[11px] border cursor-pointer transition-colors ${
                    active
                      ? 'bkta-gold-gradient text-[#070709] border-[#D4AF37] font-bold'
                      : 'bg-[#070709] text-[#A8A6B3] border-[#D4AF37]/25 hover:border-[#D4AF37] hover:text-[#F7F3E8]'
                  }`}
                >
                  {tag}
                </button>
              );
            })}
          </div>
        </div>

        {/* Specialist Skill Tags Filter */}
        <div className="pt-2 border-t border-[#D4AF37]/15 space-y-2">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="text-[#D4AF37] font-semibold inline-flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" /> Filter by Talent Skill Tags
            </span>
            {selectedSkills.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedSkills([])}
                className="text-[11px] text-[#F3E5AB] hover:underline cursor-pointer"
              >
                Clear Skills ({selectedSkills.length})
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {availableSkillOptions.map((skill) => {
              const active = selectedSkills.includes(skill);
              return (
                <button
                  key={skill}
                  type="button"
                  onClick={() => toggleSkillFilter(skill)}
                  className={`px-2.5 py-1 text-[11px] border cursor-pointer transition-colors ${
                    active
                      ? 'bkta-gold-gradient text-[#070709] border-[#D4AF37] font-bold'
                      : 'bg-[#070709] text-[#A8A6B3] border-[#D4AF37]/25 hover:border-[#D4AF37] hover:text-[#F7F3E8]'
                  }`}
                >
                  {skill}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#D4AF37]/15 text-xs">
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-2 text-[#F7F3E8] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={availableOnly}
                onChange={(e) => setAvailableOnly(e.target.checked)}
                className="accent-[#D4AF37] w-4 h-4"
              />
              Available for immediate shoots
            </label>
            <div className="inline-flex items-center gap-2 text-[#A8A6B3]">
              <span>Sort:</span>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as 'rating' | 'shoots' | 'works')}
                className="bg-[#070709] border border-[#D4AF37]/30 px-2.5 py-1 text-xs text-[#F7F3E8]"
              >
                <option value="rating">Highest Agency Rating</option>
                <option value="shoots">Most Verified Shoots</option>
                <option value="works">Largest Portfolio</option>
              </select>
            </div>
          </div>

          {(searchTerm ||
            cityFilter !== 'All' ||
            categoryFilter !== 'All' ||
            dialogueFilter !== 'All' ||
            genderFilter !== 'All' ||
            ageMin !== '' ||
            ageMax !== '' ||
            selectedPerformanceTags.length > 0 ||
            selectedSkills.length > 0 ||
            availableOnly) && (
            <button
              type="button"
              onClick={resetFilters}
              className="text-xs text-[#F3E5AB] hover:underline cursor-pointer"
            >
              Reset All Filters
            </button>
          )}
        </div>
      </div>

      {/* Directory Content */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {[1, 2, 3].map((n) => (
            <div key={n} className="bkta-glass border border-[#D4AF37]/20 h-96 animate-pulse" />
          ))}
        </div>
      ) : loadError ? (
        <div className="bkta-glass border border-[#E11D48]/50 p-6 text-sm text-rose-200">
          {loadError}
        </div>
      ) : filtered.length === 0 ? (
        <div className="bkta-glass border border-dashed border-[#D4AF37]/60 p-8 text-center space-y-3">
          <Clapperboard className="w-8 h-8 text-[#D4AF37] mx-auto" />
          <h3 className="font-display text-2xl font-bold text-[#F7F3E8]">
            {showcases.length === 0
              ? 'Verified Artist Portfolios Coming Live'
              : 'No Portfolios Match These Filters'}
          </h3>
          <p className="text-xs text-[#A8A6B3] max-w-lg mx-auto leading-relaxed">
            {showcases.length === 0
              ? 'Verified BKTA artists can publish their headshots and work reels from the Artist Showcase section inside their portal. You can also submit a direct casting brief for custom roster shortlisting.'
              : 'Try broadening your city, performance tag, or search filters to view additional verified artists.'}
          </p>
          {showcases.length > 0 && (
            <button
              type="button"
              onClick={resetFilters}
              className="bkta-gold-gradient text-[#070709] font-bold px-5 py-2.5 text-xs cursor-pointer hover:brightness-110"
            >
              Show All Published Artists
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filtered.map((artist) => {
            const worksCount = artist.items?.length || 0;
            const photoSamples = (artist.items || []).filter((i) => i.imageUrl).slice(0, 3);
            const tags = artist.performanceTags || [];
            return (
              <article
                key={artist.artistCode}
                className="bkta-glass border border-[#D4AF37]/25 hover:border-[#D4AF37] transition-all flex flex-col justify-between overflow-hidden"
              >
                <div>
                  {/* Cover Photography */}
                  <div className="relative aspect-[4/3] bg-[#070709] border-b border-[#D4AF37]/20 overflow-hidden">
                    {artist.coverPhotoUrl ? (
                      <img
                        src={artist.coverPhotoUrl}
                        alt={artist.fullName}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center gap-1 text-[#F3E5AB]">
                        <span className="font-display text-4xl font-bold">
                          {getInitials(artist.fullName)}
                        </span>
                        <span className="text-[11px] text-[#A8A6B3]">{artist.artistCode}</span>
                      </div>
                    )}
                  </div>

                  {/* Body */}
                  <div className="p-5 space-y-3">
                    <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-[#D4AF37]">
                      <span className="inline-flex items-center gap-1 text-emerald-400 font-semibold">
                        <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                        Verified
                      </span>
                      <span>
                        {artist.artistCode} · {artist.growthTier}
                      </span>
                    </div>

                    <div>
                      <h3 className="font-display text-2xl font-bold text-[#F7F3E8] leading-tight">
                        {artist.fullName}
                      </h3>
                      <p className="text-xs text-[#F3E5AB] mt-0.5 line-clamp-1">{artist.headline}</p>
                    </div>

                    <div className="text-xs text-[#A8A6B3] flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3 h-3 text-[#D4AF37]" />
                        {artist.city}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{artist.age} yrs</span>
                      <span aria-hidden="true">·</span>
                      <span>{artist.gender}</span>
                      <span aria-hidden="true">·</span>
                      <span>{artist.dialogueType}</span>
                    </div>

                    <div className="text-xs text-[#F7F3E8] truncate">
                      {artist.categories.join(' · ')}
                    </div>

                    {tags.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-0.5">
                        {tags.slice(0, 4).map((tg) => (
                          <span
                            key={tg}
                            className="px-2 py-0.5 text-[10px] font-semibold border border-[#D4AF37]/40 bg-[#D4AF37]/10 text-[#F3E5AB]"
                          >
                            {tg}
                          </span>
                        ))}
                      </div>
                    )}

                    {photoSamples.length > 0 && (
                      <div className="grid grid-cols-3 gap-2 pt-1">
                        {photoSamples.map((sample) => (
                          <div
                            key={sample.id}
                            className="aspect-square bg-[#070709] border border-[#D4AF37]/20 overflow-hidden"
                          >
                            <img
                              src={sample.imageUrl}
                              alt={sample.title}
                              className="w-full h-full object-cover"
                            />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Card Footer */}
                <div className="px-5 py-3.5 border-t border-[#D4AF37]/20 bg-[#070709]/70 flex items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-3 font-mono tabular-nums text-[#A8A6B3]">
                    <span className="inline-flex items-center gap-1 text-[#F3E5AB]">
                      <Star className="w-3.5 h-3.5 fill-[#D4AF37] text-[#D4AF37]" />
                      {artist.rating > 0 ? artist.rating.toFixed(1) : 'New'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{worksCount} Works</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedArtist(artist)}
                    className="min-h-[36px] bkta-gold-gradient text-[#070709] font-bold px-3.5 py-1.5 text-xs hover:brightness-110 cursor-pointer whitespace-nowrap"
                  >
                    View Portfolio
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Full Portfolio Lightbox Modal */}
      {selectedArtist && (
        <div
          className="fixed inset-0 z-50 bg-[#070709]/92 flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="directory-portfolio-title"
        >
          <div className="max-w-4xl w-full max-h-[94vh] overflow-y-auto bg-[#0b0b10] border border-[#D4AF37] p-5 sm:p-7 space-y-6 relative">
            <button
              type="button"
              onClick={() => setSelectedArtist(null)}
              aria-label="Close artist portfolio"
              className="absolute right-3 top-3 min-h-[42px] min-w-[42px] inline-flex items-center justify-center border border-[#D4AF37]/25 text-[#A8A6B3] hover:text-[#F7F3E8] hover:border-[#D4AF37] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            {/* Profile Summary Split */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start pr-8">
              <div className="md:col-span-4 aspect-[4/5] bg-[#070709] border border-[#D4AF37] overflow-hidden flex items-center justify-center">
                {selectedArtist.coverPhotoUrl ? (
                  <img
                    src={selectedArtist.coverPhotoUrl}
                    alt={selectedArtist.fullName}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span className="font-display text-5xl font-bold text-[#F3E5AB]">
                    {getInitials(selectedArtist.fullName)}
                  </span>
                )}
              </div>

              <div className="md:col-span-8 space-y-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-[#D4AF37]">
                    <span className="inline-flex items-center gap-1 text-emerald-400 font-semibold">
                      <ShieldCheck className="w-4 h-4" /> Verified BKTA Talent
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{selectedArtist.artistCode}</span>
                    <span aria-hidden="true">·</span>
                    <span>{selectedArtist.growthTier}</span>
                  </div>
                  <h3
                    id="directory-portfolio-title"
                    className="font-display text-3xl sm:text-4xl font-bold text-[#F7F3E8] mt-1"
                  >
                    {selectedArtist.fullName}
                  </h3>
                  <p className="text-sm text-[#F3E5AB] mt-0.5">{selectedArtist.headline}</p>
                </div>

                {(selectedArtist.performanceTags || []).length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {(selectedArtist.performanceTags || []).map((tag) => (
                      <span
                        key={tag}
                        className="px-2.5 py-1 text-[11px] font-semibold border border-[#D4AF37]/50 bg-[#D4AF37]/10 text-[#F3E5AB]"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-[#111116] border border-[#D4AF37]/25 p-3.5 text-xs">
                  <div>
                    <div className="text-[10px] uppercase text-[#A8A6B3]">Location</div>
                    <div className="font-semibold text-[#F7F3E8] mt-0.5">{selectedArtist.city}</div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase text-[#A8A6B3]">Profile</div>
                    <div className="font-semibold text-[#F7F3E8] mt-0.5">
                      {selectedArtist.age} yrs · {selectedArtist.gender}
                      {formatHeightDisplay(selectedArtist.heightFeet, selectedArtist.heightCm)
                        ? ` · ${formatHeightDisplay(selectedArtist.heightFeet, selectedArtist.heightCm)}`
                        : ''}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase text-[#A8A6B3]">Rating</div>
                    <div className="font-mono font-bold text-[#F3E5AB] tabular-nums mt-0.5 inline-flex items-center gap-1">
                      <Star className="w-3.5 h-3.5 fill-[#D4AF37] text-[#D4AF37]" />
                      {selectedArtist.rating > 0 ? `${selectedArtist.rating.toFixed(1)} / 5.0` : 'Verified'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase text-[#A8A6B3]">Availability</div>
                    <div
                      className={`font-semibold mt-0.5 ${
                        selectedArtist.available ? 'text-emerald-400' : 'text-[#F3E5AB]'
                      }`}
                    >
                      {selectedArtist.available ? 'Available Now' : 'Check Schedule'}
                    </div>
                  </div>
                </div>

                {selectedArtist.bio && (
                  <p className="text-sm text-[#A8A6B3] leading-relaxed">{selectedArtist.bio}</p>
                )}

                <div className="text-xs space-y-1.5 text-[#A8A6B3]">
                  <div>
                    <span className="text-[#D4AF37] font-semibold">Categories:</span>{' '}
                    <span className="text-[#F7F3E8]">{selectedArtist.categories.join(' · ')}</span>{' '}
                    ({selectedArtist.dialogueType})
                  </div>
                  {selectedArtist.skills.length > 0 && (
                    <div>
                      <span className="text-[#D4AF37] font-semibold">Skills:</span>{' '}
                      <span className="text-[#F7F3E8]">{selectedArtist.skills.join(' · ')}</span>
                    </div>
                  )}
                  {selectedArtist.languages.length > 0 && (
                    <div>
                      <span className="text-[#D4AF37] font-semibold">Languages:</span>{' '}
                      <span className="text-[#F7F3E8]">{selectedArtist.languages.join(' · ')}</span>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  {selectedArtist.showreelUrl && (
                    <a
                      href={selectedArtist.showreelUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="min-h-[40px] inline-flex items-center gap-1.5 border border-[#D4AF37] text-[#F3E5AB] px-4 py-2 text-xs font-semibold hover:bg-[#D4AF37]/10 whitespace-nowrap"
                    >
                      <Film className="w-3.5 h-3.5" /> Watch Showreel
                    </a>
                  )}
                  <a
                    href={`#verify/${encodeURIComponent(selectedArtist.artistCode)}`}
                    onClick={() => setSelectedArtist(null)}
                    className="min-h-[40px] inline-flex items-center gap-1.5 border border-[#D4AF37]/30 text-[#F7F3E8] px-4 py-2 text-xs font-semibold hover:border-[#D4AF37] whitespace-nowrap"
                  >
                    <UserCheck className="w-3.5 h-3.5 text-emerald-400" /> Verify Registry Record
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      const target = selectedArtist;
                      setSelectedArtist(null);
                      openHireRequestModal(target);
                    }}
                    className="min-h-[40px] inline-flex items-center gap-1.5 bkta-gold-gradient text-[#070709] font-bold px-4 py-2 text-xs hover:brightness-110 cursor-pointer whitespace-nowrap"
                  >
                    <Sparkles className="w-3.5 h-3.5" /> Hire / Request Talent (To Owner)
                  </button>
                </div>
              </div>
            </div>

            {/* Uploaded Portfolio Work Gallery */}
            <div className="border-t border-[#D4AF37]/20 pt-5 space-y-4">
              <h4 className="font-display text-2xl font-bold text-[#F7F3E8]">
                Portfolio &amp; Work Credits ({selectedArtist.items?.length || 0})
              </h4>
              {!selectedArtist.items || selectedArtist.items.length === 0 ? (
                <p className="text-xs text-[#A8A6B3]">
                  No individual project stills or clips attached yet. Full audition reel is
                  available via BKTA Casting Desk.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {selectedArtist.items.map((item) => (
                    <div
                      key={item.id}
                      className="bg-[#111116] border border-[#D4AF37]/25 overflow-hidden flex flex-col justify-between"
                    >
                      <div>
                        {item.imageUrl ? (
                          <button
                            type="button"
                            onClick={() => setLightboxItem(item)}
                            className="block w-full aspect-[16/10] bg-[#070709] overflow-hidden cursor-pointer group"
                          >
                            <img
                              src={item.imageUrl}
                              alt={item.title}
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                            />
                          </button>
                        ) : (
                          <div className="aspect-[16/10] bg-[#070709] flex flex-col items-center justify-center gap-1 text-[#D4AF37] text-xs">
                            <Film className="w-6 h-6" />
                            <span>{item.mediaType}</span>
                          </div>
                        )}
                        <div className="p-3.5 space-y-1 text-xs">
                          <div className="font-mono text-[11px] text-[#D4AF37]">
                            {item.mediaType} · {item.year}
                          </div>
                          <div className="font-semibold text-[#F7F3E8] text-sm">{item.title}</div>
                          {(item.role || item.production) && (
                            <div className="text-[#A8A6B3]">
                              {[item.role, item.production].filter(Boolean).join(' · ')}
                            </div>
                          )}
                          {item.caption && (
                            <p className="text-[11px] text-[#A8A6B3] leading-relaxed pt-1">
                              {item.caption}
                            </p>
                          )}
                        </div>
                      </div>
                      {item.videoUrl && (
                        <div className="px-3.5 py-2 border-t border-[#D4AF37]/20">
                          <a
                            href={item.videoUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="text-xs font-semibold text-[#F3E5AB] hover:underline inline-flex items-center gap-1"
                          >
                            <ExternalLink className="w-3.5 h-3.5" /> Open Video Clip
                          </a>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Enlarged Still Lightbox */}
      {lightboxItem?.imageUrl && (
        <div
          className="fixed inset-0 z-[60] bg-black/92 flex items-center justify-center p-4"
          onClick={() => setLightboxItem(null)}
        >
          <div
            className="max-w-3xl w-full bg-[#0b0b10] border border-[#D4AF37] p-4 space-y-3 relative"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setLightboxItem(null)}
              aria-label="Close enlarged photo"
              className="absolute right-3 top-3 min-h-[38px] min-w-[38px] inline-flex items-center justify-center bg-[#070709] border border-[#D4AF37]/30 text-[#F7F3E8] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
            <img
              src={lightboxItem.imageUrl}
              alt={lightboxItem.title}
              className="w-full max-h-[70vh] object-contain bg-[#070709]"
            />
            <div className="text-xs space-y-0.5">
              <div className="font-semibold text-[#F7F3E8] text-sm">{lightboxItem.title}</div>
              <div className="text-[#D4AF37] font-mono">
                {lightboxItem.mediaType} · {lightboxItem.year}
                {lightboxItem.production ? ` · ${lightboxItem.production}` : ''}
              </div>
              {lightboxItem.caption && <p className="text-[#A8A6B3]">{lightboxItem.caption}</p>}
            </div>
          </div>
        </div>
      )}

      {/* Request Talent Modal (Dispatches Strictly to Agency Owner Bushra Khan) */}
      {requestTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Request Talent via Agency Owner"
          className="fixed inset-0 z-[60] bg-[#070709]/88 backdrop-blur-md flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleSubmitHireRequest}
            className="max-w-lg w-full bkta-glass border-2 border-[#D4AF37] p-6 space-y-4 relative"
          >
            <button
              type="button"
              onClick={() => setRequestTarget(null)}
              aria-label="Close request modal"
              className="absolute right-3 top-3 min-h-[38px] min-w-[38px] inline-flex items-center justify-center text-[#A8A6B3] hover:text-[#F7F3E8] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div>
              <div className="text-[11px] font-mono uppercase tracking-[0.2em] text-[#D4AF37] mb-1">
                Direct Owner Line-Up Dispatch
              </div>
              <h3 className="font-display text-2xl font-bold text-[#F3E5AB]">
                Request {requestTarget.fullName}
              </h3>
              <p className="text-xs text-[#A8A6B3] mt-1">
                Code: <span className="font-mono text-[#D4AF37]">{requestTarget.artistCode}</span> ·{' '}
                {requestTarget.city} · This request goes directly to Agency Owner Bushra Khan to
                coordinate &amp; line up the artist.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="block text-[#A8A6B3] sm:col-span-2">
                Project / Campaign Title *
                <input
                  required
                  value={reqProjectTitle}
                  onChange={(e) => setReqProjectTitle(e.target.value)}
                  maxLength={160}
                  placeholder="e.g. ARY Ramzan Drama Episode 12"
                  className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-[#F7F3E8]"
                />
              </label>
              <label className="block text-[#A8A6B3]">
                Shoot Dates
                <input
                  value={reqShootDates}
                  onChange={(e) => setReqShootDates(e.target.value)}
                  maxLength={80}
                  placeholder="e.g. Jan 22–24, 2027"
                  className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-[#F7F3E8]"
                />
              </label>
              <label className="block text-[#A8A6B3]">
                Shoot City *
                <select
                  value={reqCity}
                  onChange={(e) => setReqCity(e.target.value)}
                  className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-[#F7F3E8]"
                >
                  {PAKISTAN_CITIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-[#A8A6B3] sm:col-span-2">
                Offered Per-Day Artist / Shoot Budget (PKR)
                <input
                  type="number"
                  min={0}
                  value={reqBudgetPkr}
                  onChange={(e) => setReqBudgetPkr(Number(e.target.value))}
                  className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 font-mono text-[#F3E5AB]"
                />
              </label>
              <label className="block text-[#A8A6B3] sm:col-span-2">
                Role &amp; Call-Time Details *
                <textarea
                  required
                  rows={3}
                  maxLength={1000}
                  value={reqRoleNotes}
                  onChange={(e) => setReqRoleNotes(e.target.value)}
                  placeholder="Describe character, wardrobe, dialogue expectations and reporting time..."
                  className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-[#F7F3E8]"
                />
              </label>
            </div>

            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setRequestTarget(null)}
                className="min-h-[42px] px-4 py-2 text-xs border border-[#D4AF37]/30 text-[#A8A6B3] hover:text-[#F7F3E8] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={reqBusy}
                className="min-h-[42px] inline-flex items-center gap-2 bkta-gold-gradient text-[#070709] font-bold px-5 py-2 text-xs cursor-pointer hover:brightness-110 disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                {reqBusy ? 'Sending to Owner...' : 'Send Request to Agency Owner'}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
