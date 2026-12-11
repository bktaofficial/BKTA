export const PUBLIC_SHARED_APP_URL =
  'https://ais-pre-5oq7xwzy3amyz5ilecvtx6-994822453042.asia-southeast1.run.app';

export function normalizeOrigin(rawOrigin?: string | null): string {
  const clean = (rawOrigin || '').trim().replace(/\/+$/, '');
  if (!clean || clean.includes('MY_APP_URL') || !clean.startsWith('http')) {
    return PUBLIC_SHARED_APP_URL;
  }
  return clean;
}

/**
 * Always returns the currently active live origin so "Open in New Tab", QR codes,
 * and registration/verification links work immediately during free testing AND
 * automatically resolve to the custom domain / Render / Firebase / Cloud Run URL once hosted.
 */
export function getPublicShareOrigin(): string {
  if (typeof window === 'undefined') {
    return PUBLIC_SHARED_APP_URL;
  }
  return normalizeOrigin(window.location.origin);
}

export function buildPublicEntryLinks(origin = getPublicShareOrigin()) {
  const base = normalizeOrigin(origin);
  return {
    base,
    home: `${base}/#home`,
    register: `${base}/#register`,
    production: `${base}/#production`,
    verify: `${base}/#verify`,
    login: `${base}/#login`,
    androidZip: `${base}/api/android/project.zip`,
  };
}
