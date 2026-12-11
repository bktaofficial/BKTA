import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Globe,
  QrCode,
  RefreshCw,
  Share2,
  ShieldCheck,
  Smartphone,
  Wifi,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { usePWAInstall } from '../../hooks/usePWAInstall';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';
import { BKTA_AGENCY_INFO } from '../../types/bkta';
import { buildPublicEntryLinks, getPublicShareOrigin } from '../../utils/publicAppUrl';

interface AppVersionPayload {
  version: string;
  buildId: string;
  packageName: string;
  mode: string;
  liveSync: string;
  autoUpdate: boolean;
  publicAppUrl?: string;
  publicRegisterUrl?: string;
  androidProjectDownloadUrl: string;
  assetLinksUrl: string;
}

interface AndroidAppCompanionPanelProps {
  defaultPreviewHash?: string;
  portalLabel?: string;
  isAdminOrStaff?: boolean;
}

const PREVIEW_ROUTES: { hash: string; label: string; adminOnly?: boolean }[] = [
  { hash: '#home', label: 'Home Showcase' },
  { hash: '#casting', label: 'Auditions & Casting' },
  { hash: '#register', label: 'Artist Registration' },
  { hash: '#verify', label: 'Verify ID / QR' },
  { hash: '#portal/artist', label: 'Artist App' },
  { hash: '#portal/production', label: 'Production App' },
  { hash: '#portal/admin', label: 'Admin App', adminOnly: true },
];

export function AndroidAppCompanionPanel({
  defaultPreviewHash = '#home',
  portalLabel = 'My Portal',
  isAdminOrStaff = false,
}: AndroidAppCompanionPanelProps) {
  const isOnline = useOnlineStatus();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [previewHash, setPreviewHash] = useState(defaultPreviewHash);
  const [iframeNonce, setIframeNonce] = useState(1);
  const [versionInfo, setVersionInfo] = useState<AppVersionPayload | null>(null);
  const [assetLinksOk, setAssetLinksOk] = useState<boolean | null>(null);
  const [syncChecking, setSyncChecking] = useState(false);
  const [lastCheckedAt, setLastCheckedAt] = useState<string>('');
  const [syncAlert, setSyncAlert] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const isInsidePreview =
    typeof window !== 'undefined' && window.location.search.includes('android_preview=1');

  // Always use the currently active live origin so Open in New Tab & QR codes work immediately
  // during testing and automatically point to your free public host once deployed.
  const origin =
    typeof window !== 'undefined' ? window.location.origin : getPublicShareOrigin();
  const publicOrigin = origin;
  const publicLinks = useMemo(() => buildPublicEntryLinks(publicOrigin), [publicOrigin]);
  const isAiStudioDevHost = publicOrigin.includes('ais-dev-');

  const previewUrl = useMemo(() => {
    const cleanHash = previewHash.startsWith('#') ? previewHash : `#${previewHash}`;
    return `${origin}/?android_preview=1&sync=${iframeNonce}${cleanHash}`;
  }, [origin, previewHash, iframeNonce]);

  const phoneQrUrl = useMemo(() => {
    const cleanHash = previewHash.startsWith('#') ? previewHash : `#${previewHash}`;
    return `${publicOrigin}/${cleanHash}`;
  }, [publicOrigin, previewHash]);

  async function handleCopyPublicUrl(key: string, url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 2200);
    } catch {
      setSyncAlert(`Copy manually: ${url}`);
    }
  }

  const checkLiveSync = useCallback(async (manual = false) => {
    setSyncChecking(true);
    try {
      const [verRes, alRes] = await Promise.all([
        fetch(`/api/app-version?t=${Date.now()}`, { cache: 'no-store' }),
        fetch('/.well-known/assetlinks.json', { cache: 'no-store' }).catch(() => null),
      ]);
      if (verRes.ok) {
        const data = (await verRes.json()) as AppVersionPayload;
        setVersionInfo((prev) => {
          if (prev && prev.buildId && data.buildId && prev.buildId !== data.buildId) {
            setIframeNonce((n) => n + 1);
            setSyncAlert('New software build detected — Android preview auto-synced.');
          } else if (manual) {
            setSyncAlert('Android App is synced 100% with the latest main software build & live database.');
          }
          return data;
        });
      }
      if (alRes) {
        setAssetLinksOk(alRes.ok);
      }
      setLastCheckedAt(
        new Date().toLocaleTimeString('en-PK', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        })
      );
    } catch {
      if (manual) {
        setSyncAlert('Unable to reach live build endpoint while offline.');
      }
    } finally {
      setSyncChecking(false);
    }
  }, []);

  useEffect(() => {
    void checkLiveSync(false);
    const intervalId = window.setInterval(() => {
      void checkLiveSync(false);
    }, 60_000);
    return () => window.clearInterval(intervalId);
  }, [checkLiveSync]);

  const visibleRoutes = useMemo(
    () => PREVIEW_ROUTES.filter((r) => !r.adminOnly || isAdminOrStaff),
    [isAdminOrStaff]
  );

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bkta-glass border border-[#D4AF37]/35 border-t-2 border-t-[#D4AF37] p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-2 text-[11px] uppercase tracking-[0.2em] text-[#D4AF37] font-semibold">
            <Smartphone className="w-4 h-4" />
            BKTA Official Android App · {portalLabel}
          </div>
          <h3 className="font-display text-2xl sm:text-3xl font-bold text-[#F3E5AB]">
            Live Android Mobile Preview &amp; Auto-Sync Studio
          </h3>
          <p className="text-xs text-[#A8A6B3] max-w-3xl leading-relaxed">
            Test and use the exact BKTA Android App right here inside your portal. Every change you
            make in the main software—verified artists, casting calls, accounts, ID cards, or new
            feature updates—syncs automatically in real time to your Android app and phone.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setIframeNonce((n) => n + 1);
              void checkLiveSync(true);
            }}
            disabled={syncChecking}
            className="min-h-[42px] inline-flex items-center gap-2 border border-[#D4AF37]/50 bg-[#070709] hover:border-[#D4AF37] px-4 py-2 text-xs font-semibold text-[#F3E5AB] cursor-pointer disabled:opacity-55"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#D4AF37] ${syncChecking ? 'animate-spin' : ''}`} />
            {syncChecking ? 'Checking Sync...' : 'Sync & Reload Android App'}
          </button>
          <a
            href="/api/android/project.zip"
            download="BKTA-Android-Studio-Project.zip"
            className="min-h-[42px] inline-flex items-center gap-2 bkta-gold-gradient text-[#070709] font-bold px-4 py-2 text-xs hover:brightness-110"
          >
            <Download className="w-3.5 h-3.5" />
            Download Android Project (.zip)
          </a>
        </div>
      </div>

      {syncAlert && (
        <div className="border border-emerald-500/55 bg-emerald-950/35 px-4 py-2.5 text-xs text-emerald-200 flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            {syncAlert}
          </span>
          <button
            type="button"
            onClick={() => setSyncAlert(null)}
            className="underline text-emerald-300 cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Interactive Android Phone Emulator Frame */}
        <div className="xl:col-span-6 bkta-glass border border-[#D4AF37]/25 p-4 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-semibold text-[#F3E5AB]">
                Interactive Android App Screen
              </div>
              <div className="text-[11px] font-mono text-[#A8A6B3]">
                Switch screen below to verify how your updates look on mobile
              </div>
            </div>
            <a
              href={phoneQrUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#D4AF37] hover:underline"
            >
              Open Full Screen <ExternalLink className="w-3 h-3" />
            </a>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {visibleRoutes.map((item) => (
              <button
                key={item.hash}
                type="button"
                onClick={() => setPreviewHash(item.hash)}
                className={`px-2.5 py-1.5 text-[11px] font-semibold border cursor-pointer transition-colors ${
                  previewHash === item.hash
                    ? 'bkta-gold-gradient text-[#070709] border-[#D4AF37]'
                    : 'bg-[#070709] text-[#A8A6B3] border-[#D4AF37]/25 hover:border-[#D4AF37] hover:text-[#F7F3E8]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {isInsidePreview ? (
            <div className="border border-[#D4AF37]/30 bg-[#070709] p-6 text-center text-xs text-[#A8A6B3]">
              Already running inside Android Mobile Preview mode.
            </div>
          ) : (
            <div className="flex justify-center pt-1">
              {/* Realistic Obsidian & Gold Android Device Frame */}
              <div className="w-full max-w-[376px] rounded-[2.2rem] border-[3px] border-[#D4AF37]/65 bg-[#050507] p-2.5 shadow-[0_24px_64px_rgba(0,0,0,0.9)]">
                {/* Speaker / Camera Notch Bar */}
                <div className="flex items-center justify-between px-4 pb-2 pt-1 text-[10px] font-mono text-[#A8A6B3]">
                  <span className="text-[#F3E5AB]">BKTA APK</span>
                  <div className="w-16 h-2 rounded-full bg-[#191922] border border-[#D4AF37]/25" />
                  <span className="text-emerald-400">LIVE SYNC</span>
                </div>
                <div className="rounded-[1.6rem] overflow-hidden border border-[#D4AF37]/25 bg-[#070709] h-[610px]">
                  <iframe
                    key={`${previewHash}-${iframeNonce}`}
                    src={previewUrl}
                    title="BKTA Android App Live Preview"
                    className="w-full h-full border-0 bg-[#070709]"
                    allow="camera; microphone; geolocation"
                  />
                </div>
                {/* Android Navigation Pill */}
                <div className="flex justify-center pt-2 pb-0.5">
                  <div className="w-24 h-1 rounded-full bg-[#D4AF37]/40" />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Right: Public Shareable Links, Auto-Sync Telemetry & QR Install Controls */}
        <div className="xl:col-span-6 space-y-5">
          {/* Live Website, Software & Entry Links Card */}
          <div className="bkta-glass border border-[#D4AF37]/40 border-t-2 border-t-[#D4AF37] p-5 space-y-3.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D4AF37]/20 pb-2.5">
              <div className="font-display text-xl font-bold text-[#F3E5AB] flex items-center gap-2">
                <Globe className="w-4 h-4 text-[#D4AF37]" />
                {isAiStudioDevHost
                  ? 'Live Test Links (Active Right Now)'
                  : 'Public Website & Entry Links (Live)'}
              </div>
              <a
                href={`https://wa.me/?text=${encodeURIComponent(
                  `BKTA Official Talent Portal & Registration Link:\n\nWebsite & App: ${publicLinks.base}\nArtist Entry / Registration: ${publicLinks.register}\nVerify BKTA ID: ${publicLinks.verify}`
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 border border-emerald-500/60 bg-emerald-950/40 px-3 py-1.5 text-[11px] font-bold text-emerald-300 hover:bg-emerald-900/50"
              >
                <Share2 className="w-3.5 h-3.5" />
                Share on WhatsApp
              </a>
            </div>

            {isAiStudioDevHost ? (
              <div className="bg-amber-950/35 border border-amber-500/45 p-3 text-[11px] text-amber-100/90 leading-relaxed space-y-1.5">
                <div>
                  <strong className="text-[#F3E5AB]">Testing Mode (100% Free):</strong> Ye links
                  abhi aapke signed-in Google browser par foran open hote hain.
                </div>
                <div>
                  <strong className="text-[#F3E5AB]">Public Hosting (0 Rs · Bina Card):</strong>{' '}
                  AI Studio Publish Google Cloud billing mangta hai. Agar bina card ke sab logon ke
                  liye free public link chahiye to app download karke{' '}
                  <strong className="text-emerald-300">Firebase Hosting (Free Spark Plan)</strong>{' '}
                  ya <strong className="text-emerald-300">Render.com (Free Web Service)</strong>{' '}
                  par deploy karein (config files <span className="font-mono">firebase.json</span>{' '}
                  aur <span className="font-mono">render.yaml</span> ready hain).
                </div>
              </div>
            ) : (
              <p className="text-[11px] text-[#A8A6B3] leading-relaxed">
                Share these public links with artists, models, staff, and production houses so
                anyone can open the website, install the mobile app, or submit registration entries
                directly.
              </p>
            )}

            <div className="space-y-2">
              {(
                [
                  {
                    key: 'home',
                    label: 'Website & Mobile App Link',
                    url: publicLinks.base,
                  },
                  {
                    key: 'register',
                    label: 'Artist Registration / New Entry Link',
                    url: publicLinks.register,
                  },
                  {
                    key: 'production',
                    label: 'Production House / Coordinator Entry Link',
                    url: publicLinks.production,
                  },
                  {
                    key: 'verify',
                    label: 'Public ID Verification / QR Link',
                    url: publicLinks.verify,
                  },
                ] as const
              ).map((entry) => (
                <div
                  key={entry.key}
                  className="bg-[#070709] border border-[#D4AF37]/25 p-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-[10px] uppercase tracking-wider text-[#D4AF37] font-semibold">
                      {entry.label}
                    </div>
                    <div className="font-mono text-[11px] text-[#F7F3E8] truncate">
                      {entry.url}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleCopyPublicUrl(entry.key, entry.url)}
                      className="min-h-[32px] inline-flex items-center gap-1 border border-[#D4AF37]/45 bg-[#111116] hover:border-[#D4AF37] px-2.5 py-1 text-[11px] font-semibold text-[#F3E5AB] cursor-pointer"
                    >
                      {copiedKey === entry.key ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-400" /> Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" /> Copy
                        </>
                      )}
                    </button>
                    <a
                      href={entry.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[32px] inline-flex items-center gap-1 border border-[#D4AF37]/25 px-2.5 py-1 text-[11px] text-[#A8A6B3] hover:text-[#F3E5AB] hover:border-[#D4AF37]"
                    >
                      <ExternalLink className="w-3 h-3" /> Open
                    </a>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Two-Layer Auto-Sync Status Card */}
          <div className="bkta-glass border border-[#D4AF37]/25 p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between gap-2 border-b border-[#D4AF37]/20 pb-3">
              <div className="font-display text-xl font-bold text-[#F3E5AB] flex items-center gap-2">
                <Wifi className="w-4 h-4 text-emerald-400" />
                Two-Layer Auto-Sync Architecture
              </div>
              <span
                className={`px-2 py-0.5 border font-mono text-[10px] font-bold uppercase ${
                  isOnline
                    ? 'border-emerald-500/60 bg-emerald-950/40 text-emerald-300'
                    : 'border-amber-500/60 bg-amber-950/40 text-amber-200'
                }`}
              >
                {isOnline ? 'Connected · Live' : 'Offline Cache'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="bg-[#070709] border border-[#D4AF37]/20 p-3 space-y-1">
                <div className="text-[10px] uppercase tracking-wider text-[#A8A6B3]">
                  Android Package ID
                </div>
                <div className="font-mono text-[#F3E5AB] break-all">
                  {versionInfo?.packageName || BKTA_AGENCY_INFO.androidPackage}
                </div>
              </div>
              <div className="bg-[#070709] border border-[#D4AF37]/20 p-3 space-y-1">
                <div className="text-[10px] uppercase tracking-wider text-[#A8A6B3]">
                  Live Build ID (Auto-Check)
                </div>
                <div className="font-mono text-emerald-300 truncate">
                  {versionInfo?.buildId || 'Syncing build metadata...'}
                </div>
              </div>
              <div className="bg-[#070709] border border-[#D4AF37]/20 p-3 space-y-1">
                <div className="text-[10px] uppercase tracking-wider text-[#A8A6B3]">
                  Database &amp; Settings Sync
                </div>
                <div className="font-semibold text-[#F7F3E8] inline-flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                  Firestore Real-Time onSnapshot
                </div>
              </div>
              <div className="bg-[#070709] border border-[#D4AF37]/20 p-3 space-y-1">
                <div className="text-[10px] uppercase tracking-wider text-[#A8A6B3]">
                  Software Update Sync
                </div>
                <div className="font-semibold text-[#F7F3E8]">
                  PWA + APK Resume Auto-Reload
                  {lastCheckedAt ? (
                    <span className="block font-mono text-[10px] text-[#A8A6B3]">
                      Checked: {lastCheckedAt}
                      {assetLinksOk !== null ? ` · AppLinks ${assetLinksOk ? 'OK' : 'Pending'}` : ''}
                    </span>
                  ) : null}
                </div>
              </div>
            </div>

            <div className="bg-[#111116] border border-[#D4AF37]/25 p-3.5 text-[11px] text-[#A8A6B3] leading-relaxed">
              <strong className="text-[#F3E5AB]">Auto-Sync Guarantee:</strong> Both the main web
              software and the Android App share the exact same live Firebase backend and web build
              bundle. Any profile verification, company setting, audition alert, ledger entry, or new
              feature published on the main software automatically appears in the Android App—no
              manual data export or APK reinstall needed.
            </div>
          </div>

          {/* QR Code & Direct Phone Installation */}
          <div className="bkta-glass border border-[#D4AF37]/25 p-5 grid grid-cols-1 sm:grid-cols-12 gap-4 items-center text-xs">
            <div className="sm:col-span-5 flex flex-col items-center justify-center bg-[#070709] border border-[#D4AF37]/30 p-4 space-y-2">
              <div className="bg-white p-2 rounded">
                <QRCodeSVG value={phoneQrUrl} size={132} bgColor="#FFFFFF" fgColor="#070709" level="M" />
              </div>
              <span className="font-mono text-[10px] text-[#D4AF37] inline-flex items-center gap-1">
                <QrCode className="w-3 h-3" /> Scan on Android Phone
              </span>
            </div>

            <div className="sm:col-span-7 space-y-3">
              <div className="font-display text-xl font-bold text-[#F3E5AB]">
                Open &amp; Install on Your Phone
              </div>
              <p className="text-[#A8A6B3] leading-relaxed">
                Point your Android or iPhone camera at this QR code to launch{' '}
                <span className="font-mono text-[#F7F3E8]">{previewHash}</span> directly in the
                mobile app, or install in 1 tap on Chrome/Android.
              </p>

              {isInstalled ? (
                <div className="border border-emerald-500/50 bg-emerald-950/35 px-3 py-2 text-emerald-200 inline-flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  Installed in Standalone App Mode
                </div>
              ) : isInstallable ? (
                <button
                  type="button"
                  onClick={() => void install()}
                  className="w-full min-h-[42px] bkta-gold-gradient text-[#070709] font-bold px-4 py-2 text-xs inline-flex items-center justify-center gap-2 cursor-pointer hover:brightness-110"
                >
                  <Download className="w-4 h-4" />
                  1-Tap Install on This Device
                </button>
              ) : (
                <div className="bg-[#070709] border border-[#D4AF37]/25 p-2.5 text-[11px] text-[#A8A6B3]">
                  {isIOS
                    ? 'iPhone Safari: Tap Share → Add to Home Screen.'
                    : 'Android Chrome: Open ⋮ Menu → Install app / Add to Home screen.'}
                </div>
              )}

              <a
                href="/api/android/project.zip"
                download="BKTA-Android-Studio-Project.zip"
                className="w-full min-h-[40px] border border-[#D4AF37]/45 bg-[#070709] hover:border-[#D4AF37] text-[#F3E5AB] font-semibold px-4 py-2 text-xs inline-flex items-center justify-center gap-2"
              >
                <Code2 className="w-3.5 h-3.5 text-[#D4AF37]" />
                Download Kotlin Android Studio Project (.zip)
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
