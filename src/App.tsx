import { Suspense, lazy, useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import {
  Clapperboard,
  Home,
  Languages,
  LogOut,
  Menu,
  MessageCircle,
  Smartphone,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { auth, db, signOutUser, testFirestoreConnection } from './firebase';
import { BILINGUAL_COPY, type AppLang } from './data/bilingualCopy';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ShowcasePages, type PublicRoute } from './components/public/ShowcasePages';
import { MobileAppDownloadModal } from './components/common/MobileAppDownloadModal';
import { AppRatingModal } from './components/common/AppRatingModal';
import { OfflineIndicator } from './components/common/OfflineIndicator';
import { CompanySettingsProvider, useCompanySettings } from './context/CompanySettingsContext';
import { resolveUserSession, type PortalTarget, type ResolvedSessionContext } from './utils/portalSession';
import { captureAttributionFromWindow, trackTrafficEvent } from './utils/growthTracking';

const ArtistRegistration = lazy(() =>
  import('./components/public/ArtistRegistration').then((m) => ({ default: m.ArtistRegistration }))
);
const VerifyIdPage = lazy(() =>
  import('./components/public/VerifyIdPage').then((m) => ({ default: m.VerifyIdPage }))
);
const PortalLoginGate = lazy(() =>
  import('./components/portals/PortalLoginGate').then((m) => ({ default: m.PortalLoginGate }))
);
const ArtistPortal = lazy(() =>
  import('./components/portals/ArtistPortal').then((m) => ({ default: m.ArtistPortal }))
);
const AdminStaffPortal = lazy(() =>
  import('./components/portals/AdminStaffPortal').then((m) => ({ default: m.AdminStaffPortal }))
);
const ProductionPortal = lazy(() =>
  import('./components/portals/ProductionPortal').then((m) => ({ default: m.ProductionPortal }))
);
const CastingDirectory = lazy(() =>
  import('./components/portals/CastingDirectory').then((m) => ({ default: m.CastingDirectory }))
);

type AppRoute =
  | { kind: 'public'; page: PublicRoute }
  | { kind: 'register' }
  | { kind: 'directory' }
  | { kind: 'verify'; code: string }
  | { kind: 'login'; target: PortalTarget }
  | { kind: 'portal'; target: PortalTarget };

function parseHashRoute(rawHash: string): AppRoute {
  const clean = (rawHash || '#home').replace(/^#/, '');
  if (clean === 'register' || clean.startsWith('register?')) return { kind: 'register' };
  if (clean === 'directory') return { kind: 'directory' };
  if (clean === 'verify') return { kind: 'verify', code: '' };
  if (clean.startsWith('verify/')) {
    return { kind: 'verify', code: decodeURIComponent(clean.slice('verify/'.length)) };
  }
  if (clean === 'login') return { kind: 'login', target: 'artist' };
  if (clean.startsWith('login/')) {
    const t = clean.slice('login/'.length) as PortalTarget;
    return { kind: 'login', target: ['artist', 'staff', 'admin', 'production'].includes(t) ? t : 'artist' };
  }
  if (clean.startsWith('portal/')) {
    const t = clean.slice('portal/'.length) as PortalTarget;
    return { kind: 'portal', target: ['artist', 'staff', 'admin', 'production'].includes(t) ? t : 'artist' };
  }
  const publicPages: PublicRoute[] = [
    'home',
    'about',
    'services',
    'casting',
    'production',
    'updates',
    'faq',
    'contact',
    'refund',
    'terms',
    'privacy',
  ];
  if (publicPages.includes(clean as PublicRoute)) {
    return { kind: 'public', page: clean as PublicRoute };
  }
  return { kind: 'public', page: 'home' };
}

function BktaShell() {
  const { settings, buildWhatsAppUrl } = useCompanySettings();
  const [route, setRoute] = useState<AppRoute>(() => parseHashRoute(window.location.hash));
  const [lang, setLang] = useState<AppLang>('en');
  const [session, setSession] = useState<ResolvedSessionContext | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileAppOpen, setMobileAppOpen] = useState(false);
  const [appRatingModalMode, setAppRatingModalMode] = useState<'logout' | 'weekly' | null>(null);
  const [hasRatedApp, setHasRatedApp] = useState<boolean | null>(null);
  const [requestedArtistNote, setRequestedArtistNote] = useState<string>('');
  const [gmpQuotaWarning, setGmpQuotaWarning] = useState<string | null>(null);

  useEffect(() => {
    if (!session) {
      setHasRatedApp(null);
      return;
    }
    const uid = session.user.uid;
    let rated = Boolean(session.artistProfile?.appRated);
    try {
      if (localStorage.getItem(`bkta_app_rated_${uid}`) === '1') {
        rated = true;
      }
    } catch {
      // Ignore storage access errors
    }
    if (rated) {
      setHasRatedApp(true);
      return;
    }
    let active = true;
    getDoc(doc(db, 'app_ratings', uid))
      .then((snap) => {
        if (!active) return;
        const exists = snap.exists();
        setHasRatedApp(exists);
        if (exists) {
          try {
            localStorage.setItem(`bkta_app_rated_${uid}`, '1');
          } catch {
            // Ignore storage access errors
          }
        }
      })
      .catch(() => {
        if (active) setHasRatedApp(false);
      });
    return () => {
      active = false;
    };
  }, [session]);

  useEffect(() => {
    if (!session || hasRatedApp !== false || appRatingModalMode !== null) return;
    const uid = session.user.uid;
    const weeklyMs = 604_800_000;
    const key = `bkta_app_rating_last_prompt_${uid}`;
    let shouldPrompt = false;
    try {
      const lastStr = localStorage.getItem(key);
      const last = lastStr ? Number(lastStr) : 0;
      if (!last || Number.isNaN(last) || Date.now() - last >= weeklyMs) {
        shouldPrompt = true;
        localStorage.setItem(key, String(Date.now()));
      }
    } catch {
      shouldPrompt = false;
    }
    if (!shouldPrompt) return;
    const timer = window.setTimeout(() => {
      setAppRatingModalMode('weekly');
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [session, hasRatedApp, appRatingModalMode]);

  useEffect(() => {
    const onQuotaExceeded = (evt: Event) => {
      const detail = (evt as CustomEvent<string>).detail;
      setGmpQuotaWarning(
        detail || 'Google Maps API usage limit reached. Verify Cloud Console billing and quota settings.'
      );
    };
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    void testFirestoreConnection();
    captureAttributionFromWindow();
    void trackTrafficEvent('page_view', { pageHash: window.location.hash || '#home' });

    const unsub = onAuthStateChanged(auth, async (user) => {
      if (!user) {
        setSession(null);
        setAuthReady(true);
        return;
      }
      try {
        const resolved = await resolveUserSession(user);
        setSession(resolved);
      } catch {
        setSession(null);
      } finally {
        setAuthReady(true);
      }
    });

    const handleHash = () => {
      const nextHash = window.location.hash || '#home';
      setRoute(parseHashRoute(nextHash));
      captureAttributionFromWindow();
      void trackTrafficEvent('page_view', { pageHash: nextHash });
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', handleHash);
    return () => {
      window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
      unsub();
      window.removeEventListener('hashchange', handleHash);
    };
  }, []);

  function navigate(hash: string) {
    setMobileMenuOpen(false);
    window.location.hash = hash;
  }

  const copy = BILINGUAL_COPY[lang];
  const currentPublicPage = route.kind === 'public' ? route.page : null;
  const portalHref = session
    ? session.isAdmin
      ? '#portal/admin'
      : session.staffRole?.role === 'production_house'
        ? '#portal/production'
        : session.staffRole
          ? '#portal/staff'
          : '#portal/artist'
    : '#login';

  const enabledSocials = [
    settings.socialInstagramEnabled && settings.socialInstagram
      ? { label: 'Instagram', href: settings.socialInstagram }
      : null,
    settings.socialFacebookEnabled && settings.socialFacebook
      ? { label: 'Facebook', href: settings.socialFacebook }
      : null,
    settings.socialYoutubeEnabled && settings.socialYoutube
      ? { label: 'YouTube', href: settings.socialYoutube }
      : null,
    settings.socialTiktokEnabled && settings.socialTiktok
      ? { label: 'TikTok', href: settings.socialTiktok }
      : null,
    settings.socialLinkedinEnabled && settings.socialLinkedin
      ? { label: 'LinkedIn', href: settings.socialLinkedin }
      : null,
  ].filter((x): x is { label: string; href: string } => Boolean(x));

  return (
    <div className="min-h-screen flex flex-col bg-[#070709] bkta-spotlight bkta-filmgrain text-[#F7F3E8] pb-24 md:pb-0">
      {/* Luxury Obsidian Smoked-Glass 3-zone Header */}
      <header className="no-print sticky top-0 z-30 bg-[#0B0B0F]/88 backdrop-blur-xl border-b border-[#D4AF37]/25">
        <div className="max-w-6xl mx-auto px-4 sm:px-5 h-14 md:h-16 flex items-center justify-between gap-2 sm:gap-4">
          <button
            type="button"
            onClick={() => navigate('#home')}
            className="flex items-center gap-2.5 shrink-0 cursor-pointer min-h-[44px]"
            aria-label={`${settings.shortName || 'BKTA'} Home`}
          >
            <img src="/bkta-logo.png" alt={settings.agencyName} className="h-8 sm:h-10 w-auto" />
          </button>

          <nav className="hidden md:flex items-center gap-4 lg:gap-5 text-sm font-medium shrink-0">
            {(
              [
                ['home', copy.nav.home],
                ['services', copy.nav.services],
                ['casting', copy.nav.casting],
                ['production', copy.nav.production],
                ['updates', copy.nav.updates],
              ] as const
            ).map(([slug, label]) => (
              <button
                key={slug}
                type="button"
                onClick={() => navigate(`#${slug}`)}
                className={`whitespace-nowrap py-1 border-b-2 transition-colors cursor-pointer ${
                  currentPublicPage === slug
                    ? 'border-[#D4AF37] text-[#F3E5AB]'
                    : 'border-transparent text-[#F7F3E8]/85 hover:text-[#F3E5AB]'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setMobileAppOpen(true)}
              title="Download BKTA Mobile App"
              className="hidden sm:inline-flex items-center justify-center gap-1.5 border border-[#D4AF37]/40 bg-[#111116]/80 text-[#F3E5AB] px-2.5 min-h-[38px] md:min-h-[36px] text-xs whitespace-nowrap cursor-pointer hover:border-[#D4AF37] transition-colors"
            >
              <Smartphone className="w-3.5 h-3.5 text-[#D4AF37]" />
              Get App
            </button>
            <button
              type="button"
              onClick={() => setLang(lang === 'en' ? 'ur' : 'en')}
              title="Switch English / Urdu"
              className="inline-flex items-center justify-center gap-1.5 border border-[#D4AF37]/30 bg-[#111116]/80 text-[#A8A6B3] px-2.5 min-h-[38px] md:min-h-[36px] text-xs whitespace-nowrap cursor-pointer hover:border-[#D4AF37] hover:text-[#F3E5AB] transition-colors"
            >
              <Languages className="w-3.5 h-3.5" />
              {lang === 'en' ? 'اردو' : 'EN'}
            </button>
            {session ? (
              <>
                <button
                  type="button"
                  onClick={() => navigate(portalHref)}
                  className="bkta-gold-gradient font-bold px-3 sm:px-4 min-h-[38px] md:min-h-[36px] text-xs whitespace-nowrap cursor-pointer hover:brightness-110 transition-all"
                >
                  My Portal
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    setAppRatingModalMode(null);
                    setHasRatedApp(null);
                    setSession(null);
                    await signOutUser();
                    navigate('#home');
                  }}
                  title="Sign Out"
                  aria-label="Sign Out"
                  className="border border-[#D4AF37]/30 bg-[#111116]/80 min-h-[38px] min-w-[38px] md:min-h-[36px] md:min-w-[36px] inline-flex items-center justify-center text-[#A8A6B3] hover:text-[#F7F3E8] hover:border-[#D4AF37] cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => navigate('#login')}
                className="bkta-gold-gradient font-bold px-3 sm:px-4 min-h-[38px] md:min-h-[36px] text-xs whitespace-nowrap cursor-pointer hover:brightness-110 transition-all"
              >
                {copy.nav.login}
              </button>
            )}
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileMenuOpen}
              className="md:hidden border border-[#D4AF37]/30 bg-[#111116]/80 min-h-[40px] min-w-[40px] inline-flex items-center justify-center text-[#F3E5AB] hover:border-[#D4AF37] cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile slide-down navigation drawer */}
        {mobileMenuOpen && (
          <div className="md:hidden border-t border-[#D4AF37]/25 bg-[#0B0B0F]/95 backdrop-blur-xl px-4 py-4 space-y-3 max-h-[75vh] overflow-y-auto">
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ['#home', copy.nav.home],
                  ['#about', copy.footer.about],
                  ['#services', copy.nav.services],
                  ['#casting', copy.nav.casting],
                  ['#production', copy.nav.production],
                  ['#updates', copy.nav.updates],
                  ['#faq', copy.footer.faq],
                  ['#register', copy.nav.register],
                  ['#contact', copy.footer.contact],
                  ['#login', copy.nav.login],
                ] as const
              ).map(([targetHash, label]) => {
                const resolvedHash =
                  route.kind === 'public'
                    ? `#${route.page}`
                    : route.kind === 'register'
                      ? '#register'
                      : route.kind === 'login'
                        ? '#login'
                        : route.kind === 'directory'
                          ? '#directory'
                          : '';
                const isActive = resolvedHash === targetHash;
                return (
                  <button
                    key={targetHash}
                    type="button"
                    onClick={() => navigate(targetHash)}
                    className={`min-h-[44px] px-3 py-2 text-left text-xs font-semibold border transition-colors cursor-pointer ${
                      isActive
                        ? 'bkta-gold-gradient border-[#D4AF37]'
                        : 'bg-[#111116] text-[#F7F3E8] border-[#D4AF37]/25 hover:border-[#D4AF37]'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setMobileAppOpen(true);
                }}
                className="min-h-[44px] px-3 py-2 text-left text-xs font-semibold border bg-[#111116] text-[#F3E5AB] border-[#D4AF37]/40 hover:border-[#D4AF37] cursor-pointer inline-flex items-center gap-1.5"
              >
                <Smartphone className="w-3.5 h-3.5 text-[#D4AF37]" />
                Download Mobile App
              </button>
            </div>
          </div>
        )}
      </header>

      {/* Google Maps Quota / Billing Alert Banner (Tier 1 Case A) */}
      {gmpQuotaWarning && (
        <div
          role="alert"
          className="no-print bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm flex items-center justify-center gap-3"
        >
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
          <button
            type="button"
            onClick={() => setGmpQuotaWarning(null)}
            className="px-2 py-0.5 border border-amber-400/60 text-amber-950 hover:bg-amber-100 text-xs cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1">
        {route.kind === 'public' && (
          <ShowcasePages
            route={route.page}
            lang={lang}
            onNavigate={navigate}
            onOpenMobileApp={() => setMobileAppOpen(true)}
            prefillRoleSummary={requestedArtistNote}
          />
        )}

        <Suspense
          fallback={
            <div className="max-w-4xl mx-auto px-5 py-16 text-sm text-[#A8A6B3]">
              Loading BKTA studio workspace...
            </div>
          }
        >
          {route.kind === 'register' && (
            <ArtistRegistration
              lang={lang}
              isSuperAdmin={Boolean(session?.isSuperAdmin)}
              onRegistered={() => navigate('#portal/artist')}
            />
          )}

          {route.kind === 'directory' && !authReady && (
            <div className="max-w-4xl mx-auto px-5 py-16 text-sm text-[#A8A6B3]">
              Verifying Production House clearance...
            </div>
          )}

          {route.kind === 'directory' &&
            authReady &&
            !(
              session &&
              (session.isAdmin || (session.staffRole && session.staffRole.active))
            ) && (
              <div className="max-w-5xl mx-auto px-4 sm:px-5 pt-6">
                <div className="bkta-glass border border-[#D4AF37]/50 p-4 text-xs text-[#F3E5AB]">
                  The BKTA Casting Directory is strictly private for approved Production Houses &amp;
                  Agency Team Members. Sign in and complete Production House onboarding to access
                  verified portfolios.
                </div>
                <PortalLoginGate
                  initialTarget="production"
                  session={session}
                  onSessionResolved={(ctx) => setSession(ctx)}
                  onEnterPortal={(target) => navigate(`#portal/${target}`)}
                  onNavigateRegister={() => navigate('#register')}
                />
              </div>
            )}

          {route.kind === 'directory' &&
            authReady &&
            session &&
            (session.isAdmin || (session.staffRole && session.staffRole.active)) && (
              <CastingDirectory
                productionUserUid={session.user.uid}
                productionCompanyName={session.staffRole?.displayName || session.user.email || ''}
                onRequestArtist={(showcase) => {
                  setRequestedArtistNote(
                    `Requesting Artist Showcase: ${showcase.fullName} (${showcase.artistCode}, ${showcase.city})`
                  );
                  navigate('#portal/production');
                }}
              />
            )}

          {route.kind === 'verify' && <VerifyIdPage initialCode={route.code} />}

          {route.kind === 'login' && (
            <PortalLoginGate
              initialTarget={route.target}
              session={session}
              onSessionResolved={(ctx) => setSession(ctx)}
              onEnterPortal={(target) => navigate(`#portal/${target}`)}
              onNavigateRegister={() => navigate('#register')}
            />
          )}

          {route.kind === 'portal' && !authReady && (
            <div className="max-w-4xl mx-auto px-5 py-16 text-sm text-[#A8A6B3]">
              Connecting to BKTA Live Sync...
            </div>
          )}

          {route.kind === 'portal' && authReady && !session && (
            <PortalLoginGate
              initialTarget={route.target}
              session={null}
              onSessionResolved={(ctx) => setSession(ctx)}
              onEnterPortal={(target) => navigate(`#portal/${target}`)}
              onNavigateRegister={() => navigate('#register')}
            />
          )}

          {route.kind === 'portal' && authReady && session && (
            <>
              {route.target === 'artist' && (
                <ArtistPortal
                  user={session.user}
                  initialProfile={session.artistProfile}
                  isAdmin={session.isAdmin}
                  onNavigateRegister={() => navigate('#register')}
                  onNavigatePortal={(hash) => navigate(hash)}
                  onAppRated={() => setHasRatedApp(true)}
                />
              )}
              {(route.target === 'admin' || route.target === 'staff') && (() => {
                const hasAdminAccess = session.isAdmin;
                const hasStaffAccess =
                  session.isAdmin ||
                  Boolean(
                    session.staffRole &&
                      session.staffRole.active &&
                      session.staffRole.role !== 'production_house'
                  );
                const allowed =
                  route.target === 'admin' ? hasAdminAccess : hasStaffAccess;
                if (!allowed) {
                  return (
                    <PortalLoginGate
                      initialTarget={route.target}
                      session={session}
                      accessDeniedMessage={
                        route.target === 'admin'
                          ? `Signed in as ${session.user.email}, which does not have Executive Owner or Super Admin clearance. Switch to an authorized account or share your UID (${session.user.uid}) with Super Admin ${settings.superAdminName}.`
                          : `Signed in as ${session.user.email}, which does not have an active Staff Role. Ask Super Admin ${settings.superAdminName} to assign your UID (${session.user.uid}) in Staff Roles.`
                      }
                      onSessionResolved={(ctx) => setSession(ctx)}
                      onEnterPortal={(target) => navigate(`#portal/${target}`)}
                      onNavigateRegister={() => navigate('#register')}
                    />
                  );
                }
                return (
                  <AdminStaffPortal
                    user={session.user}
                    isSuperAdmin={session.isSuperAdmin}
                    isOwner={session.isOwner}
                    isAdmin={session.isAdmin}
                    staffRole={session.staffRole}
                  />
                );
              })()}
              {route.target === 'production' && (
                <ProductionPortal
                  user={session.user}
                  onNavigateBrief={(showcase) => {
                    if (showcase) {
                      setRequestedArtistNote(
                        `Requesting Artist Showcase: ${showcase.fullName} (${showcase.artistCode}, ${showcase.city})`
                      );
                    }
                    navigate('#production');
                  }}
                />
              )}
            </>
          )}
        </Suspense>
      </main>

      {/* Editorial Obsidian Footer */}
      <footer className="no-print border-t border-[#D4AF37]/20 bg-[#0B0B0F]/85 py-8 px-4 sm:px-5 text-center text-xs text-[#A8A6B3]">
        <div className="max-w-4xl mx-auto space-y-3">
          <nav
            aria-label="Footer Links"
            className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1.5 text-xs"
          >
            <button
              type="button"
              onClick={() => navigate('#about')}
              className="hover:text-[#F3E5AB] cursor-pointer py-1 transition-colors"
            >
              {copy.footer.about}
            </button>
            <span aria-hidden="true" className="text-[#D4AF37]/50 select-none">-</span>
            <button
              type="button"
              onClick={() => navigate('#refund')}
              className="hover:text-[#F3E5AB] cursor-pointer py-1 transition-colors"
            >
              {copy.footer.refund}
            </button>
            <span aria-hidden="true" className="text-[#D4AF37]/50 select-none">-</span>
            <button
              type="button"
              onClick={() => navigate('#faq')}
              className="hover:text-[#F3E5AB] cursor-pointer py-1 transition-colors"
            >
              {copy.footer.faq}
            </button>
            <span aria-hidden="true" className="text-[#D4AF37]/50 select-none">-</span>
            <button
              type="button"
              onClick={() => navigate('#terms')}
              className="hover:text-[#F3E5AB] cursor-pointer py-1 transition-colors"
            >
              {copy.footer.terms}
            </button>
            <span aria-hidden="true" className="text-[#D4AF37]/50 select-none">-</span>
            <button
              type="button"
              onClick={() => navigate('#contact')}
              className="hover:text-[#F3E5AB] cursor-pointer py-1 transition-colors"
            >
              {copy.footer.contact}
            </button>
          </nav>

          <div className="font-mono text-[#D4AF37] text-xs">
            NTN No: {settings.ntn}
          </div>

          {enabledSocials.length > 0 && (
            <div className="flex flex-wrap items-center justify-center gap-4 pt-2 border-t border-[#D4AF37]/15">
              {enabledSocials.map((item) => (
                <a
                  key={item.label}
                  href={item.href}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[11px] font-semibold uppercase tracking-wider text-[#F3E5AB] hover:text-[#D4AF37] transition-colors"
                >
                  {item.label}
                </a>
              ))}
            </div>
          )}

          <p className="text-[#A8A6B3] pt-0.5">
            {settings.footerCopyright || copy.footer.copyright}
          </p>
        </div>
      </footer>

      {/* Persistent Floating WhatsApp Support Button (Clean CTA without phone digits) */}
      <a
        href={buildWhatsAppUrl('Hello BKTA Support Desk, I would like assistance.')}
        target="_blank"
        rel="noreferrer"
        onClick={() => void trackTrafficEvent('whatsapp_click', { pageHash: window.location.hash })}
        aria-label="WhatsApp Support"
        className="no-print fixed bottom-20 right-4 md:bottom-6 md:right-6 z-40 inline-flex items-center gap-2 border border-emerald-500/70 bg-[#0B0B0F]/95 px-3.5 py-2.5 text-xs font-bold text-emerald-400 shadow-[0_12px_32px_rgba(0,0,0,0.85)] hover:border-emerald-400 hover:bg-emerald-950/80 transition-colors whitespace-nowrap"
      >
        <MessageCircle className="w-4 h-4 shrink-0 text-emerald-400" />
        <span>WhatsApp Support</span>
      </a>

      <MobileAppDownloadModal
        open={mobileAppOpen}
        onClose={() => setMobileAppOpen(false)}
        onRated={() => setHasRatedApp(true)}
      />

      <OfflineIndicator />

      <AppRatingModal
        open={Boolean(session && appRatingModalMode && hasRatedApp === false)}
        mode={appRatingModalMode || 'weekly'}
        artistCode={session?.artistProfile?.artistCode}
        artistName={session?.artistProfile?.fullName || session?.user.displayName || ''}
        onClose={() => setAppRatingModalMode(null)}
        onRated={() => setHasRatedApp(true)}
        onCompletedAndContinue={() => {
          setAppRatingModalMode(null);
          void signOutUser();
          setHasRatedApp(null);
          navigate('#home');
        }}
      />

      {/* Sleek Floating Smoked-Glass Mobile / Android Bottom Dock */}
      <nav
        aria-label="Mobile Floating Dock"
        className="no-print md:hidden fixed bottom-3 left-3 right-3 z-40 h-15 rounded-2xl bg-[#111116]/90 backdrop-blur-xl border border-[#D4AF37]/35 shadow-[0_14px_38px_rgba(0,0,0,0.85)] grid grid-cols-5 items-center px-1.5"
      >
        {(
          [
            {
              key: 'home',
              label: copy.nav.home,
              icon: Home,
              active: currentPublicPage === 'home',
              onClick: () => navigate('#home'),
            },
            {
              key: 'casting',
              label: copy.nav.casting,
              icon: Clapperboard,
              active: currentPublicPage === 'casting',
              onClick: () => navigate('#casting'),
            },
            {
              key: 'register',
              label: lang === 'en' ? 'Register' : 'رجسٹریشن',
              icon: UserPlus,
              active: route.kind === 'register',
              onClick: () => navigate('#register'),
            },
            {
              key: 'app',
              label: lang === 'en' ? 'Get App' : 'ایپ',
              icon: Smartphone,
              active: mobileAppOpen,
              onClick: () => setMobileAppOpen(true),
            },
            {
              key: 'portal',
              label: session ? (lang === 'en' ? 'Portal' : 'پورٹل') : lang === 'en' ? 'Login' : 'لاگ ان',
              icon: UserCheck,
              active: route.kind === 'portal' || route.kind === 'login',
              onClick: () => navigate(portalHref),
            },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.key}
              type="button"
              onClick={item.onClick}
              className={`h-11 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold cursor-pointer transition-all ${
                item.active
                  ? 'bg-[#D4AF37]/18 text-[#F3E5AB] border border-[#D4AF37]/40'
                  : 'text-[#A8A6B3] hover:text-[#F7F3E8]'
              }`}
            >
              <Icon className={`w-4 h-4 ${item.active ? 'text-[#D4AF37]' : ''}`} />
              <span className="truncate max-w-full px-0.5">{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <CompanySettingsProvider>
        <BktaShell />
      </CompanySettingsProvider>
    </ErrorBoundary>
  );
}
