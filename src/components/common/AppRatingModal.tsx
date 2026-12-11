import { useState, type FormEvent } from 'react';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { CheckCircle2, Sparkles, Star, X } from 'lucide-react';
import { auth, db } from '../../firebase';
import {
  APP_RATING_BONUS_POINTS,
  safeTruncate,
  type AppRatingRecord,
} from '../../types/bkta';

interface AppRatingModalProps {
  open: boolean;
  mode: 'logout' | 'weekly';
  artistCode?: string;
  artistName?: string;
  onClose: () => void;
  onRated: () => void;
  onCompletedAndContinue?: () => void;
}

export function AppRatingModal({
  open,
  mode,
  artistCode = '',
  artistName = '',
  onClose,
  onRated,
  onCompletedAndContinue,
}: AppRatingModalProps) {
  const [stars, setStars] = useState(5);
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedOk, setSavedOk] = useState(false);

  if (!open) return null;

  const currentUser = auth.currentUser;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!currentUser) {
      onClose();
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const ratingRef = doc(db, 'app_ratings', currentUser.uid);
      const artistRef = doc(db, 'artists', currentUser.uid);
      const [existingSnap, artistSnap] = await Promise.all([
        getDoc(ratingRef),
        getDoc(artistRef),
      ]);

      const artistData = artistSnap.exists()
        ? (artistSnap.data() as { fullName?: string; artistCode?: string })
        : null;

      const isStandalone =
        typeof window !== 'undefined' &&
        (window.matchMedia('(display-mode: standalone)').matches ||
          (window.navigator as Navigator & { standalone?: boolean }).standalone === true);

      const cleanStars = Math.min(5, Math.max(1, stars));
      const payload: Omit<AppRatingRecord, 'uid' | 'createdAt'> & { updatedAt: unknown } = {
        artistId: artistSnap.exists() ? currentUser.uid : '',
        artistCode: artistCode || artistData?.artistCode || '',
        reviewerName: safeTruncate(
          artistName ||
            artistData?.fullName ||
            currentUser.displayName ||
            currentUser.email ||
            'BKTA Member',
          120
        ),
        stars: cleanStars,
        feedback: safeTruncate(feedback.trim(), 600),
        pointsAwarded: APP_RATING_BONUS_POINTS,
        platform: isStandalone ? 'pwa' : 'web',
        updatedAt: serverTimestamp(),
      };

      if (existingSnap.exists()) {
        await updateDoc(ratingRef, payload as Record<string, unknown>);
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
          appRatingScore: cleanStars,
          appRatingPoints: APP_RATING_BONUS_POINTS,
          updatedAt: serverTimestamp(),
        });
      }

      try {
        localStorage.setItem(`bkta_app_rated_${currentUser.uid}`, '1');
      } catch {
        // Ignore storage restrictions
      }

      setSavedOk(true);
      onRated();

      if (mode === 'logout' && onCompletedAndContinue) {
        setTimeout(() => {
          onCompletedAndContinue();
        }, 450);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save rating right now.');
    } finally {
      setBusy(false);
    }
  }

  function handleDismissOrSkip() {
    if (mode === 'logout' && onCompletedAndContinue) {
      onCompletedAndContinue();
    } else {
      onClose();
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-[#070709]/90 backdrop-blur-md flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bkta-rating-modal-title"
    >
      <div className="max-w-md w-full bg-[#0B0B0F] border border-[#D4AF37] border-t-2 border-t-[#D4AF37] p-6 space-y-5 relative shadow-[0_24px_70px_rgba(212,175,55,0.22)]">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close rating prompt"
          className="absolute right-3 top-3 min-h-[36px] min-w-[36px] inline-flex items-center justify-center text-[#A8A6B3] hover:text-[#F7F3E8] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="space-y-1.5 pr-7">
          <div className="text-[11px] uppercase tracking-[0.2em] text-[#D4AF37] font-semibold inline-flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5" />
            {mode === 'logout' ? 'Before You Sign Out' : 'BKTA App Feedback'}
          </div>
          <h3 id="bkta-rating-modal-title" className="font-display text-2xl font-bold text-[#F3E5AB]">
            Rate BKTA App &amp; Earn +{APP_RATING_BONUS_POINTS} Points
          </h3>
          <p className="text-xs text-[#A8A6B3] leading-relaxed">
            Share a quick star rating for the BKTA Portal &amp; Mobile App to unlock{' '}
            <strong className="text-[#F3E5AB]">+{APP_RATING_BONUS_POINTS} bonus profile points</strong>{' '}
            on your verified talent profile. This one-time prompt stops automatically once submitted.
          </p>
        </div>

        {savedOk ? (
          <div className="border border-emerald-500/60 bg-emerald-950/40 p-4 text-xs text-emerald-200 flex items-center gap-2.5">
            <CheckCircle2 className="w-5 h-5 shrink-0 text-emerald-400" />
            <span>
              Thank you! +{APP_RATING_BONUS_POINTS} Bonus Profile Points credited to your BKTA account.
            </span>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && (
              <div className="border border-[#E11D48]/60 bg-[#E11D48]/10 px-3 py-2 text-xs text-rose-200">
                {error}
              </div>
            )}

            <div className="space-y-2">
              <div className="text-xs text-[#A8A6B3]">Your Star Rating *</div>
              <div className="grid grid-cols-5 gap-2">
                {[1, 2, 3, 4, 5].map((num) => (
                  <button
                    key={num}
                    type="button"
                    onClick={() => setStars(num)}
                    className={`py-2.5 border inline-flex items-center justify-center gap-1 font-mono text-xs cursor-pointer transition-colors ${
                      stars >= num
                        ? 'border-[#D4AF37] bg-[#D4AF37]/20 text-[#F3E5AB]'
                        : 'border-[#D4AF37]/25 bg-[#070709] text-[#A8A6B3]'
                    }`}
                  >
                    <Star
                      className={`w-3.5 h-3.5 ${
                        stars >= num ? 'fill-[#D4AF37] text-[#D4AF37]' : ''
                      }`}
                    />
                    {num}
                  </button>
                ))}
              </div>
            </div>

            <label className="block text-xs text-[#A8A6B3]">
              Quick Review (optional)
              <textarea
                rows={2}
                maxLength={600}
                value={feedback}
                onChange={(e) => setFeedback(e.target.value)}
                placeholder="How has your experience been with BKTA Portal & Mobile App?"
                className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
              />
            </label>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="submit"
                disabled={busy}
                className="flex-1 min-h-[44px] bkta-gold-gradient text-[#070709] font-bold px-4 py-2.5 text-xs cursor-pointer hover:brightness-110 disabled:opacity-60"
              >
                {busy
                  ? 'Saving Rating...'
                  : mode === 'logout'
                    ? `Submit Rating (+${APP_RATING_BONUS_POINTS} Pts) & Sign Out`
                    : `Submit Rating (+${APP_RATING_BONUS_POINTS} Pts)`}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleDismissOrSkip}
                className="min-h-[44px] border border-[#D4AF37]/30 px-4 py-2.5 text-xs text-[#A8A6B3] hover:text-[#F7F3E8] cursor-pointer"
              >
                {mode === 'logout' ? 'Skip & Sign Out' : 'Remind Me Later'}
              </button>
            </div>
          </form>
        )}

        {savedOk && mode === 'weekly' && (
          <button
            type="button"
            onClick={onClose}
            className="w-full min-h-[42px] bkta-gold-gradient text-[#070709] font-bold px-4 py-2 text-xs cursor-pointer"
          >
            Continue to Portal
          </button>
        )}
      </div>
    </div>
  );
}
