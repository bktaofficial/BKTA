import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Download,
  ExternalLink,
  QrCode,
  Share,
  Share2,
  Smartphone,
  Star,
  Wifi,
  X,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { auth, db } from '../../firebase';
import {
  APP_RATING_BONUS_POINTS,
  BKTA_AGENCY_INFO,
  safeTruncate,
  type AppRatingRecord,
} from '../../types/bkta';
import { usePWAInstall } from '../../hooks/usePWAInstall';
import { buildPublicEntryLinks, getPublicShareOrigin } from '../../utils/publicAppUrl';

interface MobileAppDownloadModalProps {
  open: boolean;
  onClose: () => void;
  onRated?: () => void;
}

export function MobileAppDownloadModal({ open, onClose, onRated }: MobileAppDownloadModalProps) {
  const { isInstallable, isInstalled, isIOS, isAndroid, install } = usePWAInstall();
  const [stars, setStars] = useState(5);
  const [feedback, setFeedback] = useState('');
  const [ratingBusy, setRatingBusy] = useState(false);
  const [alreadyRated, setAlreadyRated] = useState(false);
  const [ratingMsg, setRatingMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [androidGuideExpanded, setAndroidGuideExpanded] = useState(false);
  const [liveBuildId, setLiveBuildId] = useState<string>('');
  const [publicOrigin, setPublicOrigin] = useState<string>(() => getPublicShareOrigin());
  const [copiedPublicLink, setCopiedPublicLink] = useState<'app' | 'register' | null>(null);

  const currentUser = auth.currentUser;
  const publicLinks = useMemo(() => buildPublicEntryLinks(publicOrigin), [publicOrigin]);

  useEffect(() => {
    if (!open) return;
    fetch(`/api/app-version?t=${Date.now()}`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { buildId?: string } | null) => {
        if (data?.buildId) {
          setLiveBuildId(data.buildId);
        }
      })
      .catch(() => {});
  }, [open]);

  async function copyPublicUrl(kind: 'app' | 'register', url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedPublicLink(kind);
      window.setTimeout(() => setCopiedPublicLink(null), 2000);
    } catch {
      // ignore clipboard restriction
    }
  }

  useEffect(() => {
    if (!open || !currentUser) return;
    getDoc(doc(db, 'app_ratings', currentUser.uid))
      .then((snap) => {
        if (snap.exists()) {
          const data = snap.data() as AppRatingRecord;
          setAlreadyRated(true);
          setStars(data.stars || 5);
          setFeedback(data.feedback || '');
        }
      })
      .catch(() => {});
  }, [open, currentUser]);

  if (!open) return null;

  async function handleDirectInstall() {
    if (isInstallable) {
      const ok = await install();
      if (ok) {
        onClose();
      }
    } else {
      setAndroidGuideExpanded(true);
    }
  }

  async function handleSaveAppRating(e: FormEvent) {
    e.preventDefault();
    if (!currentUser) return;
    setRatingMsg(null);
    setRatingBusy(true);
    try {
      const ratingRef = doc(db, 'app_ratings', currentUser.uid);
      const artistRef = doc(db, 'artists', currentUser.uid);
      const [existingSnap, artistSnap] = await Promise.all([getDoc(ratingRef), getDoc(artistRef)]);
      const artistData = artistSnap.exists()
        ? (artistSnap.data() as { fullName?: string; artistCode?: string })
        : null;

      const isStandalone =
        typeof window !== 'undefined' &&
        (window.matchMedia('(display-mode: standalone)').matches ||
          (window.navigator as Navigator & { standalone?: boolean }).standalone === true);

      const payload = {
        artistId: artistSnap.exists() ? currentUser.uid : '',
        artistCode: artistData?.artistCode || '',
        reviewerName: safeTruncate(
          artistData?.fullName || currentUser.displayName || currentUser.email || 'BKTA Member',
          120
        ),
        stars: Math.min(5, Math.max(1, stars)),
        feedback: safeTruncate(feedback.trim(), 600),
        pointsAwarded: APP_RATING_BONUS_POINTS,
        platform: isStandalone ? ('pwa' as const) : ('web' as const),
        updatedAt: serverTimestamp(),
      };

      if (existingSnap.exists()) {
        await updateDoc(ratingRef, payload);
      } else {
        await setDoc(ratingRef, {
          uid: currentUser.uid,
          ...payload,
          createdAt: serverTimestamp(),
        });
      }

      if (artistSnap.exists()) {
        await updateDoc(artistRef, {
          appRated: true,
          appRatingScore: payload.stars,
          appRatingPoints: APP_RATING_BONUS_POINTS,
          updatedAt: serverTimestamp(),
        });
      }

      try {
        localStorage.setItem(`bkta_app_rated_${currentUser.uid}`, '1');
      } catch {
        // Ignore storage error
      }

      setAlreadyRated(true);
      onRated?.();
      setRatingMsg({
        type: 'ok',
        text: artistSnap.exists()
          ? `Rating saved! +${APP_RATING_BONUS_POINTS} Bonus Profile Points credited to your Artist Profile.`
          : 'Thank you for rating the BKTA App!',
      });
    } catch (err) {
      setRatingMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save rating.',
      });
    } finally {
      setRatingBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-[#070709]/90 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bkta-mobile-app-modal-title"
      onClick={onClose}
    >
      <div
        className="max-w-lg w-full max-h-[92vh] overflow-y-auto bg-[#0b0b10] border border-[#D4AF37] p-6 sm:p-7 space-y-5 relative shadow-[0_20px_60px_rgba(212,175,55,0.2)]"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close mobile app download modal"
          className="absolute right-3 top-3 min-h-[38px] min-w-[38px] inline-flex items-center justify-center border border-[#D4AF37]/25 text-[#A8A6B3] hover:text-[#F7F3E8] hover:border-[#D4AF37] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-3.5 pr-8">
          <div className="w-12 h-12 bg-[#070709] border border-[#D4AF37] flex items-center justify-center shrink-0">
            <img src="/bkta-logo.png" alt="BKTA App" className="w-9 h-auto" />
          </div>
          <div>
            <p className="text-[11px] uppercase tracking-[0.2em] text-[#D4AF37] font-semibold">
              BKTA Android &amp; Mobile App
            </p>
            <h3
              id="bkta-mobile-app-modal-title"
              className="font-display text-2xl font-bold text-[#F3E5AB]"
            >
              Install BKTA Official App
            </h3>
          </div>
        </div>

        <p className="text-xs sm:text-sm text-[#A8A6B3] leading-relaxed">
          Install BKTA directly on your Android or iPhone home screen for instant audition alerts,
          live Digital Artist ID access, QR verification and real-time Firebase sync with our
          Karachi studio desk.
        </p>

        {isInstalled ? (
          <div className="border border-emerald-500/60 bg-emerald-950/40 p-4 text-xs text-emerald-200 flex items-center gap-2.5">
            <CheckCircle2 className="w-5 h-5 shrink-0 text-emerald-400" />
            <span>BKTA App is already installed on this device in standalone mode.</span>
          </div>
        ) : isInstallable ? (
          <button
            type="button"
            onClick={() => void handleDirectInstall()}
            className="w-full min-h-[48px] bkta-gold-gradient text-[#070709] font-bold px-5 py-3 text-sm inline-flex items-center justify-center gap-2 cursor-pointer hover:brightness-110"
          >
            <Download className="w-4 h-4" />
            Install Android / Desktop App Now
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void handleDirectInstall()}
            className="w-full min-h-[46px] border border-[#D4AF37] bg-[#111116] text-[#F3E5AB] font-bold px-5 py-2.5 text-xs sm:text-sm inline-flex items-center justify-center gap-2 cursor-pointer hover:bg-[#D4AF37]/15"
          >
            <Smartphone className="w-4 h-4 text-[#D4AF37]" />
            {isIOS ? 'View iPhone / iPad Install Steps' : 'How to Install on Android Phone'}
          </button>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div
            className={`bg-[#111116] border p-4 space-y-2 ${
              isAndroid || androidGuideExpanded ? 'border-[#D4AF37]' : 'border-[#D4AF37]/25'
            }`}
          >
            <div className="font-semibold text-[#F3E5AB] inline-flex items-center gap-1.5">
              <Smartphone className="w-4 h-4 text-[#D4AF37]" /> Android (Chrome / Edge)
            </div>
            <ol className="list-decimal pl-4 space-y-1 text-[#A8A6B3] leading-relaxed">
              <li>Open this page in Chrome on Android.</li>
              <li>
                Tap the browser <strong className="text-[#F7F3E8]">⋮ Menu</strong> in the top
                corner.
              </li>
              <li>
                Select <strong className="text-[#F7F3E8]">Install app</strong> or{' '}
                <strong className="text-[#F7F3E8]">Add to Home screen</strong>.
              </li>
            </ol>
          </div>

          <div
            className={`bg-[#111116] border p-4 space-y-2 ${
              isIOS ? 'border-[#D4AF37]' : 'border-[#D4AF37]/25'
            }`}
          >
            <div className="font-semibold text-[#F3E5AB] inline-flex items-center gap-1.5">
              <Share className="w-4 h-4 text-[#D4AF37]" /> iPhone / iPad (Safari)
            </div>
            <ol className="list-decimal pl-4 space-y-1 text-[#A8A6B3] leading-relaxed">
              <li>Open this page in Apple Safari.</li>
              <li>
                Tap the <strong className="text-[#F7F3E8]">Share</strong> icon in Safari toolbar.
              </li>
              <li>
                Tap <strong className="text-[#F7F3E8]">Add to Home Screen</strong>.
              </li>
            </ol>
          </div>
        </div>

        {/* Scan QR Code + Android Studio APK / Play Store Build Source Download */}
        <div className="bg-[#111116] border border-[#D4AF37]/30 p-4 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-[#F3E5AB] inline-flex items-center gap-1.5">
              <Code2 className="w-4 h-4 text-[#D4AF37]" />
              Native Android App &amp; Live Auto-Sync
            </span>
            <span className="font-mono text-[10px] text-emerald-400 inline-flex items-center gap-1">
              <Wifi className="w-3 h-3" /> Auto-Sync Active
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
            <div className="sm:col-span-4 flex flex-col items-center justify-center bg-[#070709] border border-[#D4AF37]/25 p-2.5 gap-1.5">
              <div className="bg-white p-1.5 rounded">
                <QRCodeSVG value={publicLinks.base} size={92} bgColor="#FFFFFF" fgColor="#070709" level="M" />
              </div>
              <span className="font-mono text-[9px] text-[#D4AF37] inline-flex items-center gap-1">
                <QrCode className="w-2.5 h-2.5" /> Scan Public Link
              </span>
            </div>

            <div className="sm:col-span-8 space-y-2">
              <p className="text-[#A8A6B3] leading-relaxed">
                Package <span className="font-mono text-[#F3E5AB]">{BKTA_AGENCY_INFO.androidPackage}</span>{' '}
                auto-syncs every update from the main BKTA software via Firestore Real-Time + live
                build sync. Share the public link below so anyone can open &amp; submit entries:
              </p>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => void copyPublicUrl('app', publicLinks.base)}
                  className="flex-1 min-h-[34px] border border-[#D4AF37]/45 bg-[#070709] hover:border-[#D4AF37] text-[#F3E5AB] px-2.5 py-1 text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                >
                  {copiedPublicLink === 'app' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  {copiedPublicLink === 'app' ? 'Copied App Link' : 'Copy Public App Link'}
                </button>
                <button
                  type="button"
                  onClick={() => void copyPublicUrl('register', publicLinks.register)}
                  className="flex-1 min-h-[34px] border border-[#D4AF37]/45 bg-[#070709] hover:border-[#D4AF37] text-[#F3E5AB] px-2.5 py-1 text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                >
                  {copiedPublicLink === 'register' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  {copiedPublicLink === 'register' ? 'Copied Entry Link' : 'Copy Entry Link'}
                </button>
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(
                    `BKTA Official App & Artist Entry Link:\n${publicLinks.register}`
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[34px] border border-emerald-500/60 bg-emerald-950/40 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 inline-flex items-center gap-1 hover:bg-emerald-900/50"
                >
                  <Share2 className="w-3 h-3" /> WA
                </a>
                <a
                  href={publicLinks.base}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Open Live Link"
                  className="min-h-[34px] border border-[#D4AF37]/30 px-2.5 py-1 text-[11px] text-[#A8A6B3] hover:text-[#F3E5AB] inline-flex items-center gap-1"
                >
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
              <a
                href="/api/android/project.zip"
                download="BKTA-Android-Studio-Project.zip"
                className="w-full min-h-[40px] border border-[#D4AF37]/60 bg-[#070709] hover:border-[#D4AF37] hover:bg-[#D4AF37]/10 text-[#F3E5AB] font-semibold px-3 py-2 text-xs inline-flex items-center justify-center gap-2 transition-colors"
              >
                <Download className="w-3.5 h-3.5 text-[#D4AF37]" />
                Download Android Studio Project (.zip)
              </a>
            </div>
          </div>
        </div>

        {/* App Rating & +25 Bonus Points Widget (hidden once user has submitted a rating) */}
        {!alreadyRated && (
          <div className="border border-[#D4AF37]/30 bg-[#111116] p-4 space-y-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[#F3E5AB] inline-flex items-center gap-1.5">
                <Star className="w-3.5 h-3.5 text-[#D4AF37]" />
                Rate BKTA App &amp; Earn +{APP_RATING_BONUS_POINTS} Bonus Points
              </span>
            </div>

            {!currentUser ? (
              <div className="text-[#A8A6B3] flex flex-wrap items-center justify-between gap-2">
                <span>
                  Sign into your Artist Portal to rate the app and earn +{APP_RATING_BONUS_POINTS}{' '}
                  points.
                </span>
                <a
                  href="#login/artist"
                  onClick={onClose}
                  className="font-semibold text-[#F3E5AB] underline"
                >
                  Sign In Now &rarr;
                </a>
              </div>
            ) : (
              <form onSubmit={handleSaveAppRating} className="space-y-2.5">
                {ratingMsg && (
                  <div
                    className={`p-2 border text-[11px] ${
                      ratingMsg.type === 'ok'
                        ? 'border-emerald-500/50 bg-emerald-950/40 text-emerald-200'
                        : 'border-[#E11D48]/50 bg-[#E11D48]/10 text-rose-200'
                    }`}
                  >
                    {ratingMsg.text}
                  </div>
                )}
                <div className="flex items-center gap-1.5">
                  {[1, 2, 3, 4, 5].map((num) => (
                    <button
                      key={num}
                      type="button"
                      onClick={() => setStars(num)}
                      className={`px-2.5 py-1 border inline-flex items-center gap-1 font-mono cursor-pointer ${
                        stars >= num
                          ? 'border-[#D4AF37] bg-[#D4AF37]/20 text-[#F3E5AB]'
                          : 'border-[#D4AF37]/25 bg-[#070709] text-[#A8A6B3]'
                      }`}
                    >
                      <Star
                        className={`w-3 h-3 ${stars >= num ? 'fill-[#D4AF37] text-[#D4AF37]' : ''}`}
                      />
                      {num}
                    </button>
                  ))}
                </div>
                <input
                  value={feedback}
                  onChange={(e) => setFeedback(e.target.value)}
                  maxLength={600}
                  placeholder="Share quick feedback on the BKTA app..."
                  className="w-full bg-[#070709] border border-[#D4AF37]/25 px-2.5 py-1.5 text-[#F7F3E8]"
                />
                <button
                  type="submit"
                  disabled={ratingBusy}
                  className="bkta-gold-gradient text-[#070709] font-bold px-4 py-1.5 text-xs cursor-pointer hover:brightness-110 disabled:opacity-55"
                >
                  {ratingBusy
                    ? 'Saving...'
                    : `Submit Rating (+${APP_RATING_BONUS_POINTS} Points)`}
                </button>
              </form>
            )}
          </div>
        )}

        <div className="border-t border-[#D4AF37]/20 pt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[#A8A6B3]">
          <span>Android ID: {BKTA_AGENCY_INFO.androidPackage}</span>
          <span className="text-emerald-400">
            {liveBuildId ? `Synced · ${liveBuildId.slice(0, 10)}` : 'Real-Time Auto-Sync Ready'}
          </span>
        </div>
      </div>
    </div>
  );
}
