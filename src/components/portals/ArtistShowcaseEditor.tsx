import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { type User } from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  CheckCircle2,
  ExternalLink,
  Film,
  ImagePlus,
  Lock,
  Plus,
  Save,
  Sparkles,
  Tag,
  Trash2,
  Upload,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../firebase';
import {
  SHOWCASE_MEDIA_TYPES,
  safeTruncate,
  type ArtistProfile,
  type ArtistShowcaseRecord,
  type ShowcaseMediaType,
  type ShowcaseWorkItem,
} from '../../types/bkta';
import { compressImageFileToDataUrl } from '../../utils/imageCompress';

interface ArtistShowcaseEditorProps {
  user: User;
  artist: ArtistProfile;
  isVerified: boolean;
  profileComplete?: boolean;
}

function createWorkItemId(): string {
  return `work_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function sanitizeHttpUrl(raw: string): string {
  const clean = raw.trim();
  if (!clean) return '';
  if (/^https?:\/\//i.test(clean)) return clean.slice(0, 300);
  if (/^[a-z0-9.-]+\.[a-z]{2,}/i.test(clean)) return `https://${clean}`.slice(0, 300);
  return '';
}

export function ArtistShowcaseEditor({
  user,
  artist,
  isVerified,
  profileComplete = true,
}: ArtistShowcaseEditorProps) {
  const [loading, setLoading] = useState(true);
  const [existingDoc, setExistingDoc] = useState<ArtistShowcaseRecord | null>(null);

  const [headline, setHeadline] = useState('');
  const [bio, setBio] = useState('');
  const [showreelUrl, setShowreelUrl] = useState('');
  const [coverPhotoUrl, setCoverPhotoUrl] = useState('');
  const [published, setPublished] = useState(true);
  const [items, setItems] = useState<ShowcaseWorkItem[]>([]);

  // Draft state for adding a new portfolio item
  const [newTitle, setNewTitle] = useState('');
  const [newMediaType, setNewMediaType] = useState<ShowcaseMediaType>('Photo');
  const [newRole, setNewRole] = useState('');
  const [newProduction, setNewProduction] = useState('');
  const [newYear, setNewYear] = useState(String(new Date().getFullYear()));
  const [newVideoUrl, setNewVideoUrl] = useState('');
  const [newCaption, setNewCaption] = useState('');
  const [newImageUrl, setNewImageUrl] = useState('');

  const [busyCover, setBusyCover] = useState(false);
  const [busyItemImage, setBusyItemImage] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const assignedTags =
    artist.performanceTags && artist.performanceTags.length > 0
      ? artist.performanceTags
      : existingDoc?.performanceTags || [];

  useEffect(() => {
    let active = true;
    async function loadShowcase() {
      if (!isVerified) {
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const snap = await getDoc(doc(db, 'artist_showcases', user.uid));
        if (!active) return;
        if (snap.exists()) {
          const data = { id: snap.id, ...(snap.data() as ArtistShowcaseRecord) };
          setExistingDoc(data);
          setHeadline(data.headline || '');
          setBio(data.bio || '');
          setShowreelUrl(data.showreelUrl || '');
          setCoverPhotoUrl(data.coverPhotoUrl || artist.photoUrl || '');
          setPublished(data.published);
          setItems(Array.isArray(data.items) ? data.items : []);
        } else {
          setExistingDoc(null);
          const primaryCategory = artist.categories[0] || 'Screen Performer';
          setHeadline(`${primaryCategory} · ${artist.city}`);
          setBio(artist.bio || '');
          setShowreelUrl(artist.socialYoutube || '');
          setCoverPhotoUrl(artist.photoUrl || '');
          setPublished(true);
          setItems([]);
        }
      } catch {
        // Fallback to profile defaults if showcase doesn't exist yet
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadShowcase();
    return () => {
      active = false;
    };
  }, [
    user.uid,
    isVerified,
    artist.bio,
    artist.categories,
    artist.city,
    artist.photoUrl,
    artist.socialYoutube,
  ]);

  if (!isVerified || !profileComplete) {
    return (
      <section className="no-print bkta-glass border border-[#D4AF37]/25 p-6 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-xs uppercase tracking-[0.2em] text-[#D4AF37] font-semibold">
              Producers&apos; Casting Directory
            </p>
            <h3 className="font-display text-2xl font-bold text-[#F7F3E8]">
              Artist Showcase Portfolio
            </h3>
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F3E5AB]">
            <Lock className="w-4 h-4" />
            {!profileComplete
              ? 'Complete Your Profile First to Unlock'
              : 'Unlocks After Office Verification'}
          </span>
        </div>
        <p className="text-xs text-[#A8A6B3] max-w-2xl leading-relaxed">
          {!profileComplete
            ? 'Please complete your mandatory Artist Profile fields above (headshot, date of birth, measurements, residential address and artistic bio) first. Once complete and verified by BKTA Karachi Office, your Artist Showcase unlocks automatically.'
            : "Once BKTA verifies your registration and office audition, your Artist Showcase studio unlocks here—allowing you to upload portfolio stills, drama/TVC credits and showreel links directly into the Producers' Casting Directory."}
        </p>
      </section>
    );
  }

  async function handleCoverUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setBusyCover(true);
    try {
      const compressed = await compressImageFileToDataUrl(file, 105_000, 640);
      setCoverPhotoUrl(compressed);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to process cover photo.');
    } finally {
      setBusyCover(false);
      e.target.value = '';
    }
  }

  async function handleNewItemImageUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setBusyItemImage(true);
    try {
      const compressed = await compressImageFileToDataUrl(file, 85_000, 560);
      setNewImageUrl(compressed);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to process work sample image.');
    } finally {
      setBusyItemImage(false);
      e.target.value = '';
    }
  }

  function handleAddWorkItem() {
    setErrorMsg(null);
    setStatusMsg(null);
    if (items.length >= 6) {
      setErrorMsg('Maximum 6 showcase portfolio items can be published at once.');
      return;
    }
    if (newTitle.trim().length < 2) {
      setErrorMsg('Enter a title for this portfolio work (minimum 2 characters).');
      return;
    }
    const cleanVideo = sanitizeHttpUrl(newVideoUrl);
    if (newVideoUrl.trim() && !cleanVideo) {
      setErrorMsg('Enter a valid https:// video link or leave the clip URL blank.');
      return;
    }
    if (!newImageUrl && !cleanVideo) {
      setErrorMsg('Upload a portfolio photo or attach a video reel/clip URL.');
      return;
    }

    const item: ShowcaseWorkItem = {
      id: createWorkItemId(),
      title: safeTruncate(newTitle, 120),
      mediaType: newMediaType,
      year: safeTruncate(newYear || String(new Date().getFullYear()), 16),
      ...(newRole.trim() ? { role: safeTruncate(newRole, 80) } : {}),
      ...(newProduction.trim() ? { production: safeTruncate(newProduction, 120) } : {}),
      ...(newImageUrl ? { imageUrl: newImageUrl.slice(0, 95_000) } : {}),
      ...(cleanVideo ? { videoUrl: cleanVideo } : {}),
      ...(newCaption.trim() ? { caption: safeTruncate(newCaption, 300) } : {}),
    };

    setItems((prev) => [...prev, item]);
    setNewTitle('');
    setNewRole('');
    setNewProduction('');
    setNewVideoUrl('');
    setNewCaption('');
    setNewImageUrl('');
    setStatusMsg('Work item added to draft — click "Save & Publish Showcase" to update directory.');
  }

  function handleRemoveItem(id: string) {
    setItems((prev) => prev.filter((item) => item.id !== id));
    setStatusMsg('Item removed from draft — click Save to apply changes.');
  }

  async function handleSaveShowcase(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);

    const cleanHeadline = safeTruncate(headline, 140);
    if (cleanHeadline.length < 3) {
      setErrorMsg('Please enter a short portfolio headline (at least 3 characters).');
      return;
    }

    const cleanShowreel = sanitizeHttpUrl(showreelUrl);
    if (showreelUrl.trim() && !cleanShowreel) {
      setErrorMsg('Showreel URL must be a valid https:// link.');
      return;
    }

    setSaving(true);
    try {
      const sanitizedItems = items.slice(0, 6).map((item) => ({
        id: item.id,
        title: safeTruncate(item.title, 120),
        mediaType: item.mediaType,
        year: safeTruncate(item.year || '2026', 16),
        ...(item.role ? { role: safeTruncate(item.role, 80) } : {}),
        ...(item.production ? { production: safeTruncate(item.production, 120) } : {}),
        ...(item.imageUrl ? { imageUrl: item.imageUrl.slice(0, 95_000) } : {}),
        ...(item.videoUrl ? { videoUrl: sanitizeHttpUrl(item.videoUrl) } : {}),
        ...(item.caption ? { caption: safeTruncate(item.caption, 300) } : {}),
      }));

      // Note: performanceTags are preserved from existingDoc on artist updates (Firestore rule locks performanceTags edits to agency staff)
      const basePayload = {
        fullName: safeTruncate(artist.fullName, 120),
        headline: cleanHeadline,
        bio: safeTruncate(bio, 1200),
        city: safeTruncate(artist.city, 80),
        age: Math.min(100, Math.max(1, Number(artist.age) || 20)),
        gender: artist.gender,
        ...(typeof artist.heightCm === 'number' && artist.heightCm >= 40 && artist.heightCm <= 250
          ? { heightCm: artist.heightCm }
          : {}),
        ...(artist.heightFeet ? { heightFeet: artist.heightFeet } : {}),
        dialogueType: artist.dialogueType,
        categories: artist.categories.slice(0, 10),
        skills: artist.skills.slice(0, 20),
        languages: artist.languages.slice(0, 15),
        available: artist.available,
        ...(coverPhotoUrl ? { coverPhotoUrl: coverPhotoUrl.slice(0, 120_000) } : {}),
        ...(cleanShowreel ? { showreelUrl: cleanShowreel } : {}),
        ...(artist.socialInstagram ? { socialInstagram: safeTruncate(artist.socialInstagram, 200) } : {}),
        ...(artist.socialYoutube ? { socialYoutube: safeTruncate(artist.socialYoutube, 200) } : {}),
        ...(artist.socialTiktok ? { socialTiktok: safeTruncate(artist.socialTiktok, 200) } : {}),
        items: sanitizedItems,
        published,
        updatedAt: serverTimestamp(),
      };

      const ref = doc(db, 'artist_showcases', user.uid);
      if (existingDoc) {
        await updateDoc(ref, basePayload);
      } else {
        await setDoc(ref, {
          uid: user.uid,
          artistId: user.uid,
          artistCode: artist.artistCode,
          growthTier: artist.growthTier,
          rating: artist.rating,
          shootsCompleted: artist.shootsCompleted,
          ...(assignedTags.length > 0 ? { performanceTags: assignedTags.slice(0, 20) } : {}),
          ...basePayload,
          createdAt: serverTimestamp(),
        });
      }

      setExistingDoc({
        id: user.uid,
        uid: user.uid,
        artistId: user.uid,
        artistCode: artist.artistCode,
        growthTier: artist.growthTier,
        rating: artist.rating,
        shootsCompleted: artist.shootsCompleted,
        performanceTags: assignedTags,
        ...basePayload,
      });
      setStatusMsg(
        published
          ? 'Artist Showcase saved and published live to the Producers’ Casting Directory.'
          : 'Artist Showcase saved as a private draft (hidden from Casting Directory).'
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `artist_showcases/${user.uid}`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="no-print bkta-glass border border-[#D4AF37]/25 border-t-2 border-t-[#D4AF37] p-5 sm:p-6 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#D4AF37]/20 pb-4">
        <div>
          <p className="text-xs uppercase tracking-[0.2em] text-[#D4AF37] font-semibold">
            Verified Portfolio Studio
          </p>
          <h3 className="font-display text-2xl sm:text-3xl font-bold text-[#F3E5AB]">
            Artist Showcase (Public Casting Portfolio)
          </h3>
          <p className="text-xs text-[#A8A6B3] mt-1">
            Curate your headshots, drama/TVC work samples and showreel for producers browsing the
            Casting Directory. Zero private CNIC or contact numbers are ever displayed.
          </p>
        </div>
        <a
          href="#directory"
          className="min-h-[40px] inline-flex items-center justify-center gap-1.5 border border-[#D4AF37] text-[#F3E5AB] px-4 py-2 text-xs font-semibold hover:bg-[#D4AF37]/10 shrink-0 whitespace-nowrap"
        >
          <ExternalLink className="w-3.5 h-3.5" /> Open Casting Directory
        </a>
      </div>

      {loading ? (
        <p className="text-xs text-[#A8A6B3]">Loading your Artist Showcase studio...</p>
      ) : (
        <form onSubmit={handleSaveShowcase} className="space-y-6">
          {errorMsg && (
            <div className="border border-[#E11D48]/60 bg-[#E11D48]/10 p-3 text-xs text-rose-200">
              {errorMsg}
            </div>
          )}
          {statusMsg && (
            <div className="border border-emerald-500/60 bg-emerald-950/40 p-3 text-xs text-emerald-200 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{statusMsg}</span>
            </div>
          )}

          {/* Top Profile & Visibility Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Cover Headshot Uploader */}
            <div className="lg:col-span-4 bg-[#070709] border border-[#D4AF37]/25 p-4 space-y-3">
              <div className="text-xs font-semibold text-[#F7F3E8]">
                Directory Cover Headshot
              </div>
              <div className="aspect-[4/5] max-h-64 w-full bg-[#111116] border border-[#D4AF37]/20 overflow-hidden flex items-center justify-center">
                {coverPhotoUrl ? (
                  <img
                    src={coverPhotoUrl}
                    alt={`${artist.fullName} showcase cover`}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span className="text-xs text-[#A8A6B3]">No Cover Photo</span>
                )}
              </div>
              <label className="w-full min-h-[40px] inline-flex items-center justify-center gap-2 border border-[#D4AF37] text-[#F3E5AB] px-3 py-2 text-xs font-semibold cursor-pointer hover:bg-[#D4AF37]/10">
                <Upload className="w-3.5 h-3.5" />
                {busyCover ? 'Optimizing Photo...' : 'Upload New Cover Photo'}
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleCoverUpload}
                  className="sr-only"
                />
              </label>
              <label className="flex items-center gap-2.5 pt-1 text-xs text-[#F7F3E8] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={published}
                  onChange={(e) => setPublished(e.target.checked)}
                  className="accent-[#D4AF37] w-4 h-4"
                />
                Publish live in Producers&apos; Casting Directory
              </label>
            </div>

            {/* Headline, Bio & Showreel */}
            <div className="lg:col-span-8 space-y-4">
              <label className="block text-xs text-[#A8A6B3]">
                Portfolio Headline *
                <input
                  required
                  value={headline}
                  onChange={(e) => setHeadline(e.target.value)}
                  maxLength={140}
                  placeholder="e.g. Drama & Commercial Character Actor · Fluent Urdu & Punjabi"
                  className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm text-[#F7F3E8]"
                />
              </label>
              <label className="block text-xs text-[#A8A6B3]">
                Public Artistic Bio &amp; Notable Experience
                <textarea
                  rows={4}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  maxLength={1200}
                  placeholder="Highlight your acting strengths, theatre/screen credits, accents and commercial readiness for directors..."
                  className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm text-[#F7F3E8]"
                />
              </label>
              <label className="block text-xs text-[#A8A6B3]">
                Primary Showreel URL (YouTube / Vimeo / Instagram)
                <input
                  value={showreelUrl}
                  onChange={(e) => setShowreelUrl(e.target.value)}
                  maxLength={300}
                  placeholder="https://youtube.com/watch?v=..."
                  className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm text-[#F7F3E8] font-mono"
                />
              </label>

              {assignedTags.length > 0 && (
                <div className="bg-[#070709] border border-[#D4AF37]/25 p-3 space-y-1.5">
                  <div className="text-[11px] font-semibold text-[#D4AF37] inline-flex items-center gap-1.5">
                    <Tag className="w-3.5 h-3.5" /> Agency-Assigned Casting Badges (Live in Directory)
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {assignedTags.map((tg) => (
                      <span
                        key={tg}
                        className="px-2.5 py-0.5 text-[11px] font-semibold border border-[#D4AF37]/40 bg-[#D4AF37]/10 text-[#F3E5AB]"
                      >
                        {tg}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="bg-[#070709] border border-[#D4AF37]/25 p-3 text-[11px] text-[#A8A6B3] flex flex-wrap gap-x-4 gap-y-1">
                <span>
                  Synced Registry Standing: <strong className="text-[#F7F3E8]">{artist.growthTier}</strong>
                </span>
                <span>·</span>
                <span>
                  Verified Shoots:{' '}
                  <strong className="text-[#F7F3E8] tabular-nums">{artist.shootsCompleted}</strong>
                </span>
              </div>
            </div>
          </div>

          {/* Add Portfolio Work Item Builder */}
          <div className="bg-[#070709] border border-[#D4AF37]/25 p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#F3E5AB]">
                <Sparkles className="w-4 h-4" />
                Add Portfolio Work ({items.length} / 6 Slots Used)
              </div>
              <span className="text-[11px] text-[#A8A6B3]">
                Photos are compressed automatically for instant producer loading.
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
              <label className="block text-[#A8A6B3]">
                Work Title *
                <input
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  maxLength={120}
                  placeholder="e.g. Ramzan TVC Lead / Drama Stills"
                  className="mt-1 w-full bg-[#111116] border border-[#D4AF37]/25 px-3 py-2 text-[#F7F3E8]"
                />
              </label>
              <label className="block text-[#A8A6B3]">
                Format / Category
                <select
                  value={newMediaType}
                  onChange={(e) => setNewMediaType(e.target.value as ShowcaseMediaType)}
                  className="mt-1 w-full bg-[#111116] border border-[#D4AF37]/25 px-3 py-2 text-[#F7F3E8]"
                >
                  {SHOWCASE_MEDIA_TYPES.map((mt) => (
                    <option key={mt} value={mt}>
                      {mt}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-[#A8A6B3]">
                Year *
                <input
                  value={newYear}
                  onChange={(e) => setNewYear(e.target.value)}
                  maxLength={16}
                  placeholder="2026"
                  className="mt-1 w-full bg-[#111116] border border-[#D4AF37]/25 px-3 py-2 text-[#F7F3E8] font-mono"
                />
              </label>
              <label className="block text-[#A8A6B3]">
                Role Played
                <input
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value)}
                  maxLength={80}
                  placeholder="e.g. Corporate Executive / Supporting Lead"
                  className="mt-1 w-full bg-[#111116] border border-[#D4AF37]/25 px-3 py-2 text-[#F7F3E8]"
                />
              </label>
              <label className="block text-[#A8A6B3]">
                Production House / Brand
                <input
                  value={newProduction}
                  onChange={(e) => setNewProduction(e.target.value)}
                  maxLength={120}
                  placeholder="e.g. Big Bang / Jazz / HUM TV"
                  className="mt-1 w-full bg-[#111116] border border-[#D4AF37]/25 px-3 py-2 text-[#F7F3E8]"
                />
              </label>
              <label className="block text-[#A8A6B3]">
                Video Clip URL
                <input
                  value={newVideoUrl}
                  onChange={(e) => setNewVideoUrl(e.target.value)}
                  maxLength={300}
                  placeholder="https://youtube.com/..."
                  className="mt-1 w-full bg-[#111116] border border-[#D4AF37]/25 px-3 py-2 text-[#F7F3E8] font-mono"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end">
              <div className="lg:col-span-7">
                <label className="block text-xs text-[#A8A6B3]">
                  Short Scene / Portfolio Caption
                  <input
                    value={newCaption}
                    onChange={(e) => setNewCaption(e.target.value)}
                    maxLength={300}
                    placeholder="Brief description of performance, look, or shoot context..."
                    className="mt-1 w-full bg-[#111116] border border-[#D4AF37]/25 px-3 py-2 text-xs text-[#F7F3E8]"
                  />
                </label>
              </div>
              <div className="lg:col-span-5 flex flex-wrap items-center gap-2.5">
                <label className="flex-1 min-h-[40px] inline-flex items-center justify-center gap-1.5 border border-[#D4AF37]/30 bg-[#111116] text-[#F7F3E8] px-3 py-2 text-xs font-semibold cursor-pointer hover:border-[#D4AF37] whitespace-nowrap">
                  <ImagePlus className="w-3.5 h-3.5 text-[#D4AF37]" />
                  {busyItemImage
                    ? 'Compressing...'
                    : newImageUrl
                      ? 'Photo Ready (Replace)'
                      : 'Upload Work Photo'}
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleNewItemImageUpload}
                    className="sr-only"
                  />
                </label>
                <button
                  type="button"
                  disabled={items.length >= 6 || busyItemImage}
                  onClick={handleAddWorkItem}
                  className="min-h-[40px] inline-flex items-center justify-center gap-1.5 bkta-gold-gradient text-[#070709] font-bold px-4 py-2 text-xs cursor-pointer hover:brightness-110 disabled:opacity-45 whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" /> Add to Portfolio
                </button>
              </div>
            </div>

            {newImageUrl && (
              <div className="flex items-center gap-3 pt-1">
                <img
                  src={newImageUrl}
                  alt="Draft work sample"
                  className="w-14 h-14 object-cover border border-[#D4AF37]"
                />
                <span className="text-[11px] text-emerald-400">
                  Optimized work still attached. Click &ldquo;Add to Portfolio&rdquo; to include it.
                </span>
              </div>
            )}
          </div>

          {/* Current Portfolio Items Grid */}
          {items.length > 0 && (
            <div className="space-y-3">
              <div className="text-xs font-semibold text-[#F7F3E8]">
                Curated Portfolio Works ({items.length})
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {items.map((item) => (
                  <div
                    key={item.id}
                    className="bg-[#070709] border border-[#D4AF37]/25 flex flex-col justify-between overflow-hidden"
                  >
                    <div>
                      <div className="aspect-[16/10] bg-[#111116] border-b border-[#D4AF37]/20 overflow-hidden flex items-center justify-center">
                        {item.imageUrl ? (
                          <img
                            src={item.imageUrl}
                            alt={item.title}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="flex flex-col items-center gap-1 text-[#D4AF37] text-xs">
                            <Film className="w-6 h-6" />
                            <span>{item.mediaType}</span>
                          </div>
                        )}
                      </div>
                      <div className="p-3.5 space-y-1 text-xs">
                        <div className="text-[11px] font-mono text-[#D4AF37]">
                          {item.mediaType} · {item.year}
                        </div>
                        <div className="font-semibold text-[#F7F3E8] text-sm truncate">
                          {item.title}
                        </div>
                        {(item.role || item.production) && (
                          <div className="text-[#A8A6B3] truncate">
                            {[item.role, item.production].filter(Boolean).join(' · ')}
                          </div>
                        )}
                        {item.caption && (
                          <p className="text-[11px] text-[#A8A6B3] line-clamp-2 pt-0.5">
                            {item.caption}
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="px-3.5 py-2 border-t border-[#D4AF37]/20 flex items-center justify-between text-[11px]">
                      {item.videoUrl ? (
                        <a
                          href={item.videoUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[#F3E5AB] hover:underline inline-flex items-center gap-1"
                        >
                          <ExternalLink className="w-3 h-3" /> Video Clip
                        </a>
                      ) : (
                        <span className="text-[#A8A6B3]">Still Portfolio</span>
                      )}
                      <button
                        type="button"
                        onClick={() => handleRemoveItem(item.id)}
                        className="text-rose-300 hover:text-rose-200 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" /> Remove
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-[#D4AF37]/20">
            <span className="text-xs text-[#A8A6B3]">
              {existingDoc
                ? `Last synced profile: ${artist.artistCode}`
                : 'Not published yet — save once to appear in the Casting Directory.'}
            </span>
            <button
              type="submit"
              disabled={saving}
              className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 bkta-gold-gradient text-[#070709] font-bold px-6 py-2.5 text-xs cursor-pointer hover:brightness-110 disabled:opacity-60 whitespace-nowrap"
            >
              <Save className="w-4 h-4" />
              {saving ? 'Saving Showcase...' : 'Save & Publish Showcase'}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
