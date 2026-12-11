import type {
  ArtistProfile,
  DialogueType,
  GenderType,
  ProjectAssignmentRecord,
} from '../types/bkta';

export interface CastingFilterCriteria {
  city: string;
  gender: GenderType | 'Any';
  ageMin: number;
  ageMax: number;
  category: string;
  dialogueType: DialogueType | 'Any';
  skills: string[];
  languages: string[];
  minRating: number;
  verifiedOnly: boolean;
  availableOnly: boolean;
  shootDate?: string;
  requiredCount: number;
  seniorRatioPct: number;
  allowBackfill: boolean;
}

export interface RatioCastingResult {
  eligibleTotal: number;
  eligibleSeniorCount: number;
  eligibleFreshCount: number;
  seniorTarget: number;
  freshTarget: number;
  selectedSenior: ArtistProfile[];
  selectedFresh: ArtistProfile[];
  selectedCast: ArtistProfile[];
  standbyPool: ArtistProfile[];
  shortfallSenior: number;
  shortfallFresh: number;
  excludedConflictsCount: number;
}

function matchesSearchToken(haystack: string[], needle: string): boolean {
  if (!needle) return true;
  const low = needle.toLowerCase();
  return haystack.some((item) => item.toLowerCase().includes(low));
}

export function computeAutoRatioCast(
  artists: ArtistProfile[],
  assignments: ProjectAssignmentRecord[],
  criteria: CastingFilterCriteria
): RatioCastingResult {
  const bookedOnDate = new Set<string>();
  if (criteria.shootDate) {
    for (const a of assignments) {
      if (a.shootDate === criteria.shootDate && a.offerStatus !== 'declined') {
        bookedOnDate.add(a.artistId);
      }
    }
  }

  let excludedConflictsCount = 0;
  const eligible = artists.filter((artist) => {
    if (criteria.verifiedOnly && artist.verificationStatus !== 'verified') return false;
    if (criteria.availableOnly && !artist.available) return false;
    if (artist.verificationStatus === 'rejected') return false;

    if (artist.id && bookedOnDate.has(artist.id)) {
      excludedConflictsCount += 1;
      return false;
    }

    if (
      criteria.city &&
      criteria.city !== 'All Cities' &&
      !artist.city.toLowerCase().includes(criteria.city.toLowerCase())
    ) {
      return false;
    }

    if (criteria.gender !== 'Any' && artist.gender !== criteria.gender) return false;
    if (artist.age < criteria.ageMin || artist.age > criteria.ageMax) return false;

    if (
      criteria.category &&
      criteria.category !== 'All Categories' &&
      !matchesSearchToken(artist.categories, criteria.category)
    ) {
      return false;
    }

    if (criteria.dialogueType !== 'Any') {
      if (artist.dialogueType !== 'Both' && artist.dialogueType !== criteria.dialogueType) {
        return false;
      }
    }

    if (criteria.minRating > 0 && artist.rating < criteria.minRating) return false;

    if (criteria.skills.length > 0) {
      const hasAllSkills = criteria.skills.every((reqSkill) =>
        matchesSearchToken(artist.skills, reqSkill)
      );
      if (!hasAllSkills) return false;
    }

    if (criteria.languages.length > 0) {
      const hasAnyLang = criteria.languages.some((reqLang) =>
        matchesSearchToken(artist.languages, reqLang)
      );
      if (!hasAnyLang) return false;
    }

    return true;
  });

  // Sort deterministically: verified first, higher rating first, then completed shoots
  const sorted = [...eligible].sort((a, b) => {
    if (a.verificationStatus === 'verified' && b.verificationStatus !== 'verified') return -1;
    if (b.verificationStatus === 'verified' && a.verificationStatus !== 'verified') return 1;
    if (b.rating !== a.rating) return b.rating - a.rating;
    return b.shootsCompleted - a.shootsCompleted;
  });

  const seniorPool = sorted.filter((a) => a.experienceTier === 'Senior');
  const freshPool = sorted.filter((a) => a.experienceTier === 'Fresh');

  const safeCount = Math.max(1, Math.round(criteria.requiredCount));
  const clampedSeniorPct = Math.min(100, Math.max(0, criteria.seniorRatioPct));
  const seniorTarget = Math.round((safeCount * clampedSeniorPct) / 100);
  const freshTarget = Math.max(0, safeCount - seniorTarget);

  const selectedSenior = seniorPool.slice(0, seniorTarget);
  const selectedFresh = freshPool.slice(0, freshTarget);

  const shortfallSenior = Math.max(0, seniorTarget - selectedSenior.length);
  const shortfallFresh = Math.max(0, freshTarget - selectedFresh.length);

  const selectedIds = new Set(
    [...selectedSenior, ...selectedFresh].map((a) => a.id || a.artistCode)
  );

  let extraBackfill: ArtistProfile[] = [];
  if (criteria.allowBackfill && selectedSenior.length + selectedFresh.length < safeCount) {
    const needed = safeCount - (selectedSenior.length + selectedFresh.length);
    extraBackfill = sorted
      .filter((a) => !selectedIds.has(a.id || a.artistCode))
      .slice(0, needed);
    for (const item of extraBackfill) {
      selectedIds.add(item.id || item.artistCode);
      if (item.experienceTier === 'Senior') selectedSenior.push(item);
      else selectedFresh.push(item);
    }
  }

  const selectedCast = [...selectedSenior, ...selectedFresh];
  const standbyPool = sorted
    .filter((a) => !selectedIds.has(a.id || a.artistCode))
    .slice(0, 20);

  return {
    eligibleTotal: sorted.length,
    eligibleSeniorCount: seniorPool.length,
    eligibleFreshCount: freshPool.length,
    seniorTarget,
    freshTarget,
    selectedSenior,
    selectedFresh,
    selectedCast,
    standbyPool,
    shortfallSenior,
    shortfallFresh,
    excludedConflictsCount,
  };
}

export function calculateProfileStrength(artist: ArtistProfile): number {
  let score = 20;
  if (artist.photoUrl && artist.photoUrl.length > 20) score += 20;
  if (artist.bio && artist.bio.trim().length > 20) score += 10;
  if (artist.skills.length >= 2) score += 10;
  if (artist.languages.length >= 2) score += 10;
  if (artist.heightCm && artist.weightKg) score += 10;
  if (artist.socialInstagram || artist.socialTiktok || artist.socialYoutube) score += 10;
  if (artist.verificationStatus === 'verified') score += 10;
  return Math.min(100, score);
}
