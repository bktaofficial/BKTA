import { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  where,
} from 'firebase/firestore';
import {
  Award,
  CheckCircle2,
  ExternalLink,
  MapPin,
  Phone,
  Search,
  ShieldCheck,
  Star,
  UserCheck,
  X,
} from 'lucide-react';
import { db } from '../../firebase';
import {
  VALIDATION_PATTERNS,
  type ArtistPIIRecord,
  type ArtistProfile,
  type PublicVerificationRecord,
} from '../../types/bkta';
import type { ResolvedSessionContext } from '../../utils/portalSession';

interface QuickSearchCandidate {
  id: string;
  uid: string;
  artistCode: string;
  fullName: string;
  city: string;
  categories: string[];
  photoUrl?: string;
  verificationStatus: string;
  experienceTier: string;
  growthTier: string;
  rating: number;
  shootsCompleted: number;
  dialogueType?: string;
  available?: boolean;
  registrationFeeStatus?: string;
  cnic?: string;
  maskedCnic?: string;
  mobile1?: string;
  fatherOrHusbandName?: string;
  source: 'roster' | 'public_verification' | 'self';
}

interface HeaderArtistQuickSearchProps {
  session: ResolvedSessionContext | null;
  onNavigate: (hash: string) => void;
  onOpenInStaffPortal: (artistId: string) => void;
}

function normalizeDigits(val: string): string {
  return val.replace(/\D/g, '');
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'BK';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function HeaderArtistQuickSearch({
  session,
  onNavigate,
  onOpenInStaffPortal,
}: HeaderArtistQuickSearchProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [searchText, setSearchText] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [mobileBarOpen, setMobileBarOpen] = useState(false);
  const [loading, setLoading] = useState(false);

  const [rosterCache, setRosterCache] = useState<ArtistProfile[]>([]);
  const [publicCache, setPublicCache] = useState<PublicVerificationRecord[]>([]);
  const [piiCache, setPiiCache] = useState<Record<string, ArtistPIIRecord>>({});
  const [rosterLoaded, setRosterLoaded] = useState(false);
  const [publicLoaded, setPublicLoaded] = useState(false);
  const [piiBatchLoaded, setPiiBatchLoaded] = useState(false);

  const [selectedCandidate, setSelectedCandidate] = useState<QuickSearchCandidate | null>(null);

  const staffRoleName = session?.staffRole?.active ? session.staffRole.role : null;
  const isStaffOrProduction = Boolean(
    session && (session.isAdmin || Boolean(staffRoleName))
  );
  const isAgencyStaffMember = Boolean(
    session && (session.isAdmin || (staffRoleName && staffRoleName !== 'production_house'))
  );
  const canReadPii = Boolean(
    session &&
      (session.isAdmin ||
        (staffRoleName &&
          ['agency_manager', 'registration_officer', 'casting_manager', 'receptionist'].includes(
            staffRoleName
          )))
  );

  // Reset caches if authenticated user changes
  const sessionUid = session?.user.uid || '';
  useEffect(() => {
    setRosterCache([]);
    setPublicCache([]);
    setPiiCache({});
    setRosterLoaded(false);
    setPublicLoaded(false);
    setPiiBatchLoaded(false);
  }, [sessionUid, isStaffOrProduction, canReadPii]);

  // Close dropdown on outside click
  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  // Lazily fetch roster or public verifications when user focuses or types
  useEffect(() => {
    const trimmed = searchText.trim();
    if (!dropdownOpen && !mobileBarOpen && !trimmed) return;

    let active = true;
    async function ensureSearchIndex() {
      if (isStaffOrProduction && !rosterLoaded) {
        setLoading(true);
        try {
          const snap = await getDocs(query(collection(db, 'artists'), limit(200)));
          if (!active) return;
          setRosterCache(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as ArtistProfile) }))
          );
          setRosterLoaded(true);
        } catch {
          // Ignore transient permission/offline state
        } finally {
          if (active) setLoading(false);
        }
        return;
      }

      if (!isStaffOrProduction && !publicLoaded) {
        setLoading(true);
        try {
          const snap = await getDocs(
            query(
              collection(db, 'public_verifications'),
              where('verificationStatus', '==', 'verified'),
              limit(120)
            )
          );
          if (!active) return;
          setPublicCache(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as PublicVerificationRecord) }))
          );
          setPublicLoaded(true);
        } catch {
          // Ignore offline error
        } finally {
          if (active) setLoading(false);
        }
      }

      // If regular signed-in artist, load their own PII once so they can search own CNIC too
      if (!canReadPii && session?.artistProfile && !piiCache[session.user.uid]) {
        try {
          const ownPiiSnap = await getDoc(
            doc(db, 'artists', session.user.uid, 'private', 'pii')
          );
          if (active && ownPiiSnap.exists()) {
            const piiData = ownPiiSnap.data() as ArtistPIIRecord;
            setPiiCache((prev) => ({ ...prev, [session.user.uid]: piiData }));
          }
        } catch {
          // Ignore
        }
      }
    }

    void ensureSearchIndex();
    return () => {
      active = false;
    };
  }, [
    dropdownOpen,
    mobileBarOpen,
    searchText,
    isStaffOrProduction,
    rosterLoaded,
    publicLoaded,
    canReadPii,
    session,
    piiCache,
  ]);

  // Lazily fetch exact BKTA code if user entered a valid code not yet in cache
  useEffect(() => {
    const cleanCode = searchText.trim().toUpperCase();
    if (!VALIDATION_PATTERNS.artistCode.test(cleanCode)) return;
    const alreadyInPublic = publicCache.some((p) => p.artistCode === cleanCode);
    const alreadyInRoster = rosterCache.some((a) => a.artistCode === cleanCode);
    if (alreadyInPublic || alreadyInRoster) return;

    let active = true;
    getDoc(doc(db, 'public_verifications', cleanCode))
      .then((snap) => {
        if (!active || !snap.exists()) return;
        const rec = { id: snap.id, ...(snap.data() as PublicVerificationRecord) };
        setPublicCache((prev) =>
          prev.some((p) => p.artistCode === rec.artistCode) ? prev : [rec, ...prev]
        );
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [searchText, publicCache, rosterCache]);

  // Lazily fetch PII docs for CNIC matching ONLY when PII-authorized staff enters 3+ digits
  const queryDigits = normalizeDigits(searchText);
  useEffect(() => {
    if (!canReadPii || !rosterLoaded || piiBatchLoaded) return;
    if (queryDigits.length < 3 || rosterCache.length === 0) return;

    let active = true;
    async function loadPiiIndexForCnicSearch() {
      setLoading(true);
      try {
        const targets = rosterCache.filter((a) => a.id && !piiCache[a.id]).slice(0, 120);
        const batchResults = await Promise.all(
          targets.map(async (a) => {
            if (!a.id) return null;
            try {
              const snap = await getDoc(doc(db, 'artists', a.id, 'private', 'pii'));
              if (!snap.exists()) return null;
              return [a.id, snap.data() as ArtistPIIRecord] as const;
            } catch {
              return null;
            }
          })
        );
        if (!active) return;
        const nextMap: Record<string, ArtistPIIRecord> = {};
        batchResults.forEach((entry) => {
          if (entry) nextMap[entry[0]] = entry[1];
        });
        if (Object.keys(nextMap).length > 0) {
          setPiiCache((prev) => ({ ...prev, ...nextMap }));
        }
        setPiiBatchLoaded(true);
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadPiiIndexForCnicSearch();
    return () => {
      active = false;
    };
  }, [canReadPii, rosterLoaded, piiBatchLoaded, queryDigits.length, rosterCache, piiCache]);

  const candidates: QuickSearchCandidate[] = useMemo(() => {
    const map = new Map<string, QuickSearchCandidate>();

    rosterCache.forEach((a) => {
      const id = a.id || a.uid;
      const pii = piiCache[id];
      map.set(a.artistCode, {
        id,
        uid: a.uid,
        artistCode: a.artistCode,
        fullName: a.fullName,
        city: a.city,
        categories: a.categories || [],
        photoUrl: a.photoUrl,
        verificationStatus: a.verificationStatus,
        experienceTier: a.experienceTier,
        growthTier: a.growthTier,
        rating: a.rating || 0,
        shootsCompleted: a.shootsCompleted || 0,
        dialogueType: a.dialogueType,
        available: a.available,
        registrationFeeStatus: a.registrationFeeStatus,
        cnic: pii?.cnic,
        maskedCnic: pii?.maskedCnic,
        mobile1: pii?.mobile1,
        fatherOrHusbandName: pii?.fatherOrHusbandName,
        source: 'roster',
      });
    });

    if (session?.artistProfile) {
      const a = session.artistProfile;
      const id = a.id || a.uid;
      const pii = piiCache[id];
      if (!map.has(a.artistCode)) {
        map.set(a.artistCode, {
          id,
          uid: a.uid,
          artistCode: a.artistCode,
          fullName: a.fullName,
          city: a.city,
          categories: a.categories || [],
          photoUrl: a.photoUrl,
          verificationStatus: a.verificationStatus,
          experienceTier: a.experienceTier,
          growthTier: a.growthTier,
          rating: a.rating || 0,
          shootsCompleted: a.shootsCompleted || 0,
          dialogueType: a.dialogueType,
          available: a.available,
          registrationFeeStatus: a.registrationFeeStatus,
          cnic: pii?.cnic,
          maskedCnic: pii?.maskedCnic,
          mobile1: pii?.mobile1,
          fatherOrHusbandName: pii?.fatherOrHusbandName,
          source: 'self',
        });
      }
    }

    publicCache.forEach((p) => {
      if (map.has(p.artistCode)) return;
      map.set(p.artistCode, {
        id: p.artistId || p.artistCode,
        uid: p.uid,
        artistCode: p.artistCode,
        fullName: p.fullName,
        city: p.city || 'Karachi',
        categories: p.categories || [],
        photoUrl: p.photoUrl,
        verificationStatus: p.verificationStatus,
        experienceTier: p.experienceTier,
        growthTier: p.growthTier,
        rating: p.rating || 0,
        shootsCompleted: p.shootsCompleted || 0,
        source: 'public_verification',
      });
    });

    return Array.from(map.values());
  }, [rosterCache, publicCache, piiCache, session]);

  const matches = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return [];
    const digitsQ = normalizeDigits(q);

    return candidates
      .filter((c) => {
        if (c.fullName.toLowerCase().includes(q)) return true;
        if (c.artistCode.toLowerCase().includes(q)) return true;
        if (c.city.toLowerCase().includes(q)) return true;
        if (digitsQ.length >= 4) {
          const codeDigits = normalizeDigits(c.artistCode);
          if (codeDigits.includes(digitsQ)) return true;
          if (c.cnic && normalizeDigits(c.cnic).includes(digitsQ)) return true;
          if (c.maskedCnic && normalizeDigits(c.maskedCnic).includes(digitsQ)) return true;
        }
        return false;
      })
      .slice(0, 8);
  }, [candidates, searchText]);

  const looksLikeCnicQuery = queryDigits.length >= 5 && !searchText.toUpperCase().includes('BKTA');

  async function handleSelectCandidate(candidate: QuickSearchCandidate) {
    setDropdownOpen(false);
    setMobileBarOpen(false);
    // Load single PII record on demand if authorized staff and not yet cached
    if ((canReadPii || candidate.uid === session?.user.uid) && !piiCache[candidate.id]) {
      try {
        const snap = await getDoc(doc(db, 'artists', candidate.id, 'private', 'pii'));
        if (snap.exists()) {
          const pii = snap.data() as ArtistPIIRecord;
          setPiiCache((prev) => ({ ...prev, [candidate.id]: pii }));
          setSelectedCandidate({
            ...candidate,
            cnic: pii.cnic,
            maskedCnic: pii.maskedCnic,
            mobile1: pii.mobile1,
            fatherOrHusbandName: pii.fatherOrHusbandName,
          });
          return;
        }
      } catch {
        // Fallback to non-PII modal
      }
    }
    setSelectedCandidate(candidate);
  }

  function renderDropdownBody() {
    if (!searchText.trim()) {
      return (
        <div className="px-3.5 py-3 text-[11px] text-[#A8A6B3]">
          Search artists by <span className="text-[#F3E5AB]">Name</span>,{' '}
          <span className="font-mono text-[#F3E5AB]">BKTA-2026-XXXXX</span>, or{' '}
          <span className="font-mono text-[#F3E5AB]">CNIC</span>.
        </div>
      );
    }
    if (loading && matches.length === 0) {
      return <div className="px-3.5 py-3 text-xs text-[#A8A6B3]">Searching BKTA directory...</div>;
    }
    if (matches.length === 0) {
      return (
        <div className="px-3.5 py-3 text-xs text-[#A8A6B3] space-y-1">
          <div>No matching artist found for &ldquo;{searchText.trim()}&rdquo;.</div>
          {looksLikeCnicQuery && !canReadPii && (
            <div className="text-[11px] text-[#F3E5AB]">
              CNIC lookup is restricted to authorized Admin &amp; Registration staff. Try searching
              by Name or BKTA Code.
            </div>
          )}
        </div>
      );
    }

    return (
      <div className="divide-y divide-[#D4AF37]/15 max-h-80 overflow-y-auto">
        {matches.map((item) => (
          <button
            key={item.artistCode}
            type="button"
            onClick={() => void handleSelectCandidate(item)}
            className="w-full text-left px-3.5 py-2.5 hover:bg-[#D4AF37]/12 transition-colors flex items-center gap-3 cursor-pointer"
          >
            {item.photoUrl ? (
              <img
                src={item.photoUrl}
                alt={item.fullName}
                className="w-9 h-9 rounded object-cover border border-[#D4AF37]/40 shrink-0"
              />
            ) : (
              <div className="w-9 h-9 rounded bg-[#1a1a22] border border-[#D4AF37]/35 flex items-center justify-center text-[11px] font-bold text-[#F3E5AB] shrink-0">
                {getInitials(item.fullName)}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#F7F3E8] truncate">
                  {item.fullName}
                </span>
                <span
                  className={`text-[10px] font-mono shrink-0 ${
                    item.verificationStatus === 'verified' ? 'text-emerald-400' : 'text-[#F3E5AB]'
                  }`}
                >
                  {item.verificationStatus === 'verified' ? 'VERIFIED' : 'PENDING'}
                </span>
              </div>
              <div className="text-[11px] text-[#A8A6B3] flex flex-wrap items-center gap-x-2 gap-y-0.5 truncate">
                <span className="font-mono text-[#D4AF37]">{item.artistCode}</span>
                <span>·</span>
                <span>{item.city}</span>
                {item.cnic && (
                  <>
                    <span>·</span>
                    <span className="font-mono text-[#F7F3E8]/80">{item.cnic}</span>
                  </>
                )}
              </div>
            </div>
          </button>
        ))}
      </div>
    );
  }

  return (
    <div ref={containerRef} className="relative flex items-center">
      {/* Desktop Header Search Input */}
      <div className="hidden md:flex items-center relative">
        <Search className="w-3.5 h-3.5 text-[#D4AF37] absolute left-2.5 pointer-events-none" />
        <input
          type="search"
          value={searchText}
          onFocus={() => setDropdownOpen(true)}
          onChange={(e) => {
            setSearchText(e.target.value);
            setDropdownOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setDropdownOpen(false);
            } else if (e.key === 'Enter' && matches.length > 0) {
              e.preventDefault();
              void handleSelectCandidate(matches[0]);
            }
          }}
          aria-label="Quick search artist profiles by code, CNIC, or name"
          placeholder="Search Code, CNIC or Name..."
          className="w-44 lg:w-52 xl:w-60 bg-[#070709]/90 border border-[#D4AF37]/30 focus:border-[#D4AF37] pl-8 pr-7 py-1.5 min-h-[36px] text-xs text-[#F7F3E8] placeholder:text-[#A8A6B3]/75 outline-none transition-colors"
        />
        {searchText && (
          <button
            type="button"
            onClick={() => setSearchText('')}
            aria-label="Clear quick search"
            className="absolute right-2 text-[#A8A6B3] hover:text-[#F7F3E8] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}

        {dropdownOpen && (
          <div className="absolute left-0 right-0 top-[calc(100%+6px)] min-w-[310px] bg-[#0B0B0F] border border-[#D4AF37]/50 shadow-[0_20px_50px_rgba(0,0,0,0.92)] z-50">
            {renderDropdownBody()}
          </div>
        )}
      </div>

      {/* Mobile Search Toggle Button */}
      <button
        type="button"
        onClick={() => {
          setMobileBarOpen((prev) => !prev);
          setDropdownOpen(true);
        }}
        aria-label="Search artist profiles"
        aria-expanded={mobileBarOpen}
        className="md:hidden border border-[#D4AF37]/30 bg-[#111116]/80 min-h-[38px] min-w-[38px] inline-flex items-center justify-center text-[#F3E5AB] hover:border-[#D4AF37] cursor-pointer"
      >
        {mobileBarOpen ? <X className="w-4 h-4" /> : <Search className="w-4 h-4" />}
      </button>

      {/* Mobile Slide-Down Search Panel */}
      {mobileBarOpen && (
        <div className="md:hidden fixed left-0 right-0 top-14 z-40 bg-[#0B0B0F]/98 backdrop-blur-xl border-b border-[#D4AF37]/35 px-4 py-3 shadow-2xl">
          <div className="relative flex items-center">
            <Search className="w-4 h-4 text-[#D4AF37] absolute left-3 pointer-events-none" />
            <input
              type="search"
              autoFocus
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && matches.length > 0) {
                  e.preventDefault();
                  void handleSelectCandidate(matches[0]);
                }
              }}
              aria-label="Quick search artist profiles by code, CNIC, or name"
              placeholder="Search Artist Code, CNIC or Name..."
              className="w-full bg-[#070709] border border-[#D4AF37]/40 focus:border-[#D4AF37] pl-9 pr-9 py-2.5 text-sm text-[#F7F3E8] outline-none"
            />
            {searchText && (
              <button
                type="button"
                onClick={() => setSearchText('')}
                aria-label="Clear search"
                className="absolute right-3 text-[#A8A6B3] hover:text-[#F7F3E8]"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          <div className="mt-2 bg-[#070709] border border-[#D4AF37]/25">
            {renderDropdownBody()}
          </div>
        </div>
      )}

      {/* Artist Quick-View Profile Modal */}
      {selectedCandidate && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Artist Profile: ${selectedCandidate.fullName}`}
          className="fixed inset-0 z-50 bg-[#070709]/85 backdrop-blur-md flex items-center justify-center p-4"
        >
          <div className="max-w-lg w-full bkta-glass border-2 border-[#D4AF37] p-6 space-y-5 relative shadow-[0_24px_80px_rgba(0,0,0,0.92)]">
            <button
              type="button"
              onClick={() => setSelectedCandidate(null)}
              aria-label="Close artist profile modal"
              className="absolute right-3.5 top-3.5 text-[#A8A6B3] hover:text-[#F7F3E8] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-start gap-4">
              {selectedCandidate.photoUrl ? (
                <img
                  src={selectedCandidate.photoUrl}
                  alt={selectedCandidate.fullName}
                  className="w-20 h-20 rounded object-cover border border-[#D4AF37]/50 shrink-0"
                />
              ) : (
                <div className="w-20 h-20 rounded bg-[#1a1a22] border border-[#D4AF37]/40 flex items-center justify-center text-xl font-bold text-[#F3E5AB] shrink-0">
                  {getInitials(selectedCandidate.fullName)}
                </div>
              )}
              <div className="min-w-0 pr-6">
                <div className="font-mono text-xs text-[#D4AF37]">
                  {selectedCandidate.artistCode}
                </div>
                <h3 className="font-display text-2xl font-bold text-[#F7F3E8] truncate">
                  {selectedCandidate.fullName}
                </h3>
                <div className="text-xs text-[#A8A6B3] flex flex-wrap items-center gap-x-2 gap-y-1 mt-1">
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-[#D4AF37]" /> {selectedCandidate.city}
                  </span>
                  <span>·</span>
                  <span>
                    {selectedCandidate.experienceTier} · {selectedCandidate.growthTier}
                  </span>
                </div>
                <div className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold">
                  {selectedCandidate.verificationStatus === 'verified' ? (
                    <span className="text-emerald-400 inline-flex items-center gap-1">
                      <ShieldCheck className="w-3.5 h-3.5" /> Verified BKTA Artist
                    </span>
                  ) : (
                    <span className="text-[#F3E5AB] inline-flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" />{' '}
                      {selectedCandidate.verificationStatus.replace(/_/g, ' ')}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 bg-[#070709] border border-[#D4AF37]/25 p-3.5 text-xs">
              <div>
                <div className="text-[11px] text-[#A8A6B3]">Category</div>
                <div className="text-[#F7F3E8] font-medium truncate">
                  {selectedCandidate.categories.join(', ') || 'Performer'}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[#A8A6B3]">Shoots Completed</div>
                <div className="font-mono text-[#F7F3E8] tabular-nums">
                  {selectedCandidate.shootsCompleted} Shoots
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[#A8A6B3]">Rating</div>
                <div className="font-mono text-[#F3E5AB] inline-flex items-center gap-1 tabular-nums">
                  <Star className="w-3.5 h-3.5 fill-[#D4AF37] text-[#D4AF37]" />
                  {selectedCandidate.rating > 0
                    ? `${selectedCandidate.rating.toFixed(1)} / 5.0`
                    : 'Active'}
                </div>
              </div>
              {selectedCandidate.dialogueType && (
                <div>
                  <div className="text-[11px] text-[#A8A6B3]">Dialogue</div>
                  <div className="text-[#F7F3E8]">{selectedCandidate.dialogueType}</div>
                </div>
              )}
              {selectedCandidate.registrationFeeStatus && (
                <div>
                  <div className="text-[11px] text-[#A8A6B3]">Fee Status</div>
                  <div className="text-[#F3E5AB] uppercase font-mono text-[11px]">
                    {selectedCandidate.registrationFeeStatus.replace(/_/g, ' ')}
                  </div>
                </div>
              )}
              {typeof selectedCandidate.available === 'boolean' && (
                <div>
                  <div className="text-[11px] text-[#A8A6B3]">Availability</div>
                  <div className={selectedCandidate.available ? 'text-emerald-400' : 'text-rose-300'}>
                    {selectedCandidate.available ? 'Available' : 'Busy'}
                  </div>
                </div>
              )}
            </div>

            {/* Authorized PII Block (only visible to PII-cleared staff or artist viewing own record) */}
            {(selectedCandidate.cnic || selectedCandidate.mobile1) && (
              <div className="bg-[#070709] border border-[#D4AF37]/30 p-3.5 text-xs space-y-1.5">
                <div className="text-[11px] uppercase tracking-wider text-[#D4AF37] font-semibold">
                  Authorized Identity Record
                </div>
                {selectedCandidate.fatherOrHusbandName && (
                  <div className="text-[#A8A6B3]">
                    Father / Husband:{' '}
                    <span className="text-[#F7F3E8]">{selectedCandidate.fatherOrHusbandName}</span>
                  </div>
                )}
                <div className="flex flex-wrap gap-x-5 gap-y-1 font-mono text-[#F7F3E8]">
                  {selectedCandidate.cnic && <span>CNIC: {selectedCandidate.cnic}</span>}
                  {selectedCandidate.mobile1 && (
                    <span className="inline-flex items-center gap-1">
                      <Phone className="w-3 h-3 text-[#D4AF37]" /> {selectedCandidate.mobile1}
                    </span>
                  )}
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-2.5 pt-1">
              {isAgencyStaffMember && (
                <button
                  type="button"
                  onClick={() => {
                    const targetId = selectedCandidate.id;
                    setSelectedCandidate(null);
                    onOpenInStaffPortal(targetId);
                  }}
                  className="flex-1 min-h-[42px] bkta-gold-gradient text-[#070709] font-bold px-4 py-2 text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer hover:brightness-110"
                >
                  <UserCheck className="w-4 h-4" />
                  Inspect in Staff Roster
                </button>
              )}
              {staffRoleName === 'production_house' && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCandidate(null);
                    onNavigate('#directory');
                  }}
                  className="flex-1 min-h-[42px] bkta-gold-gradient text-[#070709] font-bold px-4 py-2 text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer hover:brightness-110"
                >
                  <Award className="w-4 h-4" />
                  Open Casting Directory
                </button>
              )}
              {selectedCandidate.uid === session?.user.uid && !isAgencyStaffMember && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCandidate(null);
                    onNavigate('#portal/artist');
                  }}
                  className="flex-1 min-h-[42px] bkta-gold-gradient text-[#070709] font-bold px-4 py-2 text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer hover:brightness-110"
                >
                  <UserCheck className="w-4 h-4" />
                  Open My Artist Portal
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const code = selectedCandidate.artistCode;
                  setSelectedCandidate(null);
                  onNavigate(`#verify/${encodeURIComponent(code)}`);
                }}
                className="min-h-[42px] border border-[#D4AF37]/40 bg-[#111116] text-[#F3E5AB] font-semibold px-4 py-2 text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer hover:border-[#D4AF37]"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Verify Public QR
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
