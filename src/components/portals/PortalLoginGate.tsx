import { useEffect, useState, type FormEvent } from 'react';
import {
  Building2,
  Clapperboard,
  Crown,
  KeyRound,
  LogIn,
  Mail,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import {
  auth,
  sendResetEmail,
  signInWithEmail,
  signInWithGoogle,
  signOutUser,
} from '../../firebase';
import { useCompanySettings } from '../../context/CompanySettingsContext';
import {
  resolveUserSession,
  type PortalTarget,
  type ResolvedSessionContext,
} from '../../utils/portalSession';

export { resolveUserSession, type PortalTarget, type ResolvedSessionContext };

interface PortalLoginGateProps {
  initialTarget?: PortalTarget;
  session: ResolvedSessionContext | null;
  accessDeniedMessage?: string | null;
  onSessionResolved: (ctx: ResolvedSessionContext) => void;
  onEnterPortal: (target: PortalTarget) => void;
  onNavigateRegister: () => void;
}

export function PortalLoginGate({
  initialTarget = 'artist',
  session,
  accessDeniedMessage = null,
  onSessionResolved,
  onEnterPortal,
  onNavigateRegister,
}: PortalLoginGateProps) {
  const { settings } = useCompanySettings();
  const [selectedTarget, setSelectedTarget] = useState<PortalTarget>(initialTarget);
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  useEffect(() => {
    setSelectedTarget(initialTarget);
  }, [initialTarget]);

  const portals: {
    id: PortalTarget;
    shortTitle: string;
    title: string;
    subtitle: string;
    icon: typeof UserCheck;
  }[] = [
    {
      id: 'artist',
      shortTitle: 'Artist Login',
      title: 'Artist / Talent Login',
      subtitle:
        'Virtual ID card, audition schedule, referral rewards, showcase portfolio and shoot earnings.',
      icon: UserCheck,
    },
    {
      id: 'production',
      shortTitle: 'Production Login',
      title: 'Production House / Coordinators Login',
      subtitle:
        'Browse approved talent portfolios, submit casting requests and track billing ledgers.',
      icon: Building2,
    },
    {
      id: 'staff',
      shortTitle: 'Staff Login',
      title: 'Staff Operations Login',
      subtitle:
        'Agency Manager, Reception, Registration Officer, Talent Manager and Social Media workspace.',
      icon: Clapperboard,
    },
    {
      id: 'admin',
      shortTitle: 'Admin Login',
      title: 'Super Admin / Owner Login',
      subtitle:
        'Executive governance, approvals, Company Settings, staff accounts and financial oversight.',
      icon: Crown,
    },
  ];

  async function validateAndEnterPortal(target: PortalTarget, resolved: ResolvedSessionContext) {
    if (target === 'admin' && !resolved.isAdmin) {
      setErrorMsg(
        `Signed in as ${resolved.user.email}, which does not have Executive Owner or Super Admin clearance. Share your UID (${resolved.user.uid}) with ${settings.superAdminName} to grant access.`
      );
      return;
    }
    if (
      target === 'staff' &&
      !resolved.isAdmin &&
      (!resolved.staffRole || resolved.staffRole.role === 'production_house')
    ) {
      setErrorMsg(
        `Signed in as ${resolved.user.email}, which does not have an active Staff Role. Ask ${settings.superAdminName} to assign your UID (${resolved.user.uid}) in Staff Roles.`
      );
      return;
    }
    onEnterPortal(target);
  }

  async function handleGoogleSignIn() {
    setErrorMsg(null);
    setInfoMsg(null);
    setBusy(true);
    try {
      const user = auth.currentUser || (await signInWithGoogle());
      const resolved = await resolveUserSession(user);
      onSessionResolved(resolved);
      await validateAndEnterPortal(selectedTarget, resolved);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Google sign-in cancelled or failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleEmailPasswordLogin(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    if (!emailInput.trim() || !passwordInput) {
      setErrorMsg('Enter your registered email and password.');
      return;
    }
    setBusy(true);
    try {
      if (auth.currentUser) {
        await signOutUser();
      }
      const user = await signInWithEmail(emailInput.trim(), passwordInput);
      const resolved = await resolveUserSession(user);
      onSessionResolved(resolved);
      setPasswordInput('');
      await validateAndEnterPortal(selectedTarget, resolved);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Email & password sign-in failed.';
      if (
        msg.includes('invalid-credential') ||
        msg.includes('wrong-password') ||
        msg.includes('user-not-found')
      ) {
        setErrorMsg(
          'Invalid email or password. Double-check your credentials or click Forgot Password.'
        );
      } else if (msg.includes('operation-not-allowed')) {
        setErrorMsg(
          'Email/Password sign-in is disabled in Firebase Console. Enable Email/Password under Authentication -> Sign-in method or use Continue with Google.'
        );
      } else {
        setErrorMsg(msg);
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleForgotPassword() {
    setErrorMsg(null);
    setInfoMsg(null);
    if (!emailInput.trim()) {
      setErrorMsg('Enter your email address first so we can send a password reset link.');
      return;
    }
    setBusy(true);
    try {
      await sendResetEmail(emailInput.trim());
      setInfoMsg(
        `Password reset email sent to ${emailInput.trim()}. Check your inbox or spam folder.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to send password reset email.');
    } finally {
      setBusy(false);
    }
  }

  const activePortal = portals.find((p) => p.id === selectedTarget) || portals[0];
  const ActiveIcon = activePortal.icon;

  return (
    <section className="max-w-4xl mx-auto px-4 sm:px-5 py-8 sm:py-12 space-y-6">
      <div className="text-center space-y-2">
        <p className="text-[11px] uppercase tracking-[0.22em] text-[#D4AF37] font-semibold">
          {settings.shortName || 'BKTA'} Unified Access
        </p>
        <h2 className="font-display text-3xl sm:text-5xl font-bold text-[#F3E5AB]">
          Portal Sign In
        </h2>
        <p className="text-xs sm:text-sm text-[#A8A6B3] max-w-xl mx-auto">
          Choose your portal below, then sign in with Email &amp; Password or Google.
        </p>
      </div>

      {/* 4 Clean Selectable Portal Tabs (No Duplicate Buttons Inside Tiles) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3" role="tablist" aria-label="Select BKTA Portal">
        {portals.map((portal) => {
          const Icon = portal.icon;
          const isSelected = selectedTarget === portal.id;
          return (
            <button
              key={portal.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => {
                setSelectedTarget(portal.id);
                setErrorMsg(null);
              }}
              className={`text-left p-4 border transition-all cursor-pointer flex flex-col gap-2 ${
                isSelected
                  ? 'bkta-glass border-[#D4AF37] border-t-2 border-t-[#D4AF37] bg-[#D4AF37]/10'
                  : 'bg-[#0B0B0F]/80 border-[#D4AF37]/20 hover:border-[#D4AF37]/50'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <Icon
                  className={`w-5 h-5 ${isSelected ? 'text-[#D4AF37]' : 'text-[#A8A6B3]'}`}
                />
                {isSelected && (
                  <ShieldCheck className="w-4 h-4 text-[#D4AF37] shrink-0" aria-hidden="true" />
                )}
              </div>
              <div
                className={`font-display text-lg font-bold leading-tight ${
                  isSelected ? 'text-[#F3E5AB]' : 'text-[#F7F3E8]'
                }`}
              >
                {portal.shortTitle}
              </div>
            </button>
          );
        })}
      </div>

      {(errorMsg || accessDeniedMessage) && (
        <div className="border border-[#E11D48]/60 bg-[#E11D48]/10 p-4 text-xs text-rose-200 leading-relaxed">
          {errorMsg || accessDeniedMessage}
        </div>
      )}

      {infoMsg && (
        <div className="border border-emerald-500/60 bg-emerald-950/40 p-4 text-xs text-emerald-200 leading-relaxed">
          {infoMsg}
        </div>
      )}

      {/* Single Unified Sign-In Card for the Selected Portal */}
      <div className="max-w-xl mx-auto bkta-glass border border-[#D4AF37]/40 border-t-2 border-t-[#D4AF37] p-6 sm:p-8 space-y-5">
        <div className="flex items-start gap-3 border-b border-[#D4AF37]/20 pb-4">
          <div className="w-10 h-10 bg-[#D4AF37]/12 border border-[#D4AF37]/40 flex items-center justify-center shrink-0">
            <ActiveIcon className="w-5 h-5 text-[#D4AF37]" />
          </div>
          <div className="min-w-0">
            <h3 className="font-display text-2xl font-bold text-[#F3E5AB] leading-tight">
              {activePortal.title}
            </h3>
            <p className="text-xs text-[#A8A6B3] mt-1 leading-relaxed">{activePortal.subtitle}</p>
          </div>
        </div>

        {session ? (
          <div className="space-y-4">
            <div className="bg-[#070709] border border-[#D4AF37]/25 p-4 text-xs space-y-1.5 break-all">
              <div className="text-[#A8A6B3]">
                Signed in as{' '}
                <span className="text-[#F7F3E8] font-semibold">{session.user.email}</span>
                {session.isSuperAdmin && (
                  <span className="ml-2 font-mono text-[10px] uppercase tracking-wider px-2 py-0.5 bg-[#D4AF37]/20 text-[#F3E5AB] border border-[#D4AF37]/40">
                    Super Admin
                  </span>
                )}
                {!session.isSuperAdmin && session.isOwner && (
                  <span className="ml-2 font-mono text-[10px] uppercase tracking-wider px-2 py-0.5 bg-emerald-950/60 text-emerald-300 border border-emerald-500/40">
                    Owner
                  </span>
                )}
              </div>
              <div className="text-[11px] text-[#A8A6B3]">
                UID: <span className="font-mono text-[#F3E5AB]">{session.user.uid}</span>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-3">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleGoogleSignIn()}
                className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 bkta-gold-gradient font-bold px-5 py-2.5 text-sm cursor-pointer hover:brightness-110 disabled:opacity-60"
              >
                <LogIn className="w-4 h-4" />
                {busy ? 'Checking Access...' : `Continue to ${activePortal.shortTitle}`}
              </button>
              <button
                type="button"
                onClick={() => signOutUser()}
                className="min-h-[44px] border border-[#D4AF37]/30 bg-[#0B0B0F] px-4 py-2.5 text-xs text-[#A8A6B3] hover:border-[#D4AF37] hover:text-[#F3E5AB] cursor-pointer whitespace-nowrap"
              >
                Switch Account
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <form onSubmit={handleEmailPasswordLogin} className="space-y-4">
              <label className="block text-xs text-[#A8A6B3]">
                Email Address *
                <div className="relative mt-1.5">
                  <Mail className="w-4 h-4 text-[#D4AF37] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="email"
                    required
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    placeholder="name@domain.com"
                    maxLength={180}
                    className="w-full bg-[#070709] border border-[#D4AF37]/30 focus:border-[#D4AF37] pl-9 pr-3 py-2.5 text-sm text-[#F7F3E8] outline-none"
                  />
                </div>
              </label>

              <label className="block text-xs text-[#A8A6B3]">
                <div className="flex items-center justify-between gap-2">
                  <span>Password *</span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleForgotPassword()}
                    className="text-[11px] text-[#F3E5AB] hover:text-[#D4AF37] underline cursor-pointer"
                  >
                    Forgot Password?
                  </button>
                </div>
                <div className="relative mt-1.5">
                  <KeyRound className="w-4 h-4 text-[#D4AF37] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="password"
                    required
                    value={passwordInput}
                    onChange={(e) => setPasswordInput(e.target.value)}
                    placeholder="Enter password"
                    minLength={6}
                    className="w-full bg-[#070709] border border-[#D4AF37]/30 focus:border-[#D4AF37] pl-9 pr-3 py-2.5 text-sm text-[#F7F3E8] outline-none"
                  />
                </div>
              </label>

              <button
                type="submit"
                disabled={busy}
                className="w-full min-h-[44px] bkta-gold-gradient font-bold px-5 py-2.5 text-sm inline-flex items-center justify-center gap-2 cursor-pointer hover:brightness-110 disabled:opacity-60"
              >
                <LogIn className="w-4 h-4" />
                {busy ? 'Signing In...' : `Sign In to ${activePortal.shortTitle}`}
              </button>
            </form>

            <div className="flex items-center gap-3 text-[11px] uppercase tracking-wider text-[#A8A6B3]">
              <span className="flex-1 h-px bg-[#D4AF37]/20" />
              <span>or</span>
              <span className="flex-1 h-px bg-[#D4AF37]/20" />
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={() => void handleGoogleSignIn()}
              className="w-full min-h-[44px] border border-[#D4AF37]/45 bg-[#0B0B0F] text-[#F3E5AB] font-semibold px-5 py-2.5 text-xs inline-flex items-center justify-center gap-2 cursor-pointer hover:border-[#D4AF37] hover:bg-[#D4AF37]/10 disabled:opacity-60"
            >
              Continue with Google
            </button>
          </div>
        )}

        {selectedTarget === 'artist' && !session?.artistProfile && (
          <div className="border-t border-[#D4AF37]/20 pt-4 text-center text-xs text-[#A8A6B3]">
            New to BKTA?{' '}
            <button
              type="button"
              onClick={onNavigateRegister}
              className="text-[#F3E5AB] font-semibold underline hover:text-[#D4AF37] cursor-pointer"
            >
              Register &amp; Get Artist ID →
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
