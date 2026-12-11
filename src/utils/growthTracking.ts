import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { db } from '../firebase';
import { type TrafficEventType } from '../types/bkta';
import {
  extractUtmFromLocation,
  type UtmAttribution,
} from '../utils/growthMetrics';

const UTM_STORAGE_KEY = 'bkta_utm_attribution_v1';
const VISITOR_SESSION_KEY = 'bkta_visitor_session_v1';
const PAGE_VIEW_DEDUPE_MS = 20_000;
const recentPageViewSent = new Map<string, number>();

export function getOrCreateVisitorSessionId(): string {
  try {
    const existing = window.sessionStorage.getItem(VISITOR_SESSION_KEY);
    if (existing && /^[a-zA-Z0-9_-]{6,64}$/.test(existing)) {
      return existing;
    }
    const next = `vis_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    window.sessionStorage.setItem(VISITOR_SESSION_KEY, next);
    return next;
  } catch {
    return `vis_${Date.now().toString(36)}`;
  }
}

export function captureAttributionFromWindow(): UtmAttribution {
  const nowIso = new Date().toISOString();
  if (typeof window === 'undefined') {
    return { source: 'direct', campaign: '', capturedAt: nowIso };
  }

  const fromUrl = extractUtmFromLocation(window.location.search, window.location.hash);
  if (fromUrl) {
    const record: UtmAttribution = {
      source: fromUrl.source,
      campaign: fromUrl.campaign,
      medium: fromUrl.medium,
      landingHash: fromUrl.landingHash,
      capturedAt: nowIso,
    };
    try {
      window.localStorage.setItem(UTM_STORAGE_KEY, JSON.stringify(record));
    } catch {
      // Ignore storage error
    }
    return record;
  }

  try {
    const stored = window.localStorage.getItem(UTM_STORAGE_KEY);
    if (stored) {
      const parsed = JSON.parse(stored) as UtmAttribution;
      if (parsed && typeof parsed.source === 'string') {
        return parsed;
      }
    }
  } catch {
    // Ignore parse error
  }

  return { source: 'direct', campaign: '', capturedAt: nowIso };
}

export async function trackTrafficEvent(
  eventType: TrafficEventType,
  options?: {
    pageHash?: string;
    city?: string;
    area?: string;
  }
): Promise<void> {
  if (typeof window === 'undefined') return;
  const pageHash = (options?.pageHash || window.location.hash || '#home').split('?')[0].slice(0, 80);

  if (eventType === 'page_view') {
    const last = recentPageViewSent.get(pageHash) || 0;
    if (Date.now() - last < PAGE_VIEW_DEDUPE_MS) return;
    recentPageViewSent.set(pageHash, Date.now());
  }

  const attr = captureAttributionFromWindow();
  const sessionId = getOrCreateVisitorSessionId();
  const dateKey = new Date().toISOString().slice(0, 10);

  try {
    await addDoc(collection(db, 'site_traffic_events'), {
      sessionId,
      eventType,
      pageHash,
      source: (attr.source || 'direct').slice(0, 60),
      campaign: (attr.campaign || '').slice(0, 100),
      ...(options?.city ? { city: options.city.slice(0, 80) } : {}),
      ...(options?.area ? { area: options.area.slice(0, 80) } : {}),
      dateKey,
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking analytics write
  }
}
