import { formatPkr, type CompanySettingsPublic } from '../types/bkta';

export interface OfficialSlipInput {
  txRef: string;
  merchantTxnRef?: string;
  channel: 'JazzCash' | 'Easypaisa' | 'Cash';
  accountName: string;
  amountPkr: number;
  mobile: string;
  artistName: string;
  artistCode: string;
  verifiedAt?: string;
  settings: CompanySettingsPublic;
}

function loadImageSafe(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = w;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export async function downloadOfficialPaymentSlip(input: OfficialSlipInput): Promise<void> {
  const width = 960;
  const height = 740;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const logoImg = await loadImageSafe('/bkta-logo.png');

  // Ivory/Parchment Official Document Base with Charcoal-Gold Header
  ctx.fillStyle = '#070709';
  ctx.fillRect(0, 0, width, height);

  ctx.strokeStyle = '#D4AF37';
  ctx.lineWidth = 6;
  ctx.strokeRect(12, 12, width - 24, height - 24);

  // Header Strip
  ctx.fillStyle = '#111116';
  ctx.fillRect(15, 15, width - 30, 108);
  ctx.fillStyle = '#D4AF37';
  ctx.fillRect(15, 123, width - 30, 3);

  if (logoImg) {
    const aspect = logoImg.width / Math.max(1, logoImg.height);
    const th = 58;
    const tw = Math.min(220, th * aspect);
    ctx.drawImage(logoImg, 40, 38, tw, th);
  }

  ctx.textAlign = 'left';
  ctx.fillStyle = '#F3E5AB';
  ctx.font = 'bold 20px Georgia, serif';
  ctx.fillText(input.settings.agencyName.toUpperCase(), logoImg ? 280 : 40, 56);
  ctx.fillStyle = '#A8A6B3';
  ctx.font = '13px sans-serif';
  ctx.fillText(`NTN: ${input.settings.ntn} · Phone / WhatsApp: ${input.settings.phoneDisplay}`, logoImg ? 280 : 40, 82);
  ctx.fillText(`Official Portal Receipt & Office Submission Slip`, logoImg ? 280 : 40, 102);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#D4AF37';
  ctx.font = 'bold 12px sans-serif';
  ctx.fillText(
    input.channel === 'Cash' ? 'OFFICIAL CASH SLIP' : 'PAYMENT SUBMISSION SLIP',
    width - 40,
    54
  );
  ctx.fillStyle = '#F7F3E8';
  ctx.font = 'bold 18px monospace';
  ctx.fillText(input.txRef, width - 40, 84);

  // Inner White-Gold Box for Crisp Readability
  ctx.fillStyle = '#0E0E14';
  ctx.fillRect(40, 152, width - 80, 355);
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.45)';
  ctx.lineWidth = 2;
  ctx.strokeRect(40, 152, width - 80, 355);

  const issuedStamp = input.verifiedAt
    ? new Date(input.verifiedAt).toLocaleString('en-PK', {
        dateStyle: 'medium',
        timeStyle: 'short',
      })
    : new Date().toLocaleString('en-PK', { dateStyle: 'medium', timeStyle: 'short' });

  const rows: [string, string][] = [
    ['Artist / Payer Name', input.artistName],
    ['BKTA Artist Code', input.artistCode],
    ['BKTA Reference ID', input.txRef],
    ...(input.merchantTxnRef && input.channel !== 'Cash'
      ? [[`${input.channel} Transaction ID (TID)`, input.merchantTxnRef] as [string, string]]
      : []),
    [
      'Payment Channel',
      input.channel === 'Cash' ? 'Cash at Karachi Head Office' : input.accountName,
    ],
    [input.channel === 'Cash' ? 'Contact Mobile' : 'Wallet Mobile', input.mobile],
    ['Issued / Logged At', issuedStamp],
    [
      'Verification Status',
      input.channel === 'Cash'
        ? 'Pending Staff Cash Confirmation at Office'
        : 'Pending Accounts Desk Verification',
    ],
  ];

  let cursorY = 192;
  const rowStep = 34;
  rows.forEach(([label, val]) => {
    ctx.textAlign = 'left';
    ctx.fillStyle = '#A8A6B3';
    ctx.font = '600 14px sans-serif';
    ctx.fillText(label, 64, cursorY);

    ctx.textAlign = 'right';
    ctx.fillStyle =
      label.includes('Code') || label.includes('Reference') || label.includes('TID')
        ? '#F3E5AB'
        : '#F7F3E8';
    ctx.font =
      label.includes('Code') || label.includes('Reference') || label.includes('TID') || label.includes('Mobile')
        ? 'bold 15px monospace'
        : '600 15px sans-serif';
    ctx.fillText(val, width - 64, cursorY);

    ctx.fillStyle = 'rgba(212, 175, 55, 0.16)';
    ctx.fillRect(64, cursorY + 11, width - 128, 1);
    cursorY += rowStep;
  });

  // Amount Highlight Bar
  ctx.fillStyle = '#18140C';
  ctx.fillRect(40, 446, width - 80, 61);
  ctx.strokeStyle = '#D4AF37';
  ctx.lineWidth = 2;
  ctx.strokeRect(40, 446, width - 80, 61);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#F3E5AB';
  ctx.font = 'bold 15px sans-serif';
  ctx.fillText(
    input.channel === 'Cash' ? 'PAYABLE AMOUNT AT BKTA OFFICE' : 'SUBMITTED FEE AMOUNT',
    64,
    482
  );

  ctx.textAlign = 'right';
  ctx.fillStyle = '#F3E5AB';
  ctx.font = 'bold 26px monospace';
  ctx.fillText(formatPkr(input.amountPkr), width - 64, 485);

  // Notice & Address Block
  ctx.fillStyle = '#111116';
  ctx.fillRect(40, 526, width - 80, 128);
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.3)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(40, 526, width - 80, 128);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#D4AF37';
  ctx.font = 'bold 12px sans-serif';
  ctx.fillText('OFFICIAL FEE & VERIFICATION NOTICE', 60, 550);

  ctx.fillStyle = '#A8A6B3';
  ctx.font = '12px sans-serif';
  const noticeText =
    'Registration and certificate fees strictly cover digital database listing, studio screening and administrative verification at BKTA. Payment does not guarantee casting or paid roles. Bring original CNIC / B-Form when visiting our Karachi Head Office.';
  const noticeLines = wrapTextLines(ctx, noticeText, width - 120);
  noticeLines.slice(0, 3).forEach((ln, idx) => {
    ctx.fillText(ln, 60, 572 + idx * 18);
  });

  ctx.fillStyle = '#F7F3E8';
  ctx.font = '600 12.5px sans-serif';
  ctx.fillText(`Head Office: ${input.settings.headOfficeAddress}`, 60, 636);

  // Footer Bar
  ctx.fillStyle = '#D4AF37';
  ctx.fillRect(40, 672, width - 80, 1.5);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#A8A6B3';
  ctx.font = '12px sans-serif';
  ctx.fillText(input.settings.footerCopyright, 40, 698);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#F3E5AB';
  ctx.font = 'bold 13px monospace';
  ctx.fillText(`WhatsApp / Tel: ${input.settings.phoneDisplay}`, width - 40, 698);

  const link = document.createElement('a');
  link.download = `BKTA-Official-Slip-${input.txRef}.png`;
  link.href = canvas.toDataURL('image/png');
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
