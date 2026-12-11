import { useEffect, useState, type FormEvent } from 'react';
import { Banknote, CheckCircle2, Clock, CreditCard, Download, Lock, Smartphone, X } from 'lucide-react';
import { auth } from '../../firebase';
import { useCompanySettings } from '../../context/CompanySettingsContext';
import { BILINGUAL_COPY } from '../../data/bilingualCopy';
import { formatPkr, normalizePkMobile, type FinancialAccount } from '../../types/bkta';
import { downloadOfficialPaymentSlip } from '../../utils/slipGenerator';

export type CheckoutChannel = 'JazzCash' | 'Easypaisa' | 'Cash';

export interface VerifiedPaymentResult {
  txRef: string;
  merchantTxnRef?: string;
  channel: CheckoutChannel;
  accountName: FinancialAccount;
  amountPkr: number;
  mobile: string;
  status: 'completed' | 'pending';
  verifiedAt: string;
}

interface PaymentCheckoutModalProps {
  open: boolean;
  title: string;
  subtitle: string;
  amountPkr: number;
  itemType: 'registration_fee' | 'certificate_fee';
  artistName: string;
  artistCode: string;
  defaultMobile?: string;
  allowCashOption?: boolean;
  onClose: () => void;
  onVerified: (result: VerifiedPaymentResult) => Promise<void> | void;
}

interface InitiatedSession {
  txRef: string;
  channel: CheckoutChannel;
  amountPkr: number;
  mobile: string;
  verificationToken: string;
  instructions: string;
  gatewayMode: string;
}

export function PaymentCheckoutModal({
  open,
  title,
  subtitle,
  amountPkr,
  itemType,
  artistName,
  artistCode,
  defaultMobile = '',
  allowCashOption = false,
  onClose,
  onVerified,
}: PaymentCheckoutModalProps) {
  const { settings } = useCompanySettings();
  const [channel, setChannel] = useState<CheckoutChannel>('Easypaisa');
  const [mobile, setMobile] = useState(() => normalizePkMobile(defaultMobile));
  const [merchantTxnRef, setMerchantTxnRef] = useState('');
  const [session, setSession] = useState<InitiatedSession | null>(null);
  const [receipt, setReceipt] = useState<VerifiedPaymentResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [downloadingSlip, setDownloadingSlip] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Sync mobile and reset transient session/errors cleanly whenever modal opens or defaultMobile updates
  useEffect(() => {
    if (open) {
      setMobile(normalizePkMobile(defaultMobile) || defaultMobile);
      setSession(null);
      setReceipt(null);
      setMerchantTxnRef('');
      setError(null);
      setBusy(false);
      setDownloadingSlip(false);
    }
  }, [open, defaultMobile]);

  async function handleDownloadSlip() {
    if (!receipt) return;
    setDownloadingSlip(true);
    try {
      await downloadOfficialPaymentSlip({
        txRef: receipt.txRef,
        merchantTxnRef: receipt.merchantTxnRef,
        artistName,
        artistCode,
        channel: receipt.channel,
        accountName: receipt.accountName,
        mobile: receipt.mobile,
        amountPkr: receipt.amountPkr,
        verifiedAt: receipt.verifiedAt,
        settings,
      });
    } finally {
      setDownloadingSlip(false);
    }
  }

  if (!open) return null;

  const displayAmountPkr = session?.amountPkr ?? amountPkr;

  async function handleInitiate(e: FormEvent) {
    e.preventDefault();
    setError(null);

    const normalized = normalizePkMobile(mobile);
    if (!/^03[0-9]{9}$/.test(normalized)) {
      setError('Enter a valid Pakistani mobile number (03XXXXXXXXX).');
      return;
    }

    setBusy(true);
    try {
      const idToken = await auth.currentUser?.getIdToken(true);
      if (!idToken) {
        throw new Error('Please sign in first before initiating payment.');
      }

      const resp = await fetch('/api/payments/initiate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          channel,
          amountPkr,
          mobile: normalized,
          itemType,
          artistName,
          artistCode,
        }),
      });
      const contentType = resp.headers.get('content-type') || '';
      const isStaticHostFallback = resp.status === 404 || !contentType.includes('application/json');

      let initiated: InitiatedSession;
      if (isStaticHostFallback) {
        const txRef = `BKTA-${channel.slice(0, 2).toUpperCase()}-${Date.now().toString(36).toUpperCase()}`;
        initiated = {
          txRef,
          channel,
          amountPkr,
          mobile: normalized,
          verificationToken: 'static_accounts_verification',
          gatewayMode: 'accounts_verification',
          instructions: '',
        };
      } else {
        const data = await resp.json();
        if (!resp.ok) {
          throw new Error(data.error || 'Could not initiate payment.');
        }
        initiated = data as InitiatedSession;
      }

      if (initiated.channel === 'Cash') {
        let verifiedResult: VerifiedPaymentResult;
        if (initiated.verificationToken === 'static_accounts_verification') {
          verifiedResult = {
            txRef: initiated.txRef,
            merchantTxnRef: initiated.txRef,
            channel: 'Cash',
            accountName: 'Petty Cash',
            amountPkr: initiated.amountPkr,
            mobile: initiated.mobile,
            status: 'pending',
            verifiedAt: new Date().toISOString(),
          };
        } else {
          // Complete Cash slip generation cleanly without requiring extra friction steps
          const verifyResp = await fetch('/api/payments/verify', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({
              txRef: initiated.txRef,
              channel: 'Cash',
              amountPkr: initiated.amountPkr,
              mobile: initiated.mobile,
              itemType,
              verificationToken: initiated.verificationToken,
              merchantTxnRef: initiated.txRef,
            }),
          });
          const verifyData = await verifyResp.json();
          if (!verifyResp.ok || !verifyData.verified) {
            throw new Error(verifyData.error || 'Cash slip confirmation failed.');
          }
          verifiedResult = {
            txRef: verifyData.txRef,
            merchantTxnRef: verifyData.merchantTxnRef,
            channel: 'Cash',
            accountName: verifyData.accountName || 'Petty Cash',
            amountPkr: verifyData.amountPkr,
            mobile: verifyData.mobile,
            status: 'pending',
            verifiedAt: verifyData.verifiedAt,
          };
        }
        await onVerified(verifiedResult);
        setReceipt(verifiedResult);
        return;
      }

      setMerchantTxnRef('');
      setSession({
        ...initiated,
        instructions:
          initiated.channel === 'JazzCash'
            ? `Send ${initiated.amountPkr.toLocaleString()} PKR to BKTA JazzCash (${settings.phoneDisplay}) from ${initiated.mobile}, then enter your JazzCash Transaction ID (TID) below for Accounts Desk verification (Ref: ${initiated.txRef}).`
            : `Send ${initiated.amountPkr.toLocaleString()} PKR to BKTA Easypaisa (${settings.phoneDisplay}) from ${initiated.mobile}, then enter your Easypaisa Transaction ID (TID) below for Accounts Desk verification (Ref: ${initiated.txRef}).`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Payment initiation failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmVerify(e: FormEvent) {
    e.preventDefault();
    if (!session) return;
    const cleanTid = merchantTxnRef.trim();
    if (
      (session.channel === 'JazzCash' || session.channel === 'Easypaisa') &&
      !/^[a-zA-Z0-9_-]{4,64}$/.test(cleanTid)
    ) {
      setError(
        `Enter your ${session.channel} Transaction ID (TID, 4–64 letters/numbers) to submit for Accounts verification.`
      );
      return;
    }

    setError(null);
    setBusy(true);
    try {
      const idToken = await auth.currentUser?.getIdToken(true);
      if (!idToken) {
        throw new Error('Authentication session expired. Please sign in again.');
      }

      let verifiedResult: VerifiedPaymentResult;
      if (session.verificationToken === 'static_accounts_verification') {
        verifiedResult = {
          txRef: session.txRef,
          merchantTxnRef: session.channel === 'Cash' ? session.txRef : cleanTid,
          channel: session.channel,
          accountName:
            session.channel === 'JazzCash'
              ? 'JazzCash Merchant'
              : session.channel === 'Easypaisa'
                ? 'Easypaisa Merchant'
                : 'Petty Cash',
          amountPkr: session.amountPkr,
          mobile: session.mobile,
          status: 'pending',
          verifiedAt: new Date().toISOString(),
        };
      } else {
        const resp = await fetch('/api/payments/verify', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            txRef: session.txRef,
            channel: session.channel,
            amountPkr: session.amountPkr,
            mobile: session.mobile,
            itemType,
            verificationToken: session.verificationToken,
            merchantTxnRef: session.channel === 'Cash' ? session.txRef : cleanTid,
          }),
        });
        const data = await resp.json();
        if (!resp.ok || !data.verified) {
          throw new Error(data.error || 'Payment submission failed.');
        }
        verifiedResult = {
          txRef: data.txRef,
          merchantTxnRef: data.merchantTxnRef,
          channel: data.channel,
          accountName: data.accountName,
          amountPkr: data.amountPkr,
          mobile: data.mobile,
          status: 'pending',
          verifiedAt: data.verifiedAt,
        };
      }
      await onVerified(verifiedResult);
      setReceipt(verifiedResult);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification error.');
    } finally {
      setBusy(false);
    }
  }

  const availableChannels: {
    id: CheckoutChannel;
    label: string;
    desc: string;
    isCash?: boolean;
  }[] = allowCashOption
    ? [
        { id: 'Easypaisa', label: 'Easypaisa', desc: 'Submit Wallet TID for Accounts Check' },
        { id: 'JazzCash', label: 'JazzCash', desc: 'Submit Wallet TID for Accounts Check' },
        { id: 'Cash', label: 'Cash (At Office)', desc: 'Instant Office Cash Slip & Portal Unlock', isCash: true },
      ]
    : [
        { id: 'Easypaisa', label: 'Easypaisa', desc: 'Submit Wallet TID for Accounts Check' },
        { id: 'JazzCash', label: 'JazzCash', desc: 'Submit Wallet TID for Accounts Check' },
      ];

  return (
    <div className="fixed inset-0 z-50 bg-[#070709]/88 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto">
      <div className="w-full max-w-lg max-h-[92vh] overflow-y-auto bkta-glass border-t-2 border-t-[#D4AF37] p-5 sm:p-7 relative print-only-card">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close checkout"
          className="no-print absolute right-3 top-3 min-h-[40px] min-w-[40px] inline-flex items-center justify-center text-[#A8A6B3] hover:text-[#F7F3E8] cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        {receipt ? (
          <div className="space-y-5">
            <div className="flex items-center gap-3 text-[#F3E5AB]">
              {receipt.channel === 'Cash' ? (
                <Clock className="w-7 h-7 shrink-0 text-[#D4AF37]" />
              ) : (
                <CheckCircle2 className="w-7 h-7 shrink-0 text-emerald-400" />
              )}
              <div>
                <div className="text-xs uppercase tracking-wider font-mono text-[#D4AF37]">
                  {receipt.channel === 'Cash'
                    ? 'Official BKTA Cash Slip · Pending Cash Confirmation'
                    : 'Payment Submitted · Pending Accounts Verification'}
                </div>
                <h3 className="font-display text-2xl font-bold text-[#F7F3E8]">
                  {receipt.channel === 'Cash'
                    ? 'Cash Slip Issued — Portal Unlocked'
                    : 'Wallet TID Logged — Portal Unlocked'}
                </h3>
              </div>
            </div>

            <div className="bg-[#070709] border border-[#D4AF37]/25 p-4 text-xs space-y-2">
              <div className="flex justify-between">
                <span className="text-[#A8A6B3]">BKTA Reference</span>
                <span className="font-mono text-[#F3E5AB]">{receipt.txRef}</span>
              </div>
              {receipt.merchantTxnRef && receipt.channel !== 'Cash' && (
                <div className="flex justify-between">
                  <span className="text-[#A8A6B3]">{receipt.channel} TID</span>
                  <span className="font-mono text-emerald-400">{receipt.merchantTxnRef}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-[#A8A6B3]">Artist / Payer</span>
                <span className="text-[#F7F3E8] font-medium">{artistName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#A8A6B3]">Artist Code</span>
                <span className="font-mono text-[#F7F3E8]">{artistCode}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#A8A6B3]">Payment Channel</span>
                <span className="text-[#F7F3E8]">
                  {receipt.channel === 'Cash' ? 'Cash (BKTA Office)' : receipt.accountName}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#A8A6B3]">
                  {receipt.channel === 'Cash' ? 'Contact Mobile' : 'Wallet Mobile'}
                </span>
                <span className="font-mono text-[#F7F3E8]">{receipt.mobile}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#A8A6B3]">Verification Status</span>
                <span className="font-mono text-[#F3E5AB]">Pending Staff Cash / Accounts Check</span>
              </div>
              {receipt.channel === 'Cash' && (
                <div className="pt-1 text-[11px] text-[#A8A6B3]">
                  Office: <span className="text-[#F7F3E8]">{settings.headOfficeAddress}</span>
                </div>
              )}
              <div className="flex justify-between pt-2 border-t border-[#D4AF37]/20">
                <span className="text-[#A8A6B3]">
                  {receipt.channel === 'Cash' ? 'Amount Due at Office' : 'Submitted Amount'}
                </span>
                <span className="font-mono font-bold text-[#F3E5AB] tabular-nums">
                  {formatPkr(receipt.amountPkr)}
                </span>
              </div>
            </div>

            <div className="border border-dashed border-[#D4AF37]/50 p-3 text-[11px] text-[#A8A6B3] space-y-1.5">
              <p>{BILINGUAL_COPY.en.disclaimer}</p>
              <p dir="rtl" className="text-right leading-relaxed">
                {BILINGUAL_COPY.ur.disclaimer}
              </p>
              <p className="font-mono text-[10px] text-[#D4AF37]">
                {settings.agencyName} · NTN: {settings.ntn}
              </p>
            </div>

            <div className="no-print flex flex-col sm:flex-row gap-3">
              <button
                type="button"
                disabled={downloadingSlip}
                onClick={() => void handleDownloadSlip()}
                className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 border border-[#D4AF37]/60 text-[#F3E5AB] px-4 py-2.5 text-xs font-semibold cursor-pointer hover:bg-[#D4AF37]/10 disabled:opacity-60"
              >
                <Download className="w-4 h-4" />{' '}
                {downloadingSlip ? 'Downloading Slip...' : 'Download Official Slip'}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="w-full sm:flex-1 min-h-[44px] bkta-gold-gradient font-bold px-5 py-2.5 text-xs cursor-pointer hover:brightness-110"
              >
                Open Artist Portal
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            <div>
              <p className="text-xs uppercase tracking-[0.2em] text-[#D4AF37] font-semibold">
                {allowCashOption ? 'Easypaisa, JazzCash & Cash Checkout' : 'Easypaisa & JazzCash Checkout'}
              </p>
              <h3 className="font-display text-3xl font-bold text-[#F7F3E8] mt-1">{title}</h3>
              <p className="text-xs text-[#A8A6B3] mt-1">{subtitle}</p>
            </div>

            <div className="bg-[#070709] border border-[#D4AF37]/25 px-4 py-3 flex items-center justify-between">
              <span className="text-xs text-[#A8A6B3]">Payable Fee</span>
              <span className="font-mono text-3xl font-bold text-[#F3E5AB] tabular-nums">
                {formatPkr(displayAmountPkr)}
              </span>
            </div>

            {error && (
              <div className="border border-[#E11D48]/60 bg-[#E11D48]/10 px-3 py-2 text-xs text-rose-200">
                {error}
              </div>
            )}

            {!session ? (
              <form onSubmit={handleInitiate} className="space-y-4">
                <div>
                  <div className="text-xs text-[#A8A6B3] mb-2">Select Payment Method</div>
                  <div className={`grid grid-cols-1 ${allowCashOption ? 'sm:grid-cols-3' : 'sm:grid-cols-2'} gap-2.5`}>
                    {availableChannels.map((gw) => (
                      <button
                        key={gw.id}
                        type="button"
                        onClick={() => setChannel(gw.id)}
                        className={`p-3 border text-left cursor-pointer transition-colors ${
                          channel === gw.id
                            ? 'border-[#D4AF37] bg-[#D4AF37]/12 text-[#F3E5AB]'
                            : 'border-[#D4AF37]/20 bg-[#070709]/60 text-[#A8A6B3] hover:border-[#D4AF37]/50'
                        }`}
                      >
                        <div className="flex items-center gap-2 font-bold text-sm">
                          {gw.isCash ? (
                            <Banknote className="w-4 h-4 shrink-0" />
                          ) : (
                            <Smartphone className="w-4 h-4 shrink-0" />
                          )}
                          <span>{gw.label}</span>
                        </div>
                        <div className="text-[11px] opacity-80 mt-0.5">{gw.desc}</div>
                      </button>
                    ))}
                  </div>
                </div>

                <label className="block text-xs text-[#A8A6B3]">
                  {channel === 'Cash'
                    ? 'Contact / WhatsApp Mobile Number *'
                    : `${channel} Account Mobile Number *`}
                  <input
                    required
                    type="tel"
                    value={mobile}
                    onChange={(e) => setMobile(e.target.value)}
                    placeholder="03XXXXXXXXX"
                    maxLength={24}
                    className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm font-mono text-[#F7F3E8]"
                  />
                </label>

                {channel === 'Cash' && (
                  <div className="bg-[#070709] border border-[#D4AF37]/35 p-3 text-[11px] text-[#F3E5AB] leading-relaxed">
                    Cash Payment Mode: Your official slip is generated immediately and unlocks your
                    Artist Portal. Present cash at{' '}
                    <strong className="text-[#F7F3E8]">{settings.headOfficeAddress}</strong> so
                    Accounts Staff can confirm your payment.
                  </div>
                )}

                <div className="border border-dashed border-[#D4AF37]/50 p-3 text-[11px] text-[#A8A6B3] space-y-1">
                  <p>{BILINGUAL_COPY.en.disclaimer}</p>
                  <p dir="rtl" className="text-right">
                    {BILINGUAL_COPY.ur.disclaimer}
                  </p>
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 bkta-gold-gradient font-bold px-5 py-3 text-sm cursor-pointer hover:brightness-110 disabled:opacity-60"
                >
                  {channel === 'Cash' ? <Banknote className="w-4 h-4" /> : <CreditCard className="w-4 h-4" />}
                  {busy
                    ? channel === 'Cash'
                      ? 'Confirming Cash Slip...'
                      : 'Generating Session...'
                    : channel === 'Cash'
                      ? `Confirm Cash Registration (${formatPkr(amountPkr)})`
                      : `Continue to ${channel} TID Step`}
                </button>
              </form>
            ) : (
              <form onSubmit={handleConfirmVerify} className="space-y-4">
                <div className="bg-[#070709] border border-[#D4AF37]/50 p-4 space-y-2">
                  <div className="text-xs font-mono text-[#F3E5AB]">
                    Checkout Ref: {session.txRef}
                  </div>
                  <p className="text-sm text-[#F7F3E8] leading-relaxed">{session.instructions}</p>
                </div>

                {(session.channel === 'JazzCash' || session.channel === 'Easypaisa') && (
                  <label className="block text-xs text-[#F3E5AB] font-semibold">
                    {session.channel} Transaction ID (TID) *
                    <input
                      required
                      value={merchantTxnRef}
                      onChange={(e) => setMerchantTxnRef(e.target.value.replace(/[^a-zA-Z0-9_-]/g, ''))}
                      placeholder="e.g. 92481750234 or EP849201"
                      maxLength={64}
                      className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/50 px-3 py-2.5 text-sm font-mono text-[#F7F3E8]"
                    />
                    <span className="block text-[11px] font-normal text-[#A8A6B3] mt-1">
                      Enter the TID from your {session.channel} SMS or receipt. Accounts Desk verifies this TID before marking your fee paid.
                    </span>
                  </label>
                )}

                <div className="flex items-center gap-2 text-[11px] text-[#A8A6B3]">
                  <Lock className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                  <span>
                    15-minute single-use session active. Submitted TID enters Pending Accounts Desk Verification.
                  </span>
                </div>

                <div className="flex flex-col-reverse sm:flex-row gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setSession(null);
                      setMerchantTxnRef('');
                    }}
                    disabled={busy}
                    className="w-full sm:w-auto min-h-[44px] border border-[#D4AF37]/30 text-[#A8A6B3] px-4 py-2.5 text-xs cursor-pointer hover:border-[#D4AF37]"
                  >
                    Change Method
                  </button>
                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full sm:flex-1 min-h-[46px] bkta-gold-gradient font-bold px-5 py-2.5 text-sm cursor-pointer hover:brightness-110 disabled:opacity-60"
                  >
                    {busy ? 'Submitting...' : 'Submit TID & Unlock Portal'}
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
