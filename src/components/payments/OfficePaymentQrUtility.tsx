import { useMemo, useRef, useState } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import { Check, Copy, Download, QrCode, RefreshCw } from 'lucide-react';
import { useCompanySettings } from '../../context/CompanySettingsContext';
import { BKTA_AGENCY_INFO, formatPkr } from '../../types/bkta';

type OfficeTransferChannel = 'Easypaisa' | 'JazzCash' | 'Raast / Bank' | 'Cash Slip';

interface OfficePaymentQrUtilityProps {
  linkedAmountPkr: number;
  linkedPurpose: 'registration_fee' | 'certificate_fee' | 'audition_fee';
  linkedPartyName: string;
  linkedRef: string;
  onApplyAmountToForm?: (amountPkr: number) => void;
}

const COMMON_AMOUNTS: { amount: number; label: string }[] = [
  { amount: 300, label: 'Certificate' },
  { amount: 1250, label: 'New Year 50%' },
  { amount: 2500, label: 'Standard Fee' },
  { amount: 5000, label: 'Production / Bulk' },
];

const PURPOSE_LABELS: Record<OfficePaymentQrUtilityProps['linkedPurpose'], string> = {
  registration_fee: 'Artist Registration Fee',
  certificate_fee: 'Experience Certificate Fee',
  audition_fee: 'Audition / Portfolio Fee',
};

export function OfficePaymentQrUtility({
  linkedAmountPkr,
  linkedPurpose,
  linkedPartyName,
  linkedRef,
  onApplyAmountToForm,
}: OfficePaymentQrUtilityProps) {
  const { settings } = useCompanySettings();
  const [amountPkr, setAmountPkr] = useState<number>(
    linkedAmountPkr > 0 ? linkedAmountPkr : BKTA_AGENCY_INFO.promoFeePkr
  );
  const [channel, setChannel] = useState<OfficeTransferChannel>('Easypaisa');
  const [purpose, setPurpose] =
    useState<OfficePaymentQrUtilityProps['linkedPurpose']>(linkedPurpose);
  const [accountDetail, setAccountDetail] = useState<string>(settings.phoneDisplay);
  const [bankLabel, setBankLabel] = useState<string>('Meezan Bank');
  const [artistNote, setArtistNote] = useState<string>(linkedPartyName);
  const [copiedPayload, setCopiedPayload] = useState(false);

  const qrWrapperRef = useRef<HTMLDivElement | null>(null);

  const safeAmount = Math.max(1, Math.round(Number.isFinite(amountPkr) ? amountPkr : 0));

  function handleSelectChannel(nextChannel: OfficeTransferChannel) {
    setChannel(nextChannel);
    if (nextChannel === 'Easypaisa' || nextChannel === 'JazzCash') {
      setAccountDetail(settings.phoneDisplay);
    } else if (nextChannel === 'Cash Slip') {
      setAccountDetail('BKTA Karachi Office Counter');
    } else {
      setAccountDetail((prev) =>
        prev === settings.phoneDisplay || prev === 'BKTA Karachi Office Counter'
          ? ''
          : prev
      );
    }
  }

  function handleSyncFromPaymentForm() {
    if (linkedAmountPkr > 0) setAmountPkr(linkedAmountPkr);
    setPurpose(linkedPurpose);
    setArtistNote(linkedPartyName);
  }

  const qrPayload = useMemo(() => {
    const lines = [
      `PAYEE: ${settings.agencyName}`,
      `CHANNEL: ${channel === 'Raast / Bank' ? `${bankLabel} (Raast / IBFT)` : channel}`,
      `ACCOUNT: ${accountDetail.trim() || settings.phoneDisplay}`,
      `PURPOSE: ${PURPOSE_LABELS[purpose]}`,
      `AMOUNT: PKR ${safeAmount}`,
    ];
    if (artistNote.trim()) {
      lines.push(`ARTIST: ${artistNote.trim()}`);
    }
    if (linkedRef.trim()) {
      lines.push(`REF: ${linkedRef.trim()}`);
    }
    lines.push(`NTN: ${settings.ntn}`);
    return lines.join('\n');
  }, [channel, bankLabel, accountDetail, purpose, safeAmount, artistNote, linkedRef, settings.agencyName, settings.phoneDisplay, settings.ntn]);

  function downloadQrOnlyPng() {
    const sourceCanvas = qrWrapperRef.current?.querySelector('canvas');
    if (!sourceCanvas) return;
    const url = sourceCanvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `bkta-qr-${safeAmount}pkr-${channel.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`;
    a.click();
  }

  function downloadCounterCardPng() {
    const sourceCanvas = qrWrapperRef.current?.querySelector('canvas');
    if (!sourceCanvas) return;

    const width = 720;
    const height = 920;
    const card = document.createElement('canvas');
    card.width = width;
    card.height = height;
    const ctx = card.getContext('2d');
    if (!ctx) return;

    // Background (Obsidian Cinema Black)
    ctx.fillStyle = '#070709';
    ctx.fillRect(0, 0, width, height);

    // Outer Champagne Gold border
    ctx.strokeStyle = '#D4AF37';
    ctx.lineWidth = 4;
    ctx.strokeRect(20, 20, width - 40, height - 40);

    // Top Header Banner
    ctx.fillStyle = '#111116';
    ctx.fillRect(22, 22, width - 44, 150);

    ctx.fillStyle = '#D4AF37';
    ctx.font = 'bold 18px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('OFFICIAL PAYMENT QR · OFFICE COUNTER', width / 2, 68);

    ctx.fillStyle = '#F7F3E8';
    ctx.font = 'bold 30px serif';
    ctx.fillText(settings.agencyName, width / 2, 112);

    ctx.fillStyle = '#A8A6B3';
    ctx.font = '16px monospace';
    ctx.fillText(`NTN: ${settings.ntn} · Karachi`, width / 2, 146);

    // Purpose & Amount
    ctx.fillStyle = '#A8A6B3';
    ctx.font = '18px sans-serif';
    ctx.fillText(PURPOSE_LABELS[purpose].toUpperCase(), width / 2, 214);

    ctx.fillStyle = '#F3E5AB';
    ctx.font = 'bold 54px monospace';
    ctx.fillText(formatPkr(safeAmount), width / 2, 274);

    // Crisp White QR Frame
    const qrBoxSize = 360;
    const qrBoxX = (width - qrBoxSize) / 2;
    const qrBoxY = 306;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(qrBoxX, qrBoxY, qrBoxSize, qrBoxSize);
    ctx.strokeStyle = '#D4AF37';
    ctx.lineWidth = 3;
    ctx.strokeRect(qrBoxX, qrBoxY, qrBoxSize, qrBoxSize);

    const qrInnerPad = 24;
    ctx.drawImage(
      sourceCanvas,
      qrBoxX + qrInnerPad,
      qrBoxY + qrInnerPad,
      qrBoxSize - qrInnerPad * 2,
      qrBoxSize - qrInnerPad * 2
    );

    // Channel & Account Box
    ctx.fillStyle = '#111116';
    ctx.fillRect(56, 696, width - 112, 128);
    ctx.strokeStyle = '#332C1E';
    ctx.lineWidth = 2;
    ctx.strokeRect(56, 696, width - 112, 128);

    const channelTitle =
      channel === 'Raast / Bank' ? `${bankLabel} (Raast / Bank Transfer)` : channel;
    ctx.fillStyle = '#D4AF37';
    ctx.font = 'bold 18px sans-serif';
    ctx.fillText(channelTitle, width / 2, 734);

    ctx.fillStyle = '#F7F3E8';
    ctx.font = 'bold 26px monospace';
    ctx.fillText(accountDetail.trim() || settings.phoneDisplay, width / 2, 774);

    ctx.fillStyle = '#A8A6B3';
    ctx.font = '15px sans-serif';
    ctx.fillText(
      artistNote.trim()
        ? `Artist / Payer: ${artistNote.trim()}`
        : `Title: ${settings.agencyName}`,
      width / 2,
      806
    );

    // Footer instruction
    ctx.fillStyle = '#A8A6B3';
    ctx.font = '15px sans-serif';
    ctx.fillText(
      'Show transfer confirmation or hand cash to Accounts Desk for receipt.',
      width / 2,
      868
    );

    const url = card.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `bkta-payment-card-${safeAmount}pkr-${channel.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`;
    a.click();
  }

  async function handleCopyDetails() {
    try {
      await navigator.clipboard.writeText(qrPayload);
      setCopiedPayload(true);
      setTimeout(() => setCopiedPayload(false), 1800);
    } catch {
      setCopiedPayload(false);
    }
  }

  return (
    <div className="bkta-glass border-t-2 border-t-[#D4AF37] p-5 sm:p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#D4AF37]/20 pb-4">
        <div>
          <p className="text-xs uppercase tracking-[0.2em] text-[#D4AF37] font-semibold flex items-center gap-1.5">
            <QrCode className="w-4 h-4 shrink-0" /> Office Counter QR Generator
          </p>
          <h3 className="font-display text-2xl font-bold text-[#F7F3E8] mt-0.5">
            Downloadable Payment QR for Common Amounts
          </h3>
          <p className="text-xs text-[#A8A6B3] mt-0.5">
            Generate and download a scannable PNG QR card for desk display or quick artist
            transfers.
          </p>
        </div>
        <button
          type="button"
          onClick={handleSyncFromPaymentForm}
          className="min-h-[40px] inline-flex items-center justify-center gap-1.5 border border-[#D4AF37]/30 bg-[#070709] text-[#F3E5AB] px-3 py-2 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer hover:border-[#D4AF37]"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Sync from Cash Form
        </button>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Controls Column */}
        <div className="xl:col-span-7 space-y-4">
          <div>
            <div className="text-xs text-[#A8A6B3] mb-1.5">Common Payment Amounts</div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {COMMON_AMOUNTS.map((item) => {
                const active = safeAmount === item.amount;
                return (
                  <button
                    key={item.amount}
                    type="button"
                    onClick={() => setAmountPkr(item.amount)}
                    className={`min-h-[44px] px-3 py-2 border text-left cursor-pointer transition-colors ${
                      active
                        ? 'bkta-gold-gradient border-[#D4AF37]'
                        : 'bg-[#070709] text-[#F7F3E8] border-[#D4AF37]/25 hover:border-[#D4AF37]'
                    }`}
                  >
                    <div className="font-mono font-bold text-xs tabular-nums">
                      Rs {item.amount.toLocaleString()}
                    </div>
                    <div className={`text-[11px] ${active ? 'text-[#070709]/80 font-semibold' : 'text-[#A8A6B3]'}`}>
                      {item.label}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block text-xs text-[#A8A6B3]">
              Custom Amount (PKR)
              <div className="mt-1 flex gap-2">
                <input
                  type="number"
                  min={1}
                  max={500000}
                  value={amountPkr}
                  onChange={(e) => setAmountPkr(Number(e.target.value))}
                  className="flex-1 min-w-0 bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs font-mono text-[#F3E5AB] tabular-nums"
                />
                {onApplyAmountToForm && (
                  <button
                    type="button"
                    onClick={() => onApplyAmountToForm(safeAmount)}
                    className="px-3 py-2 text-[11px] font-semibold border border-[#D4AF37]/30 text-[#F7F3E8] whitespace-nowrap shrink-0 cursor-pointer hover:border-[#D4AF37]"
                  >
                    Set Form
                  </button>
                )}
              </div>
            </label>

            <label className="block text-xs text-[#A8A6B3]">
              Payment Purpose
              <select
                value={purpose}
                onChange={(e) =>
                  setPurpose(e.target.value as OfficePaymentQrUtilityProps['linkedPurpose'])
                }
                className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
              >
                <option value="registration_fee">Artist Registration Fee</option>
                <option value="certificate_fee">Experience Certificate Fee</option>
                <option value="audition_fee">Audition / Portfolio Fee</option>
              </select>
            </label>
          </div>

          <div>
            <div className="text-xs text-[#A8A6B3] mb-1.5">Transfer Channel</div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {(['Easypaisa', 'JazzCash', 'Raast / Bank', 'Cash Slip'] as OfficeTransferChannel[]).map(
                (ch) => (
                  <button
                    key={ch}
                    type="button"
                    onClick={() => handleSelectChannel(ch)}
                    className={`min-h-[40px] px-2.5 py-1.5 text-xs font-semibold border whitespace-nowrap cursor-pointer transition-colors ${
                      channel === ch
                        ? 'bkta-gold-gradient border-[#D4AF37]'
                        : 'bg-[#070709] text-[#A8A6B3] border-[#D4AF37]/25 hover:border-[#D4AF37]'
                    }`}
                  >
                    {ch}
                  </button>
                )
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {channel === 'Raast / Bank' && (
              <label className="block text-xs text-[#A8A6B3]">
                Bank Name
                <select
                  value={bankLabel}
                  onChange={(e) => setBankLabel(e.target.value)}
                  className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
                >
                  <option value="Meezan Bank">Meezan Bank</option>
                  <option value="HBL">HBL</option>
                  <option value="Raast ID">Raast ID</option>
                </select>
              </label>
            )}

            <label
              className={`block text-xs text-[#A8A6B3] ${
                channel === 'Raast / Bank' ? '' : 'sm:col-span-2'
              }`}
            >
              {channel === 'Raast / Bank'
                ? 'IBAN / Account / Raast Number'
                : channel === 'Cash Slip'
                  ? 'Desk / Counter Label'
                  : `${channel} Number`}
              <input
                value={accountDetail}
                onChange={(e) => setAccountDetail(e.target.value)}
                placeholder={
                  channel === 'Raast / Bank'
                    ? 'PK00MEZN0000000000000000'
                    : settings.phoneDisplay
                }
                maxLength={80}
                className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs font-mono text-[#F7F3E8]"
              />
            </label>

            <label className="block text-xs text-[#A8A6B3] sm:col-span-2">
              Artist Name / Counter Note
              <input
                value={artistNote}
                onChange={(e) => setArtistNote(e.target.value)}
                placeholder="Leave blank for reusable office counter QR"
                maxLength={100}
                className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
              />
            </label>
          </div>
        </div>

        {/* Live QR Preview & Download Actions Column */}
        <div className="xl:col-span-5 bg-[#070709] border border-[#D4AF37]/25 p-4 sm:p-5 flex flex-col items-center text-center space-y-3">
          <div className="w-full flex items-center justify-between text-[11px] font-mono text-[#D4AF37] border-b border-[#D4AF37]/20 pb-2">
            <span>{channel === 'Raast / Bank' ? bankLabel : channel}</span>
            <span className="font-bold text-[#F3E5AB] tabular-nums">{formatPkr(safeAmount)}</span>
          </div>

          <div ref={qrWrapperRef} className="bg-white p-3 border-2 border-[#D4AF37] inline-block">
            <QRCodeCanvas
              value={qrPayload}
              size={188}
              level="M"
              bgColor="#ffffff"
              fgColor="#070709"
              marginSize={1}
            />
          </div>

          <div className="text-xs space-y-0.5 w-full">
            <div className="font-semibold text-[#F7F3E8] truncate">{PURPOSE_LABELS[purpose]}</div>
            <div className="font-mono text-[#F3E5AB] break-all">
              {accountDetail.trim() || settings.phoneDisplay}
            </div>
            {artistNote.trim() && (
              <div className="text-[11px] text-[#A8A6B3] truncate">Artist: {artistNote.trim()}</div>
            )}
          </div>

          <div className="w-full space-y-2 pt-1">
            <button
              type="button"
              onClick={downloadCounterCardPng}
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 bkta-gold-gradient font-bold px-4 py-2.5 text-xs whitespace-nowrap cursor-pointer hover:brightness-110"
            >
              <Download className="w-4 h-4 shrink-0" /> Download Desk QR Card (PNG)
            </button>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={downloadQrOnlyPng}
                className="min-h-[40px] inline-flex items-center justify-center gap-1.5 border border-[#D4AF37]/30 text-[#F7F3E8] px-3 py-2 text-xs whitespace-nowrap cursor-pointer hover:border-[#D4AF37]"
              >
                <Download className="w-3.5 h-3.5 shrink-0" /> QR Image Only
              </button>
              <button
                type="button"
                onClick={handleCopyDetails}
                className="min-h-[40px] inline-flex items-center justify-center gap-1.5 border border-[#D4AF37]/30 text-[#A8A6B3] px-3 py-2 text-xs whitespace-nowrap cursor-pointer hover:border-[#D4AF37]"
              >
                {copiedPayload ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" /> Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 shrink-0" /> Copy Details
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
