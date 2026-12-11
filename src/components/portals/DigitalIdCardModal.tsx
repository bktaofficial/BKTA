import { useEffect, useMemo, useRef, useState } from 'react';
import { QRCodeCanvas, QRCodeSVG } from 'qrcode.react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  MapPin,
  Phone,
  Printer,
  ShieldCheck,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import { useCompanySettings } from '../../context/CompanySettingsContext';
import { getPublicShareOrigin } from '../../utils/publicAppUrl';
import {
  type ArtistPIIRecord,
  type ArtistProfile,
  type PublicVerificationRecord,
} from '../../types/bkta';

interface DigitalIdCardModalProps {
  open: boolean;
  artist: ArtistProfile;
  pii: ArtistPIIRecord | null;
  publicVerif: PublicVerificationRecord | null;
  onClose: () => void;
}

type CardFinish = 'ivory' | 'navy';

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'BK';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function loadSafeImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!src) {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export function DigitalIdCardModal({
  open,
  artist,
  pii,
  publicVerif,
  onClose,
}: DigitalIdCardModalProps) {
  const { settings } = useCompanySettings();
  const [finish, setFinish] = useState<CardFinish>('ivory');
  const [includeBackOnPrint, setIncludeBackOnPrint] = useState(true);
  const [copiedLink, setCopiedLink] = useState(false);
  const [downloadingCard, setDownloadingCard] = useState(false);
  const [photoError, setPhotoError] = useState(false);
  const qrCanvasRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setPhotoError(false);
  }, [artist.photoUrl, open]);

  const verifyUrl = useMemo(() => {
    const cleanCode = encodeURIComponent(artist.artistCode.trim());
    return `${getPublicShareOrigin()}/#verify/${cleanCode}`;
  }, [artist.artistCode]);

  const issuedOn = useMemo(() => {
    const d = new Date();
    return d.toLocaleDateString('en-PK', {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
    });
  }, []);

  if (!open) return null;

  const isIvory = finish === 'ivory';
  const categoriesLine =
    artist.categories.length > 0 ? artist.categories.join(' · ') : 'Talent Roster';

  async function handleCopyVerifyLink() {
    try {
      await navigator.clipboard.writeText(verifyUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      // Clipboard blocked in restricted iframe
    }
  }

  function handleDownloadQrOnly() {
    const srcCanvas = qrCanvasRef.current?.querySelector('canvas');
    if (!srcCanvas) return;
    const out = document.createElement('canvas');
    const pad = 40;
    const footerH = 72;
    out.width = srcCanvas.width + pad * 2;
    out.height = srcCanvas.height + pad * 2 + footerH;
    const ctx = out.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.strokeStyle = '#D4AF37';
    ctx.lineWidth = 4;
    ctx.strokeRect(8, 8, out.width - 16, out.height - 16);

    ctx.drawImage(srcCanvas, pad, pad);

    ctx.fillStyle = '#070709';
    ctx.textAlign = 'center';
    ctx.font = 'bold 18px monospace';
    ctx.fillText(artist.artistCode, out.width / 2, srcCanvas.height + pad + 32);

    ctx.fillStyle = '#475569';
    ctx.font = '12px sans-serif';
    ctx.fillText('BKTA Official Profile Verification QR', out.width / 2, srcCanvas.height + pad + 56);

    const link = document.createElement('a');
    link.download = `BKTA-QR-${artist.artistCode}.png`;
    link.href = out.toDataURL('image/png');
    link.click();
  }

  async function handleDownloadDigitalIdPng() {
    const srcQrCanvas = qrCanvasRef.current?.querySelector('canvas');
    if (!srcQrCanvas) return;

    setDownloadingCard(true);
    try {
      const [logoImg, photoImg] = await Promise.all([
        loadSafeImage('/bkta-logo.png'),
        artist.photoUrl ? loadSafeImage(artist.photoUrl) : Promise.resolve(null),
      ]);

      // Standard CNIC proportions: 1012 x 638 px
      const cardW = 1012;
      const cardH = 638;
      const canvas = document.createElement('canvas');
      canvas.width = cardW;
      canvas.height = cardH;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const bgColor = isIvory ? '#fcfaf4' : '#0B0B0F';
      const headerBg = '#111116';
      const footerBg = isIvory ? '#EFE8D5' : '#0E0E13';
      const textPrimary = isIvory ? '#070709' : '#F7F3E8';
      const textSecondary = isIvory ? '#475569' : '#A8A6B3';
      const accentGold = isIvory ? '#8c6614' : '#F3E5AB';

      ctx.fillStyle = bgColor;
      ctx.fillRect(0, 0, cardW, cardH);

      ctx.strokeStyle = '#D4AF37';
      ctx.lineWidth = 8;
      ctx.strokeRect(10, 10, cardW - 20, cardH - 20);

      // Top Header Bar
      ctx.fillStyle = headerBg;
      ctx.fillRect(14, 14, cardW - 28, 92);
      ctx.fillStyle = '#D4AF37';
      ctx.fillRect(14, 106, cardW - 28, 3);

      let titleStartX = 36;
      if (logoImg) {
        const aspect = logoImg.width / Math.max(1, logoImg.height);
        const targetH = 54;
        const targetW = Math.min(180, targetH * aspect);
        ctx.drawImage(logoImg, 36, 33, targetW, targetH);
        titleStartX = 36 + targetW + 18;
      }

      ctx.textAlign = 'left';
      ctx.fillStyle = '#D4AF37';
      ctx.font = 'bold 18px sans-serif';
      ctx.fillText('OFFICIAL ARTIST ID', titleStartX, 66);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#F7F3E8';
      ctx.font = 'bold 28px monospace';
      ctx.fillText(artist.artistCode, cardW - 36, 68);

      // Left Portrait Frame ONLY (No Verified box underneath)
      const photoX = 36;
      const photoY = 132;
      const photoW = 228;
      const photoH = 382;

      ctx.save();
      drawRoundedRect(ctx, photoX, photoY, photoW, photoH, 2);
      ctx.clip();
      if (photoImg) {
        const scale = Math.max(photoW / photoImg.width, photoH / photoImg.height);
        const drawW = photoImg.width * scale;
        const drawH = photoImg.height * scale;
        ctx.drawImage(
          photoImg,
          photoX + (photoW - drawW) / 2,
          photoY + (photoH - drawH) / 2,
          drawW,
          drawH
        );
      } else {
        ctx.fillStyle = isIvory ? '#e2e8f0' : '#181820';
        ctx.fillRect(photoX, photoY, photoW, photoH);
        ctx.fillStyle = isIvory ? '#070709' : '#F3E5AB';
        ctx.textAlign = 'center';
        ctx.font = 'bold 64px Georgia, serif';
        ctx.fillText(getInitials(artist.fullName), photoX + photoW / 2, photoY + photoH / 2 + 22);
      }
      ctx.restore();

      ctx.strokeStyle = '#D4AF37';
      ctx.lineWidth = 3;
      ctx.strokeRect(photoX, photoY, photoW, photoH);

      // Right Content Area
      const infoX = 292;
      const isCardVerified = artist.verificationStatus === 'verified';

      // Top metadata row: Shield+VERIFIED (left) + STANDING ★ score (right)
      ctx.textAlign = 'left';
      ctx.strokeStyle = isCardVerified ? (isIvory ? '#059669' : '#D1D5DB') : '#fbbf24';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(infoX + 4, 149);
      ctx.lineTo(infoX + 10, 155);
      ctx.lineTo(infoX + 20, 143);
      ctx.stroke();

      ctx.fillStyle = isCardVerified ? (isIvory ? '#059669' : '#F7F3E8') : '#fbbf24';
      ctx.font = 'bold 17px sans-serif';
      ctx.fillText(isCardVerified ? 'VERIFIED' : 'PENDING', infoX + 28, 156);

      ctx.textAlign = 'right';
      ctx.fillStyle = textSecondary;
      ctx.font = '600 13px sans-serif';
      ctx.fillText('STANDING', cardW - 36, 146);

      ctx.fillStyle = accentGold;
      ctx.font = 'bold 19px monospace';
      ctx.fillText(
        `★ ${artist.rating >= 4 ? artist.rating.toFixed(1) : '5.0'} · ${artist.shootsCompleted} Shoots`,
        cardW - 36,
        172
      );

      // QR Code on Right aligned beside Category / Name / CNIC (NO Barcode)
      const qrBoxSize = 156;
      const qrX = cardW - qrBoxSize - 36;
      const qrY = 228;

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(qrX, qrY, qrBoxSize, qrBoxSize);
      ctx.strokeStyle = '#D4AF37';
      ctx.lineWidth = 3;
      ctx.strokeRect(qrX, qrY, qrBoxSize, qrBoxSize);
      ctx.drawImage(srcQrCanvas, qrX + 10, qrY + 10, qrBoxSize - 20, qrBoxSize - 20);

      // Middle Identity Details beside QR
      ctx.textAlign = 'left';
      ctx.fillStyle = accentGold;
      ctx.font = 'bold 16px sans-serif';
      ctx.fillText(categoriesLine.toUpperCase().slice(0, 32), infoX, 230);

      ctx.fillStyle = textPrimary;
      ctx.font = 'bold 38px Georgia, serif';
      const displayName =
        artist.fullName.length > 18
          ? `${artist.fullName.slice(0, 17).toUpperCase()}…`
          : artist.fullName.toUpperCase();
      ctx.fillText(displayName, infoX, 276);

      ctx.fillStyle = textSecondary;
      ctx.font = '600 19px sans-serif';
      ctx.fillText(
        `${artist.experienceTier} · ${artist.growthTier} · ${artist.dialogueType}`,
        infoX,
        310
      );

      ctx.fillStyle = textSecondary;
      ctx.font = '600 16px sans-serif';
      ctx.fillText('CNIC:', infoX, 352);
      ctx.fillStyle = textPrimary;
      ctx.font = 'bold 20px monospace';
      ctx.fillText(pii?.maskedCnic || 'Verified on Registry', infoX + 58, 352);

      ctx.fillStyle = textSecondary;
      ctx.font = '600 13px sans-serif';
      ctx.fillText('CITY / PROFILE', infoX, 412);
      ctx.fillStyle = textPrimary;
      ctx.font = 'bold 20px sans-serif';
      ctx.fillText(`${artist.city} · ${artist.age}y · ${artist.gender}`, infoX, 442);

      // Bottom Footer Strip: 2-line wrapped Office Address (left) & Official Phone Number (right)
      ctx.fillStyle = footerBg;
      ctx.fillRect(14, cardH - 96, cardW - 28, 82);
      ctx.fillStyle = '#D4AF37';
      ctx.fillRect(14, cardH - 96, cardW - 28, 2);

      ctx.textAlign = 'left';
      ctx.fillStyle = textPrimary;
      ctx.font = '600 15px sans-serif';
      const addressWords = settings.headOfficeAddress.split(/\s+/);
      let line1 = '';
      let line2 = '';
      for (const word of addressWords) {
        if ((line1 + ' ' + word).trim().length <= 64 && !line2) {
          line1 = (line1 + ' ' + word).trim();
        } else {
          line2 = (line2 + ' ' + word).trim();
        }
      }
      ctx.fillText(line1, 56, cardH - 60);
      if (line2) {
        ctx.fillText(line2, 56, cardH - 36);
      }

      ctx.textAlign = 'right';
      ctx.fillStyle = textPrimary;
      ctx.font = 'bold 20px monospace';
      ctx.fillText(settings.phoneDisplay, cardW - 36, cardH - 42);

      const link = document.createElement('a');
      link.download = `BKTA-Artist-ID-${artist.artistCode}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
    } finally {
      setDownloadingCard(false);
    }
  }

  const cardShellClass = isIvory
    ? 'bg-[#fcfaf4] text-[#070709] border-2 border-[#D4AF37]'
    : 'bg-[#0B0B0F] text-[#F7F3E8] border-2 border-[#D4AF37]';

  const labelTone = isIvory ? 'text-slate-600' : 'text-[#A8A6B3]';
  const valueTone = isIvory ? 'text-[#070709]' : 'text-[#F7F3E8]';
  const goldTone = isIvory ? 'text-[#8c6614]' : 'text-[#F3E5AB]';
  const dividerTone = isIvory ? 'border-slate-300' : 'border-[#D4AF37]/40';
  const footerTone = isIvory ? 'bg-[#efe8d5] text-[#070709]' : 'bg-[#0E0E13] text-[#F7F3E8]';

  return (
    <div
      className="fixed inset-0 z-50 bg-[#070709]/92 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto print:static print:inset-auto print:bg-white print:p-0 print:block"
      role="dialog"
      aria-modal="true"
      aria-labelledby="digital-id-modal-title"
    >
      {/* Hidden high-res QR canvas source for crisp PNG exports */}
      <div ref={qrCanvasRef} className="sr-only" aria-hidden="true">
        <QRCodeCanvas value={verifyUrl} size={320} level="H" includeMargin={false} />
      </div>

      <div className="max-w-4xl w-full max-h-[94vh] overflow-y-auto bg-[#0B0B0F] border border-[#D4AF37] p-4 sm:p-6 space-y-5 relative print:max-w-none print:max-h-none print:overflow-visible print:bg-white print:border-0 print:p-0">
        {/* Studio Toolbar (hidden on print) */}
        <div className="no-print flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#D4AF37]/25 pb-4 pr-10">
          <div>
            <p className="text-[11px] uppercase tracking-[0.2em] text-[#D4AF37] font-semibold">
              Verified Artist Credential Studio
            </p>
            <h3 id="digital-id-modal-title" className="font-display text-2xl sm:text-3xl font-bold text-[#F3E5AB]">
              Printable Digital Artist ID Card
            </h3>
            <p className="text-xs text-[#A8A6B3] mt-0.5">
              Official pocket ID dimensions with upper QR verification ({artist.artistCode}) and head office contact footer.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Digital ID Card Studio"
            className="absolute right-3 top-3 min-h-[42px] min-w-[42px] inline-flex items-center justify-center border border-[#D4AF37]/30 text-[#A8A6B3] hover:text-[#F7F3E8] hover:border-[#D4AF37] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Controls Bar (hidden on print) */}
        <div className="no-print flex flex-wrap items-center justify-between gap-3 bg-[#111116] border border-[#D4AF37]/25 p-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-[#A8A6B3] mr-1">Card Finish:</span>
            <button
              type="button"
              onClick={() => setFinish('ivory')}
              className={`min-h-[36px] px-3 py-1.5 text-xs font-semibold border cursor-pointer transition-colors whitespace-nowrap ${
                finish === 'ivory'
                  ? 'bkta-gold-gradient border-[#D4AF37]'
                  : 'bg-[#070709] text-[#F7F3E8] border-[#D4AF37]/25 hover:border-[#D4AF37]'
              }`}
            >
              Ivory Press (Print-Ready)
            </button>
            <button
              type="button"
              onClick={() => setFinish('navy')}
              className={`min-h-[36px] px-3 py-1.5 text-xs font-semibold border cursor-pointer transition-colors whitespace-nowrap ${
                finish === 'navy'
                  ? 'bkta-gold-gradient border-[#D4AF37]'
                  : 'bg-[#070709] text-[#F7F3E8] border-[#D4AF37]/25 hover:border-[#D4AF37]'
              }`}
            >
              Obsidian Noir (Digital)
            </button>
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-[#f4efe3] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={includeBackOnPrint}
              onChange={(e) => setIncludeBackOnPrint(e.target.checked)}
              className="accent-[#D4AF37] w-4 h-4"
            />
            Include Back Side (Attestation &amp; Office Contact)
          </label>
        </div>

        {/* Printable ID Sheet */}
        <div id="bkta-printable-id-sheet" className="space-y-5 print:space-y-6">
          <div className="hidden print:flex items-center justify-between border-b border-slate-300 pb-2 text-xs text-slate-700">
            <span className="font-semibold">
              {settings.agencyName} — Official Artist ID Card
            </span>
            <span className="font-mono">
              Code: {artist.artistCode} · Issued: {issuedOn}
            </span>
          </div>

          {/* FRONT SIDE OF DIGITAL ID CARD (NO BARCODE, NO UNDER-PHOTO SEAL) */}
          <article
            className={`${cardShellClass} bkta-cnic-aspect bkta-cnic-print-card max-w-[540px] w-full mx-auto overflow-hidden flex flex-col justify-between print:break-inside-avoid`}
          >
            <div className="bg-[#111116] text-[#F7F3E8] border-b border-[#D4AF37]/70 px-3.5 py-2 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <img src="/bkta-logo.png" alt={settings.shortName || 'BKTA'} className="h-6 sm:h-7 w-auto" />
                <span className="text-[9px] sm:text-[10px] uppercase tracking-[0.2em] text-[#D4AF37] font-semibold truncate">
                  Official Artist ID
                </span>
              </div>
              <div className="font-mono text-xs sm:text-sm font-bold text-[#F7F3E8] tabular-nums shrink-0">
                {artist.artistCode}
              </div>
            </div>

            <div className="flex-1 px-3.5 py-2.5 flex gap-3 items-stretch min-h-0">
              {/* Portrait ONLY — clean gold frame */}
              <div className="w-[24%] max-w-[112px] border border-[#D4AF37] overflow-hidden bg-[#14141b] flex items-center justify-center shrink-0">
                {artist.photoUrl && !photoError ? (
                  <img
                    src={artist.photoUrl}
                    alt={artist.fullName}
                    onError={() => setPhotoError(true)}
                    className="w-full h-full object-cover object-top"
                  />
                ) : (
                  <span className="font-display text-2xl font-bold text-[#F3E5AB]">
                    {getInitials(artist.fullName)}
                  </span>
                )}
              </div>

              {/* Right Details */}
              <div className="flex-1 min-w-0 flex flex-col justify-between py-0.5">
                <div className="flex items-start justify-between gap-2">
                  <span
                    className={`inline-flex items-center gap-1 text-[9px] sm:text-[10px] font-bold uppercase tracking-[0.14em] ${
                      artist.verificationStatus === 'verified'
                        ? isIvory
                          ? 'text-emerald-700'
                          : 'text-[#F7F3E8]'
                        : 'text-amber-300'
                    }`}
                  >
                    <ShieldCheck
                      className={`w-3.5 h-3.5 shrink-0 ${
                        artist.verificationStatus === 'verified'
                          ? isIvory
                            ? 'text-emerald-600'
                            : 'text-emerald-400'
                          : 'text-amber-300'
                      }`}
                    />
                    <span>{artist.verificationStatus === 'verified' ? 'Verified' : 'Pending'}</span>
                  </span>

                  <div className="text-right shrink-0">
                    <div className={`text-[7.5px] uppercase tracking-[0.14em] ${labelTone}`}>
                      Standing
                    </div>
                    <div className={`font-mono text-[10px] sm:text-xs font-bold tabular-nums inline-flex items-center gap-1 ${goldTone}`}>
                      <Star className="w-3 h-3 fill-current shrink-0" />
                      {artist.rating >= 4 ? artist.rating.toFixed(1) : '5.0'} · {artist.shootsCompleted} Shoots
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2.5 min-w-0">
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className={`text-[9px] font-bold uppercase tracking-[0.14em] truncate ${goldTone}`}>
                      {categoriesLine}
                    </div>
                    <h4 className={`font-display text-base sm:text-xl font-bold uppercase leading-tight truncate ${valueTone}`}>
                      {artist.fullName}
                    </h4>
                    <p className={`text-[10px] truncate ${labelTone}`}>
                      {artist.experienceTier} · {artist.growthTier} · {artist.dialogueType}
                    </p>
                    <div className="text-[10px] pt-0.5 truncate">
                      <span className={`text-[8.5px] uppercase tracking-wider mr-1 ${labelTone}`}>
                        CNIC:
                      </span>
                      <span className={`font-mono font-semibold ${valueTone}`}>
                        {pii?.maskedCnic || 'Verified'}
                      </span>
                    </div>
                  </div>

                  {/* Square QR Code on right next to Name/CNIC */}
                  <div className="bg-white p-1 border border-[#D4AF37] shrink-0">
                    <QRCodeSVG value={verifyUrl} size={62} level="H" />
                  </div>
                </div>

                <div className="flex items-end justify-between gap-2 min-w-0">
                  <div className="min-w-0">
                    <div className={`text-[7.5px] uppercase tracking-[0.14em] ${labelTone}`}>
                      City / Profile
                    </div>
                    <div className={`text-[10px] sm:text-[11px] font-semibold truncate ${valueTone}`}>
                      {artist.city} · {artist.age}y · {artist.gender}
                    </div>
                  </div>
                  <div className={`text-[9px] font-mono ${labelTone} shrink-0`}>
                    {publicVerif?.certificateIssued ? 'Cert' : 'ID'} · {issuedOn}
                  </div>
                </div>
              </div>
            </div>

            {/* Bottom Office Address & Official Phone Bar */}
            <div className={`px-3.5 py-1.5 border-t ${dividerTone} flex items-center justify-between gap-2.5 shrink-0 ${footerTone}`}>
              <div className="flex items-start gap-1.5 min-w-0 flex-1">
                <MapPin className="w-3 h-3 text-[#D4AF37] shrink-0 mt-0.5" />
                <span className="text-[8px] sm:text-[9px] leading-tight line-clamp-2">
                  {settings.headOfficeAddress}
                </span>
              </div>
              <div className={`font-mono text-[9.5px] sm:text-[10.5px] font-bold shrink-0 inline-flex items-center gap-1 ${valueTone}`}>
                <Phone className="w-2.5 h-2.5 text-[#D4AF37] shrink-0" />
                {settings.phoneDisplay}
              </div>
            </div>
          </article>

          {/* BACK SIDE OF DIGITAL ID CARD (NO barcode) */}
          {includeBackOnPrint && (
            <article
              className={`${cardShellClass} bkta-cnic-aspect bkta-cnic-print-card max-w-[540px] w-full mx-auto overflow-hidden flex flex-col justify-between print:break-inside-avoid`}
            >
              <div className="h-7 bg-[#070709] border-b-2 border-[#D4AF37] flex items-center justify-between px-3.5 text-[9px] font-mono text-[#F3E5AB] tracking-widest uppercase shrink-0">
                <span>BKTA TALENT REGISTRY CREDENTIAL</span>
                <span>AUTH: {artist.artistCode}</span>
              </div>

              <div className="flex-1 p-3.5 flex flex-col justify-between gap-2 min-h-0 text-[10px]">
                <div className="space-y-1">
                  <div className={`font-semibold uppercase tracking-wider text-[9px] ${goldTone}`}>
                    Authenticity &amp; Production Verification Notice
                  </div>
                  <p className={`leading-snug text-[9.5px] sm:text-[10.5px] ${labelTone}`}>
                    This card certifies that <strong className={valueTone}>{artist.fullName}</strong>{' '}
                    ({artist.artistCode}) is an active verified artist registered with{' '}
                    <strong className={valueTone}>{settings.agencyName}</strong>. Scan the front QR
                    code or visit <span className="font-mono">{settings.websiteDomain}</span> to
                    confirm live registration status and shoot history.
                  </p>
                </div>

                <div className={`grid grid-cols-2 gap-3 pt-2 border-t ${dividerTone}`}>
                  <div>
                    <div className={`text-[8px] uppercase tracking-wider ${labelTone}`}>
                      Authorized Signatory
                    </div>
                    <div className={`font-display text-sm sm:text-base font-bold ${goldTone}`}>
                      {settings.proprietorName}
                    </div>
                    <div className={`text-[9px] ${labelTone}`}>
                      Owner · NTN {settings.ntn}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className={`text-[8px] uppercase tracking-wider ${labelTone}`}>
                      Verify Online
                    </div>
                    <div className={`font-mono text-[9.5px] font-bold ${valueTone}`}>
                      {settings.websiteDomain}/#verify
                    </div>
                    <div className={`text-[9px] ${labelTone}`}>
                      Report misuse immediately
                    </div>
                  </div>
                </div>
              </div>

              <div className={`px-3.5 py-1.5 border-t ${dividerTone} flex items-center justify-between gap-2 shrink-0 ${footerTone}`}>
                <span className="text-[8px] sm:text-[9px] leading-tight line-clamp-2 flex-1">
                  {settings.headOfficeAddress.toLowerCase().startsWith('head office')
                    ? settings.headOfficeAddress
                    : `Head Office: ${settings.headOfficeAddress}`}
                </span>
                <span className={`font-mono text-[9.5px] font-bold shrink-0 ${goldTone}`}>
                  {settings.phoneDisplay}
                </span>
              </div>
            </article>
          )}
        </div>

        {/* Live QR Verification Link + Export Actions (hidden on print) */}
        <div className="no-print border-t border-[#D4AF37]/20 pt-4 space-y-3">
          <div className="bg-[#111116] border border-[#D4AF37]/25 px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <div className="min-w-0">
              <span className="text-[#A8A6B3] mr-2">Live QR Verification URL:</span>
              <span className="font-mono text-[#F3E5AB] break-all">{verifyUrl}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleCopyVerifyLink}
                className="min-h-[36px] inline-flex items-center gap-1.5 border border-[#D4AF37]/25 px-3 py-1 text-xs font-semibold text-[#F7F3E8] hover:border-[#D4AF37] cursor-pointer whitespace-nowrap"
              >
                {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedLink ? 'Copied' : 'Copy Link'}
              </button>
              <a
                href={`#verify/${encodeURIComponent(artist.artistCode)}`}
                onClick={onClose}
                className="min-h-[36px] inline-flex items-center gap-1.5 border border-[#D4AF37]/25 px-3 py-1 text-xs font-semibold text-[#F3E5AB] hover:border-[#D4AF37] whitespace-nowrap"
              >
                <ExternalLink className="w-3.5 h-3.5" /> Open Verify Page
              </a>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-[11px] text-[#A8A6B3] inline-flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
              Print-ready wallet dimensions (front &amp; back).
            </div>
            <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto justify-end">
              <button
                type="button"
                onClick={handleDownloadQrOnly}
                className="min-h-[42px] inline-flex items-center justify-center gap-2 border border-[#D4AF37]/25 bg-[#111116] text-[#F7F3E8] px-4 py-2 text-xs font-semibold hover:border-[#D4AF37] cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5 text-[#D4AF37]" /> Download QR PNG
              </button>
              <button
                type="button"
                disabled={downloadingCard}
                onClick={() => void handleDownloadDigitalIdPng()}
                className="min-h-[42px] inline-flex items-center justify-center gap-2 border border-[#D4AF37] text-[#F3E5AB] px-4 py-2 text-xs font-semibold hover:bg-[#D4AF37]/10 cursor-pointer disabled:opacity-60 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                {downloadingCard ? 'Rendering PNG...' : 'Download ID Card PNG'}
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="min-h-[42px] inline-flex items-center justify-center gap-2 bkta-gold-gradient text-[#070709] font-bold px-5 py-2 text-xs hover:brightness-110 cursor-pointer whitespace-nowrap"
              >
                <Printer className="w-4 h-4" /> Print / Save PDF ID Card
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
