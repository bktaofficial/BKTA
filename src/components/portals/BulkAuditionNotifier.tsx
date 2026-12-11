import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  collection,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  CheckCircle2,
  ExternalLink,
  History,
  MessageCircle,
  MessageSquare,
  Search,
  Send,
  Users,
} from 'lucide-react';
import { auth, db, handleFirestoreError, OperationType } from '../../firebase';
import { useCompanySettings } from '../../context/CompanySettingsContext';
import {
  PAKISTAN_CITIES,
  safeTruncate,
  type ArtistCommunicationRecord,
  type ArtistPIIRecord,
  type ArtistProfile,
  type CommunicationCategory,
  type NotificationChannel,
} from '../../types/bkta';

interface BulkAuditionNotifierProps {
  currentUserUid: string;
  artists: ArtistProfile[];
  communications: ArtistCommunicationRecord[];
  preselectedArtistId?: string | null;
  onRefresh: () => Promise<void>;
}

type AudienceSegment = 'pending_audition' | 'paid_unscheduled' | 'scheduled' | 'all';

interface DispatchResultItem {
  artistId: string;
  artistCode: string;
  fullName: string;
  mobile: string;
  personalizedMessage: string;
  deliveryStatus: 'sent' | 'queued' | 'failed';
  deepLink: string;
  commRef: string;
  reason?: string;
}

function buildTemplates(phoneDisplay: string): {
  id: string;
  label: string;
  category: CommunicationCategory;
  body: string;
}[] {
  return [
    {
      id: 'slot_invite',
      label: 'Audition Slot Invite',
      category: 'audition_invite',
      body: 'Assalam-o-Alaikum {name} ({code}), your BKTA office audition is scheduled on {date} at {time} at {venue}. Please bring your original CNIC/B-Form. Reply to confirm.',
    },
    {
      id: 'jan_window',
      label: 'Jan 15–31 Window Reminder',
      category: 'audition_reminder',
      body: `Reminder {name} ({code}): BKTA Karachi Auditions run Jan 15 to Jan 31, 2027. Your reporting slot is {date} ({time}) at {venue}. Contact ${phoneDisplay} for assistance.`,
    },
    {
      id: 'verif_call',
      label: 'Verification Follow-Up',
      category: 'verification_update',
      body: 'Hello {name} ({code}), please complete your BKTA verification audition on {date} ({time}) at {venue} to activate your verified Digital Artist ID & Casting Profile.',
    },
  ];
}

export function BulkAuditionNotifier({
  currentUserUid,
  artists,
  communications,
  preselectedArtistId,
  onRefresh,
}: BulkAuditionNotifierProps) {
  const { settings } = useCompanySettings();
  const templates = useMemo(() => buildTemplates(settings.phoneDisplay), [settings.phoneDisplay]);

  const [segment, setSegment] = useState<AudienceSegment>('pending_audition');
  const [cityFilter, setCityFilter] = useState('All Cities');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [piiCache, setPiiCache] = useState<Record<string, ArtistPIIRecord>>({});

  const [channel, setChannel] = useState<NotificationChannel>('WhatsApp');
  const [category, setCategory] = useState<CommunicationCategory>('audition_invite');
  const [auditionDate, setAuditionDate] = useState('2027-01-16');
  const [auditionTime, setAuditionTime] = useState('11:00 AM – 02:00 PM');
  const [venue, setVenue] = useState(settings.headOfficeAddress);
  const [venueEdited, setVenueEdited] = useState(false);
  const [templateBody, setTemplateBody] = useState(templates[0].body);
  const [syncAuditionDateToProfile, setSyncAuditionDateToProfile] = useState(true);

  useEffect(() => {
    if (!venueEdited && settings.headOfficeAddress) {
      setVenue(settings.headOfficeAddress);
    }
  }, [settings.headOfficeAddress, venueEdited]);

  const [historyFilter, setHistoryFilter] = useState('');
  const [historyChannel, setHistoryChannel] = useState<'ALL' | NotificationChannel>('ALL');
  const [busy, setBusy] = useState(false);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [lastBatchResults, setLastBatchResults] = useState<DispatchResultItem[]>([]);
  const [gatewayMode, setGatewayMode] = useState<'live_gateway' | 'managed_queue' | null>(null);

  useEffect(() => {
    if (preselectedArtistId && artists.some((a) => a.id === preselectedArtistId)) {
      setSegment('all');
      setSelectedIds((prev) =>
        prev.includes(preselectedArtistId) ? prev : [preselectedArtistId, ...prev]
      );
    }
  }, [preselectedArtistId, artists]);

  const filteredArtists = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return artists.filter((a) => {
      if (!a.id) return false;
      if (segment === 'pending_audition' && a.verificationStatus !== 'pending_office_verification') {
        return false;
      }
      if (
        segment === 'paid_unscheduled' &&
        !(a.registrationFeeStatus === 'paid' && !a.auditionDate)
      ) {
        return false;
      }
      if (segment === 'scheduled' && !a.auditionDate) {
        return false;
      }
      if (cityFilter !== 'All Cities' && a.city !== cityFilter) {
        return false;
      }
      if (q) {
        return (
          a.fullName.toLowerCase().includes(q) ||
          a.artistCode.toLowerCase().includes(q) ||
          a.city.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [artists, segment, cityFilter, searchTerm]);

  const selectedArtists = useMemo(
    () => artists.filter((a) => a.id && selectedIds.includes(a.id)),
    [artists, selectedIds]
  );

  const previewText = useMemo(() => {
    const sample = selectedArtists[0] || filteredArtists[0];
    const name = sample?.fullName || 'Artist Name';
    const code = sample?.artistCode || 'BKTA-2026-10001';
    return templateBody
      .replace(/\{name\}/gi, name)
      .replace(/\{code\}/gi, code)
      .replace(/\{date\}/gi, auditionDate || 'Upcoming Audition')
      .replace(/\{time\}/gi, auditionTime || '11:00 AM')
      .replace(/\{venue\}/gi, venue || 'BKTA Office, Karachi');
  }, [selectedArtists, filteredArtists, templateBody, auditionDate, auditionTime, venue]);

  const filteredHistory = useMemo(() => {
    const q = historyFilter.trim().toLowerCase();
    return communications.filter((c) => {
      if (historyChannel !== 'ALL' && c.channel !== historyChannel) return false;
      if (q) {
        return (
          c.artistName.toLowerCase().includes(q) ||
          (c.artistCode || '').toLowerCase().includes(q) ||
          (c.recipientMobile || '').toLowerCase().includes(q) ||
          c.messageBody.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [communications, historyFilter, historyChannel]);

  function toggleArtistSelection(artistId: string) {
    setSelectedIds((prev) =>
      prev.includes(artistId) ? prev.filter((id) => id !== artistId) : [...prev, artistId]
    );
  }

  function selectAllFiltered() {
    const ids = filteredArtists
      .map((a) => a.id)
      .filter((id): id is string => Boolean(id))
      .slice(0, 100);
    setSelectedIds(ids);
  }

  async function resolveMissingPiiFor(targetArtists: ArtistProfile[]) {
    const missing = targetArtists.filter((a) => a.id && !piiCache[a.id]);
    if (missing.length === 0) return piiCache;

    const nextCache = { ...piiCache };
    await Promise.all(
      missing.map(async (a) => {
        if (!a.id) return;
        try {
          const snap = await getDoc(doc(db, 'artists', a.id, 'private', 'pii'));
          if (snap.exists()) {
            nextCache[a.id] = snap.data() as ArtistPIIRecord;
          }
        } catch {
          // Skip missing/unreadable PII gracefully
        }
      })
    );
    setPiiCache(nextCache);
    return nextCache;
  }

  async function handlePreloadSelectedContacts() {
    const targets = selectedArtists.length > 0 ? selectedArtists : filteredArtists.slice(0, 25);
    if (targets.length === 0) return;
    setBusy(true);
    try {
      await resolveMissingPiiFor(targets);
      setStatusBanner(`Loaded contact numbers for ${targets.length} artist(s).`);
    } finally {
      setBusy(false);
    }
  }

  async function handleBulkSend(e: FormEvent) {
    e.preventDefault();
    if (selectedArtists.length === 0 || !templateBody.trim()) {
      setStatusBanner('Select at least one artist and enter a notification message.');
      return;
    }

    setBusy(true);
    setStatusBanner(null);

    try {
      const resolvedPii = await resolveMissingPiiFor(selectedArtists);
      const recipientsPayload = selectedArtists.map((a) => ({
        artistId: a.id || a.uid,
        artistCode: a.artistCode,
        fullName: a.fullName,
        mobile: (a.id && resolvedPii[a.id]?.mobile1) || '',
      }));

      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) {
        setStatusBanner('Please sign in with an active BKTA staff account before dispatching alerts.');
        setBusy(false);
        return;
      }

      const resp = await fetch('/api/notifications/bulk-audition', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          channel,
          auditionDate,
          auditionTime,
          venue,
          messageTemplate: templateBody,
          recipients: recipientsPayload,
        }),
      });

      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || 'Could not dispatch notifications.');
      }

      const batchId = String(data.batchId || `BKTA-MSG-${Date.now().toString(36).toUpperCase()}`);
      const sentAtLabel = new Date().toISOString().slice(0, 16).replace('T', ' ');
      const apiResults = (data.results || []) as Omit<DispatchResultItem, 'commRef'>[];
      const loggedResults: DispatchResultItem[] = [];

      for (let i = 0; i < apiResults.length; i++) {
        const item = apiResults[i];
        const artistObj = selectedArtists.find(
          (a) => (a.id || a.uid) === item.artistId
        );
        if (!artistObj?.id) continue;

        const commRef = `${batchId}-${String(i + 1).padStart(2, '0')}`;
        await setDoc(doc(collection(db, 'artist_communications'), commRef), {
          commRef,
          artistId: artistObj.id,
          artistUid: artistObj.uid,
          artistCode: safeTruncate(artistObj.artistCode || '', 32),
          artistName: safeTruncate(artistObj.fullName, 120),
          channel,
          category,
          auditionDate: safeTruncate(auditionDate, 40),
          auditionTime: safeTruncate(auditionTime, 40),
          recipientMobile: safeTruncate(item.mobile || '', 24),
          messageBody: safeTruncate(item.personalizedMessage, 1000),
          deliveryStatus: item.deliveryStatus,
          dispatchBatchId: safeTruncate(batchId, 80),
          sentAtLabel,
          sentBy: currentUserUid,
          createdAt: serverTimestamp(),
        });

        if (syncAuditionDateToProfile && auditionDate && item.deliveryStatus !== 'failed') {
          await updateDoc(doc(db, 'artists', artistObj.id), {
            auditionDate: safeTruncate(auditionDate, 40),
            updatedAt: serverTimestamp(),
          });
        }

        if (item.deliveryStatus !== 'failed') {
          await setDoc(doc(collection(db, 'notifications'), `NOTIF-${commRef}`), {
            recipientUid: artistObj.uid,
            title: `Audition Alert (${auditionDate || 'Upcoming'})`,
            body: safeTruncate(item.personalizedMessage, 500),
            type: 'audition',
            read: false,
            linkHash: '#portal/artist',
            createdBy: currentUserUid,
            createdAt: serverTimestamp(),
          });
        }

        loggedResults.push({ ...item, commRef });
      }

      setGatewayMode(data.gatewayMode === 'live_gateway' ? 'live_gateway' : 'managed_queue');
      setLastBatchResults(loggedResults);
      const okCount = loggedResults.filter((r) => r.deliveryStatus !== 'failed').length;
      const failCount = loggedResults.length - okCount;
      setStatusBanner(
        `Logged ${loggedResults.length} ${channel} notification(s) & synced live artist portal alerts (${okCount} ready/sent, ${failCount} missing mobile).`
      );
      await onRefresh();
    } catch (error) {
      if (error instanceof Error && error.message) {
        setStatusBanner(error.message);
      } else {
        handleFirestoreError(error, OperationType.CREATE, 'artist_communications');
      }
    } finally {
      setBusy(false);
    }
  }

  async function markCommSent(item: DispatchResultItem) {
    try {
      await updateDoc(doc(db, 'artist_communications', item.commRef), {
        deliveryStatus: 'sent',
      });
      setLastBatchResults((prev) =>
        prev.map((r) => (r.commRef === item.commRef ? { ...r, deliveryStatus: 'sent' } : r))
      );
      await onRefresh();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `artist_communications/${item.commRef}`);
    }
  }

  return (
    <div className="space-y-6">
      {statusBanner && (
        <div className="border border-[#D4AF37] bg-[#0B0B0F] px-4 py-3 text-xs text-[#F3E5AB] flex items-center justify-between gap-3">
          <span>{statusBanner}</span>
          <button
            type="button"
            onClick={() => setStatusBanner(null)}
            className="text-[#A8A6B3] underline cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Target Audience Picker (5 cols) */}
        <div className="lg:col-span-5 bkta-glass border-t-2 border-t-[#D4AF37] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-xs uppercase tracking-[0.2em] text-[#D4AF37] font-semibold flex items-center gap-1.5">
                <Users className="w-4 h-4" /> Step 1 · Select Recipients
              </p>
              <h3 className="font-display text-2xl font-bold text-[#F7F3E8] mt-0.5">
                Audition Target Roster ({selectedIds.length} Selected)
              </h3>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            {(
              [
                ['pending_audition', 'Pending Audition'],
                ['paid_unscheduled', 'Fee Paid · No Date'],
                ['scheduled', 'Scheduled Slot'],
                ['all', 'All Artists'],
              ] as [AudienceSegment, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setSegment(key)}
                className={`min-h-[38px] px-2.5 py-1.5 text-xs font-semibold border cursor-pointer transition-colors ${
                  segment === key
                    ? 'bkta-gold-gradient border-[#D4AF37]'
                    : 'bg-[#070709] text-[#A8A6B3] border-[#D4AF37]/25 hover:border-[#D4AF37]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div className="flex items-center gap-2 bg-[#070709] border border-[#D4AF37]/30 px-3 py-2">
              <Search className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
              <input
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search name or code..."
                className="flex-1 min-w-0 bg-transparent text-xs text-[#F7F3E8] outline-none"
              />
            </div>
            <select
              value={cityFilter}
              onChange={(e) => setCityFilter(e.target.value)}
              className="bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
            >
              <option value="All Cities">All Cities</option>
              {PAKISTAN_CITIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex gap-2">
              <button
                type="button"
                onClick={selectAllFiltered}
                className="px-3 py-1.5 border border-[#D4AF37]/60 text-[#F3E5AB] font-semibold cursor-pointer hover:bg-[#D4AF37]/10"
              >
                Select All ({filteredArtists.length})
              </button>
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="px-3 py-1.5 border border-[#D4AF37]/25 text-[#A8A6B3] cursor-pointer hover:border-[#D4AF37]"
              >
                Clear
              </button>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={handlePreloadSelectedContacts}
              className="text-[11px] text-[#D4AF37] hover:underline cursor-pointer"
            >
              Load Mobile Numbers
            </button>
          </div>

          <div className="bg-[#070709] border border-[#D4AF37]/25 divide-y divide-[#D4AF37]/15 max-h-[380px] overflow-y-auto">
            {filteredArtists.length === 0 ? (
              <div className="p-5 text-center text-xs text-[#A8A6B3]">
                No artists match the current filter.
              </div>
            ) : (
              filteredArtists.map((a) => {
                if (!a.id) return null;
                const checked = selectedIds.includes(a.id);
                const cachedMobile = piiCache[a.id]?.mobile1;
                return (
                  <label
                    key={a.id}
                    className={`flex items-start gap-3 p-3 text-xs cursor-pointer hover:bg-[#111116]/80 ${
                      checked ? 'bg-[#D4AF37]/10' : ''
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleArtistSelection(a.id!)}
                      className="mt-0.5 accent-[#D4AF37]"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#F7F3E8] truncate">{a.fullName}</span>
                        <span className="font-mono text-[11px] text-[#D4AF37] shrink-0 tabular-nums">
                          {a.artistCode}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#A8A6B3] mt-0.5 flex flex-wrap gap-x-2">
                        <span>{a.city}</span>
                        <span>· {a.verificationStatus.replace(/_/g, ' ')}</span>
                        {a.auditionDate && <span>· Slot {a.auditionDate}</span>}
                        {cachedMobile && (
                          <span className="font-mono text-emerald-400">· {cachedMobile}</span>
                        )}
                      </div>
                    </div>
                  </label>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Notification Composer & Bulk Send (7 cols) */}
        <form
          onSubmit={handleBulkSend}
          className="lg:col-span-7 bkta-glass border border-[#D4AF37]/30 border-t-2 border-t-[#D4AF37] p-5 sm:p-6 space-y-4"
        >
          <div>
            <p className="text-xs uppercase tracking-[0.2em] text-[#D4AF37] font-semibold flex items-center gap-1.5">
              <MessageCircle className="w-4 h-4" /> Step 2 · Compose &amp; Dispatch
            </p>
            <h3 className="font-display text-2xl font-bold text-[#F7F3E8] mt-0.5">
              Bulk WhatsApp &amp; SMS Audition Alerts
            </h3>
            <p className="text-xs text-[#A8A6B3] mt-0.5">
              Dispatches personalized audition notices, syncs live Artist Portal notifications and
              permanently logs every alert in communication history.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <div className="text-xs text-[#A8A6B3] mb-1.5">Delivery Channel</div>
              <div className="grid grid-cols-2 gap-2">
                {(['WhatsApp', 'SMS'] as NotificationChannel[]).map((ch) => (
                  <button
                    key={ch}
                    type="button"
                    onClick={() => setChannel(ch)}
                    className={`min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold border cursor-pointer ${
                      channel === ch
                        ? 'bkta-gold-gradient text-[#070709] border-[#D4AF37]'
                        : 'bg-[#070709] text-[#A8A6B3] border-[#D4AF37]/25 hover:border-[#D4AF37]'
                    }`}
                  >
                    {ch === 'WhatsApp' ? (
                      <MessageCircle className="w-3.5 h-3.5" />
                    ) : (
                      <MessageSquare className="w-3.5 h-3.5" />
                    )}
                    {ch}
                  </button>
                ))}
              </div>
            </div>

            <label className="block text-xs text-[#A8A6B3]">
              Notification Category
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as CommunicationCategory)}
                className="mt-1.5 w-full min-h-[42px] bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
              >
                <option value="audition_invite">Audition Slot Invite</option>
                <option value="audition_reminder">Audition Reminder</option>
                <option value="verification_update">Verification Follow-Up</option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block text-xs text-[#A8A6B3]">
              Audition Date
              <input
                type="date"
                value={auditionDate}
                onChange={(e) => setAuditionDate(e.target.value)}
                className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs font-mono text-[#F7F3E8]"
              />
            </label>
            <label className="block text-xs text-[#A8A6B3]">
              Reporting Time
              <input
                value={auditionTime}
                onChange={(e) => setAuditionTime(e.target.value)}
                placeholder="11:00 AM – 02:00 PM"
                maxLength={40}
                className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
              />
            </label>
            <label className="block text-xs text-[#A8A6B3]">
              Office / Audition Venue
              <input
                value={venue}
                onChange={(e) => {
                  setVenueEdited(true);
                  setVenue(e.target.value);
                }}
                maxLength={160}
                className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
              />
            </label>
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
              <span className="text-xs text-[#A8A6B3]">Quick Templates</span>
              <div className="flex flex-wrap gap-1.5">
                {templates.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => {
                      setTemplateBody(tpl.body);
                      setCategory(tpl.category);
                    }}
                    className="px-2.5 py-1 text-[11px] border border-[#D4AF37]/25 bg-[#070709] text-[#F3E5AB] cursor-pointer hover:border-[#D4AF37]"
                  >
                    {tpl.label}
                  </button>
                ))}
              </div>
            </div>
            <textarea
              required
              rows={4}
              maxLength={900}
              value={templateBody}
              onChange={(e) => setTemplateBody(e.target.value)}
              className="w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-xs text-[#F7F3E8] leading-relaxed"
            />
            <div className="text-[11px] text-[#A8A6B3] mt-1">
              Variables: <code className="text-[#D4AF37]">{'{name}'}</code>,{' '}
              <code className="text-[#D4AF37]">{'{code}'}</code>,{' '}
              <code className="text-[#D4AF37]">{'{date}'}</code>,{' '}
              <code className="text-[#D4AF37]">{'{time}'}</code>,{' '}
              <code className="text-[#D4AF37]">{'{venue}'}</code>
            </div>
          </div>

          <div className="bg-[#070709] border border-[#D4AF37]/25 p-3 text-xs space-y-1">
            <div className="text-[11px] uppercase tracking-wider text-[#D4AF37] font-semibold">
              Live Sample Preview ({selectedArtists[0]?.fullName || 'Sample Artist'})
            </div>
            <p className="text-[#F7F3E8] leading-relaxed">{previewText}</p>
          </div>

          <label className="flex items-center gap-2 text-xs text-[#A8A6B3] cursor-pointer">
            <input
              type="checkbox"
              checked={syncAuditionDateToProfile}
              onChange={(e) => setSyncAuditionDateToProfile(e.target.checked)}
              className="accent-[#D4AF37]"
            />
            Also update each artist&apos;s scheduled Audition Date to{' '}
            <span className="font-mono text-[#F3E5AB]">{auditionDate || 'selected date'}</span>
          </label>

          <button
            type="submit"
            disabled={busy || selectedIds.length === 0}
            className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 bkta-gold-gradient text-[#070709] font-bold px-5 py-3 text-xs cursor-pointer hover:brightness-110 disabled:opacity-45"
          >
            <Send className="w-4 h-4" />
            {busy
              ? 'Dispatching & Logging Notifications...'
              : `Send ${channel} Notification to ${selectedIds.length} Artist${selectedIds.length === 1 ? '' : 's'}`}
          </button>
        </form>
      </div>

      {/* Latest Batch Dispatch Queue */}
      {lastBatchResults.length > 0 && (
        <div className="bkta-glass border border-[#D4AF37] p-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h4 className="font-display text-xl font-bold text-[#F3E5AB]">
                Latest Batch Dispatch ({lastBatchResults.length} Recipients)
              </h4>
              <p className="text-xs text-[#A8A6B3]">
                {gatewayMode === 'live_gateway'
                  ? 'Dispatched automatically via configured gateway and saved to artist history.'
                  : `Saved to artist communication history & real-time notifications. Open any recipient below to launch ${channel} directly from desk phone/WhatsApp (${settings.phoneDisplay}).`}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setLastBatchResults([])}
              className="text-xs text-[#A8A6B3] underline cursor-pointer self-start sm:self-center"
            >
              Close Batch View
            </button>
          </div>
          <div className="divide-y divide-[#D4AF37]/15 border border-[#D4AF37]/25 max-h-72 overflow-y-auto">
            {lastBatchResults.map((item) => (
              <div
                key={item.commRef}
                className="p-3 bg-[#070709] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-[#F7F3E8]">
                    {item.fullName}{' '}
                    <span className="font-mono text-[#D4AF37]">({item.artistCode})</span> ·{' '}
                    <span className="font-mono text-[#A8A6B3]">{item.mobile}</span>
                  </div>
                  <div className="text-[11px] text-[#A8A6B3] truncate">
                    {item.personalizedMessage}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span
                    className={`font-mono text-[11px] ${
                      item.deliveryStatus === 'sent'
                        ? 'text-emerald-400'
                        : item.deliveryStatus === 'failed'
                          ? 'text-rose-400'
                          : 'text-[#F3E5AB]'
                    }`}
                  >
                    {item.deliveryStatus.toUpperCase()}
                  </span>
                  {item.deepLink && (
                    <a
                      href={item.deepLink}
                      target="_blank"
                      rel="noreferrer"
                      onClick={() => void markCommSent(item)}
                      className="inline-flex items-center gap-1 bg-emerald-600 text-white px-2.5 py-1.5 text-[11px] font-semibold hover:bg-emerald-500"
                    >
                      <ExternalLink className="w-3 h-3" /> Launch {channel}
                    </a>
                  )}
                  {item.deliveryStatus === 'queued' && (
                    <button
                      type="button"
                      onClick={() => void markCommSent(item)}
                      className="inline-flex items-center gap-1 border border-[#D4AF37]/25 text-[#A8A6B3] px-2 py-1.5 text-[11px] cursor-pointer hover:border-[#D4AF37]"
                    >
                      <CheckCircle2 className="w-3 h-3" /> Mark Sent
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Communication History Log */}
      <div className="bkta-glass border border-[#D4AF37]/25">
        <div className="p-4 sm:p-5 border-b border-[#D4AF37]/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h4 className="font-display text-2xl font-bold text-[#F7F3E8] flex items-center gap-2">
              <History className="w-5 h-5 text-[#D4AF37]" /> Artist Communication History (
              {filteredHistory.length})
            </h4>
            <p className="text-xs text-[#A8A6B3]">
              Permanent log of WhatsApp and SMS audition alerts sent to artists.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              value={historyFilter}
              onChange={(e) => setHistoryFilter(e.target.value)}
              placeholder="Search artist, code, mobile..."
              className="bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
            />
            <select
              value={historyChannel}
              onChange={(e) => setHistoryChannel(e.target.value as 'ALL' | NotificationChannel)}
              className="bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
            >
              <option value="ALL">All Channels</option>
              <option value="WhatsApp">WhatsApp</option>
              <option value="SMS">SMS</option>
            </select>
          </div>
        </div>

        {/* Mobile Cards */}
        <div className="md:hidden divide-y divide-[#D4AF37]/15">
          {filteredHistory.length === 0 ? (
            <div className="p-6 text-center text-xs text-[#A8A6B3]">
              No communication history recorded yet.
            </div>
          ) : (
            filteredHistory.map((c) => (
              <div key={c.commRef} className="p-4 text-xs space-y-1.5">
                <div className="flex items-center justify-between gap-2 font-mono">
                  <span className="text-[#D4AF37]">{c.sentAtLabel}</span>
                  <span
                    className={
                      c.deliveryStatus === 'sent'
                        ? 'text-emerald-400'
                        : c.deliveryStatus === 'failed'
                          ? 'text-rose-400'
                          : 'text-[#F3E5AB]'
                    }
                  >
                    {c.channel} · {c.deliveryStatus.toUpperCase()}
                  </span>
                </div>
                <div className="font-semibold text-[#F7F3E8]">
                  {c.artistName} <span className="font-mono text-[#D4AF37]">({c.artistCode})</span>
                </div>
                <div className="text-[11px] font-mono text-[#A8A6B3]">
                  Mobile: {c.recipientMobile || 'N/A'}
                  {c.auditionDate ? ` · Audition: ${c.auditionDate}` : ''}
                </div>
                <p className="text-[11px] text-[#A8A6B3]">{c.messageBody}</p>
              </div>
            ))
          )}
        </div>

        {/* Desktop Table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#D4AF37]/20 text-[#A8A6B3] uppercase tracking-wider">
              <tr>
                <th className="p-3">Sent At</th>
                <th className="p-3">Artist</th>
                <th className="p-3">Channel</th>
                <th className="p-3">Mobile</th>
                <th className="p-3">Audition Date</th>
                <th className="p-3">Status</th>
                <th className="p-3">Message Logged</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#D4AF37]/15">
              {filteredHistory.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-6 text-center text-[#A8A6B3]">
                    No communication history recorded yet.
                  </td>
                </tr>
              ) : (
                filteredHistory.map((c) => (
                  <tr key={c.commRef} className="hover:bg-[#111116]/60">
                    <td className="p-3 font-mono whitespace-nowrap text-[#A8A6B3]">
                      {c.sentAtLabel}
                    </td>
                    <td className="p-3 whitespace-nowrap">
                      <div className="font-semibold text-[#F7F3E8]">{c.artistName}</div>
                      <div className="font-mono text-[11px] text-[#D4AF37]">{c.artistCode}</div>
                    </td>
                    <td className="p-3 whitespace-nowrap">{c.channel}</td>
                    <td className="p-3 font-mono whitespace-nowrap">
                      {c.recipientMobile || 'N/A'}
                    </td>
                    <td className="p-3 font-mono whitespace-nowrap text-[#F3E5AB]">
                      {c.auditionDate || '—'}
                    </td>
                    <td className="p-3 whitespace-nowrap">
                      <span
                        className={`font-mono text-[11px] ${
                          c.deliveryStatus === 'sent'
                            ? 'text-emerald-400'
                            : c.deliveryStatus === 'failed'
                              ? 'text-rose-400'
                              : 'text-[#F3E5AB]'
                        }`}
                      >
                        {c.deliveryStatus.toUpperCase()}
                      </span>
                    </td>
                    <td className="p-3 max-w-md text-[#A8A6B3]">{c.messageBody}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
