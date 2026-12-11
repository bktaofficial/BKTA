import { useEffect, useMemo, useRef, useState } from 'react';
import { QRCodeCanvas, QRCodeSVG } from 'qrcode.react';
import { Download, MapPin, Phone, ShieldCheck, Star } from 'lucide-react';
import { useCompanySettings } from '../../context/CompanySettingsContext';
import { getPublicShareOrigin } from '../../utils/publicAppUrl';

export interface BktaIdCardProps {
  artistCode: string;
  fullName: string;
  categories: string[];
  city: string;
  age?: number;
  gender?: string;
  maskedCnic?: string;
  dialogueType?: string;
  experienceTier?: string;
  growthTier?: string;
  rating?: number;
  shootsCompleted?: number;
  verificationStatus?: string;
  photoUrl?: string;
  finish?: 'noir' | 'ivory';
  showDownloadButton?: boolean;
  isSample?: boolean;
  onDownloadComplete?: () => void;
}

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

export function BktaIdCard({
  artistCode,
  fullName,
  categories,
  city,
  age,
  gender,
  maskedCnic,
  dialogueType = 'Both',
  experienceTier = 'Fresh',
  growthTier = 'Rising',
  rating = 5,
  shootsCompleted = 0,
  verificationStatus = 'verified',
  photoUrl,
  finish = 'noir',
  showDownloadButton = true,
  isSample = false,
  onDownloadComplete,
}: BktaIdCardProps) {
  const { settings } = useCompanySettings();
  const [photoError, setPhotoError] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const qrCanvasRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setPhotoError(false);
  }, [photoUrl]);

  const verifyUrl = useMemo(() => {
    const origin =
      typeof window !== 'undefined'
        ? getPublicShareOrigin()
        : `https://${settings.websiteDomain}`;
    if (isSample) {
      return `${origin}/#register`;
    }
    return `${origin}/#verify/${encodeURIComponent(artistCode.trim())}`;
  }, [artistCode, isSample, settings.websiteDomain]);

  const isIvory = finish === 'ivory';
  const isVerified = verificationStatus === 'verified';
  const primaryCategory = categories.length > 0 ? categories.join(' · ') : 'Screen Talent';

  async function handleDownloadPng() {
    const srcQrCanvas = qrCanvasRef.current?.querySelector('canvas');
    if (!srcQrCanvas) return;

    setDownloading(true);
    try {
      const [logoImg, photoImg] = await Promise.all([
        loadSafeImage('/bkta-logo.png'),
        photoUrl ? loadSafeImage(photoUrl) : Promise.resolve(null),
      ]);

      // Standard CNIC card proportions: 1012 x 638 px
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

      // Gold perimeter frame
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
      ctx.fillText(
        isSample ? 'OFFICIAL ID · SAMPLE' : 'OFFICIAL ARTIST ID',
        titleStartX,
        66
      );

      ctx.textAlign = 'right';
      ctx.fillStyle = '#F7F3E8';
      ctx.font = 'bold 28px monospace';
      ctx.fillText(artistCode, cardW - 36, 68);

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
        ctx.fillText(getInitials(fullName), photoX + photoW / 2, photoY + photoH / 2 + 22);
      }
      ctx.restore();

      ctx.strokeStyle = '#D4AF37';
      ctx.lineWidth = 3;
      ctx.strokeRect(photoX, photoY, photoW, photoH);

      // Right Content Area
      const infoX = 292;

      // Top metadata row: Shield+VERIFIED (left) + STANDING ★ score (right)
      ctx.textAlign = 'left';
      ctx.strokeStyle = isVerified ? (isIvory ? '#059669' : '#D1D5DB') : '#fbbf24';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(infoX + 4, 149);
      ctx.lineTo(infoX + 10, 155);
      ctx.lineTo(infoX + 20, 143);
      ctx.stroke();

      ctx.fillStyle = isVerified ? (isIvory ? '#059669' : '#F7F3E8') : '#fbbf24';
      ctx.font = 'bold 17px sans-serif';
      ctx.fillText(isVerified ? 'VERIFIED' : 'PENDING', infoX + 28, 156);

      ctx.textAlign = 'right';
      ctx.fillStyle = textSecondary;
      ctx.font = '600 13px sans-serif';
      ctx.fillText('STANDING', cardW - 36, 146);

      ctx.fillStyle = accentGold;
      ctx.font = 'bold 19px monospace';
      ctx.fillText(
        `★ ${rating > 0 ? rating.toFixed(1) : '5.0'} · ${shootsCompleted} Shoots`,
        cardW - 36,
        172
      );

      // QR Code on Right aligned beside Category / Name / CNIC (NO barcode)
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
      ctx.fillText(primaryCategory.toUpperCase().slice(0, 32), infoX, 230);

      ctx.fillStyle = textPrimary;
      ctx.font = 'bold 38px Georgia, serif';
      const displayName =
        fullName.length > 18 ? `${fullName.slice(0, 17).toUpperCase()}…` : fullName.toUpperCase();
      ctx.fillText(displayName, infoX, 276);

      ctx.fillStyle = textSecondary;
      ctx.font = '600 19px sans-serif';
      ctx.fillText(`${experienceTier} · ${growthTier} · ${dialogueType}`, infoX, 310);

      ctx.fillStyle = textSecondary;
      ctx.font = '600 16px sans-serif';
      ctx.fillText('CNIC:', infoX, 352);
      ctx.fillStyle = textPrimary;
      ctx.font = 'bold 20px monospace';
      ctx.fillText(maskedCnic || 'Verified on Registry', infoX + 58, 352);

      ctx.fillStyle = textSecondary;
      ctx.font = '600 13px sans-serif';
      ctx.fillText('CITY / PROFILE', infoX, 412);
      ctx.fillStyle = textPrimary;
      ctx.font = 'bold 20px sans-serif';
      ctx.fillText(
        `${city}${age ? ` · ${age}y` : ''}${gender ? ` · ${gender}` : ''}`,
        infoX,
        442
      );

      // Bottom Footer Strip: 2-line wrapped Office Address (left) & Phone (right)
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
      link.download = `BKTA-Artist-ID-${artistCode}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
      onDownloadComplete?.();
    } finally {
      setDownloading(false);
    }
  }

  const shellTone = isIvory
    ? 'bg-[#fcfaf4] text-[#070709] border-2 border-[#D4AF37]'
    : 'bg-[#0B0B0F] text-[#F7F3E8] border-2 border-[#D4AF37] shadow-[0_18px_50px_-14px_rgba(212,175,55,0.22)]';

  const labelTone = isIvory ? 'text-slate-600' : 'text-[#A8A6B3]';
  const valueTone = isIvory ? 'text-[#070709]' : 'text-[#F7F3E8]';
  const goldTone = isIvory ? 'text-[#8c6614]' : 'text-[#F3E5AB]';
  const footerTone = isIvory
    ? 'bg-[#efe8d5] text-[#070709] border-t border-[#D4AF37]/60'
    : 'bg-[#0E0E13] text-[#F7F3E8] border-t border-[#D4AF37]/50';

  return (
    <div className="w-full max-w-[460px] mx-auto space-y-2.5">
      {/* Hidden high-res QR canvas for PNG export */}
      <div ref={qrCanvasRef} className="sr-only" aria-hidden="true">
        <QRCodeCanvas value={verifyUrl} size={280} level="H" includeMargin={false} />
      </div>

      {/* Standard CNIC Aspect Ratio Card — NO BARCODE, NO UNDER-PHOTO SEAL */}
      <article
        className={`bkta-cnic-aspect bkta-cnic-print-card w-full overflow-hidden flex flex-col justify-between select-none ${shellTone}`}
      >
        {/* Top Agency Strip */}
        <div className="bg-[#111116] border-b border-[#D4AF37]/70 px-3 py-1.5 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <img
              src="/bkta-logo.png"
              alt={settings.shortName || 'BKTA'}
              className="h-5 sm:h-6 w-auto shrink-0"
            />
            <span className="text-[8.5px] sm:text-[9.5px] uppercase tracking-[0.2em] text-[#D4AF37] font-semibold truncate">
              {isSample ? 'Official ID · Sample' : 'Official Artist ID'}
            </span>
          </div>
          <span className="font-mono text-[11px] sm:text-xs font-bold text-[#F7F3E8] tabular-nums shrink-0">
            {artistCode}
          </span>
        </div>

        {/* Main Identity Body: Photo Left + Right Details (Verified/Standing top, Name+QR middle, City/Profile bottom) */}
        <div className="flex-1 px-3 py-2 flex gap-2.5 sm:gap-3 items-stretch min-h-0">
          {/* Portrait ONLY — clean gold frame */}
          <div className="w-[24%] max-w-[100px] border border-[#D4AF37] bg-[#14141b] overflow-hidden flex items-center justify-center shrink-0">
            {photoUrl && !photoError ? (
              <img
                src={photoUrl}
                alt={fullName}
                onError={() => setPhotoError(true)}
                className="w-full h-full object-cover object-top"
              />
            ) : (
              <span className="font-display text-xl font-bold text-[#F3E5AB]">
                {getInitials(fullName)}
              </span>
            )}
          </div>

          {/* Right Identity Section */}
          <div className="flex-1 min-w-0 flex flex-col justify-between py-0.5">
            {/* Top Status & Standing Strip */}
            <div className="flex items-start justify-between gap-2">
              <span
                className={`inline-flex items-center gap-1 text-[8.5px] sm:text-[9.5px] font-bold uppercase tracking-[0.12em] ${
                  isVerified
                    ? isIvory
                      ? 'text-emerald-700'
                      : 'text-[#F7F3E8]'
                    : 'text-amber-300'
                }`}
              >
                <ShieldCheck
                  className={`w-3 h-3 shrink-0 ${
                    isVerified ? (isIvory ? 'text-emerald-600' : 'text-emerald-400') : 'text-amber-300'
                  }`}
                />
                <span>{isVerified ? 'Verified' : 'Pending'}</span>
              </span>

              <div className="text-right shrink-0">
                <div className={`text-[7px] uppercase tracking-[0.14em] ${labelTone}`}>
                  Standing
                </div>
                <div className={`font-mono text-[9.5px] sm:text-[10.5px] font-bold inline-flex items-center gap-1 ${goldTone}`}>
                  <Star className="w-2.5 h-2.5 fill-current shrink-0" />
                  <span>
                    {rating > 0 ? rating.toFixed(1) : '5.0'} · {shootsCompleted} Shoots
                  </span>
                </div>
              </div>
            </div>

            {/* Middle Identity Details + Right Square QR */}
            <div className="flex items-center justify-between gap-2 min-w-0">
              <div className="min-w-0 flex-1 space-y-0.5">
                <div
                  className={`text-[8px] sm:text-[9px] font-bold uppercase tracking-[0.14em] truncate ${goldTone}`}
                >
                  {primaryCategory}
                </div>
                <h4
                  className={`font-display text-sm sm:text-base font-bold uppercase leading-tight truncate ${valueTone}`}
                  title={fullName}
                >
                  {fullName}
                </h4>
                <p className={`text-[9px] sm:text-[10px] truncate ${labelTone}`}>
                  {experienceTier} · {growthTier} · {dialogueType}
                </p>
                {maskedCnic && (
                  <div className="text-[9px] sm:text-[10px] pt-0.5 truncate">
                    <span className={`text-[8px] uppercase tracking-wider mr-1 ${labelTone}`}>
                      CNIC:
                    </span>
                    <span className={`font-mono font-semibold ${valueTone}`}>{maskedCnic}</span>
                  </div>
                )}
              </div>

              <div className="bg-white p-1 border border-[#D4AF37] shrink-0">
                <QRCodeSVG value={verifyUrl} size={56} level="M" />
              </div>
            </div>

            {/* Bottom Profile Summary */}
            <div className="min-w-0">
              <span className={`block text-[7px] uppercase tracking-[0.14em] ${labelTone}`}>
                City / Profile
              </span>
              <span className={`text-[9.5px] sm:text-[10.5px] font-semibold truncate block ${valueTone}`}>
                {city}
                {age ? ` · ${age}y` : ''}
                {gender ? ` · ${gender}` : ''}
              </span>
            </div>
          </div>
        </div>

        {/* Bottom Footer Strip: 2-line Address & Phone */}
        <div className={`px-3 py-1.5 shrink-0 flex items-center justify-between gap-2.5 ${footerTone}`}>
          <div className="flex items-start gap-1.5 min-w-0 flex-1">
            <MapPin className="w-3 h-3 text-[#D4AF37] shrink-0 mt-0.5" />
            <span className="text-[7.5px] sm:text-[8.5px] leading-tight line-clamp-2">
              {settings.headOfficeAddress}
            </span>
          </div>
          <div className="flex items-center gap-1 shrink-0 font-mono text-[9.5px] sm:text-[10.5px] font-bold">
            <Phone className="w-2.5 h-2.5 text-[#D4AF37]" />
            <span>{settings.phoneDisplay}</span>
          </div>
        </div>
      </article>

      {showDownloadButton && (
        <div className="no-print flex items-center justify-end gap-2 text-[11px] text-[#A8A6B3]">
          <button
            type="button"
            disabled={downloading}
            onClick={() => void handleDownloadPng()}
            className="min-h-[34px] inline-flex items-center gap-1.5 border border-[#D4AF37] bg-[#111116] px-3 py-1.5 text-xs font-semibold text-[#F3E5AB] hover:bg-[#D4AF37]/15 cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-[#D4AF37]" />
            {downloading ? 'Preparing PNG...' : 'Download ID Card'}
          </button>
        </div>
      )}
    </div>
  );
}
