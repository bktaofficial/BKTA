export type KarachiZone =
  | 'Karachi East'
  | 'Karachi Central'
  | 'Karachi South'
  | 'Karachi Korangi / Malir / West'
  | 'Other / Unspecified';

export const KARACHI_ZONE_AREAS: Record<Exclude<KarachiZone, 'Other / Unspecified'>, string[]> = {
  'Karachi East': [
    'Gulshan-e-Iqbal',
    'Gulistan-e-Johar',
    'PECHS',
    'Bahadurabad',
    'Tariq Road',
    'Shah Faisal',
  ],
  'Karachi Central': [
    'Federal B Area',
    'North Nazimabad',
    'Nazimabad',
    'North Karachi',
    'Liaquatabad',
  ],
  'Karachi South': ['DHA', 'Clifton', 'Saddar', 'Garden', 'Bath Island'],
  'Karachi Korangi / Malir / West': [
    'Malir',
    'Korangi',
    'Landhi',
    'Scheme 33',
    'SITE / Orangi',
    'Other Karachi Area',
  ],
};

export const KARACHI_AREA_OPTIONS: string[] = [
  ...KARACHI_ZONE_AREAS['Karachi East'],
  ...KARACHI_ZONE_AREAS['Karachi Central'],
  ...KARACHI_ZONE_AREAS['Karachi South'],
  ...KARACHI_ZONE_AREAS['Karachi Korangi / Malir / West'],
];

export function getKarachiZone(area?: string): KarachiZone {
  const clean = (area || '').trim().toLowerCase();
  if (!clean) return 'Other / Unspecified';
  for (const [zone, areas] of Object.entries(KARACHI_ZONE_AREAS)) {
    if (areas.some((a) => clean === a.toLowerCase() || clean.includes(a.toLowerCase()))) {
      return zone as KarachiZone;
    }
  }
  return 'Other / Unspecified';
}

export interface ParsedHeightResult {
  valid: boolean;
  heightFeet: string;
  heightCm: number;
  error?: string;
}

/**
 * Parses Pakistani / US height input in feet.inches format (e.g. "5.7" = 5 ft 7 in, "5.11" = 5 ft 11 in)
 * and computes rounded centimeters while keeping canonical feet.inches text for exact round-trip display.
 */
export function parseHeightFeetInput(raw: string | number | undefined | null): ParsedHeightResult {
  const str = String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/\b(ft|feet|foot|in|inches)\b/g, '')
    .replace(/["”]/g, '')
    .replace(/[’']/g, '.')
    .replace(/\s+/g, '.')
    .replace(/\.+/g, '.')
    .replace(/^\.+|\.+$/g, '');

  if (!str) {
    return { valid: false, heightFeet: '', heightCm: 0, error: 'Height in feet is required (e.g. 5.7).' };
  }

  const match = /^(\d{1,2})(?:\.(\d{1,2}))?$/.exec(str);
  if (!match) {
    return {
      valid: false,
      heightFeet: '',
      heightCm: 0,
      error: 'Enter height in feet format like 5.7 or 5.10 (feet 2–8, inches 0–11).',
    };
  }

  const feet = Number(match[1]);
  const inches = match[2] !== undefined ? Number(match[2]) : 0;

  if (!Number.isInteger(feet) || feet < 2 || feet > 8) {
    return {
      valid: false,
      heightFeet: '',
      heightCm: 0,
      error: 'Feet value must be between 2 and 8 (e.g. 5.7).',
    };
  }

  if (!Number.isInteger(inches) || inches < 0 || inches > 11) {
    return {
      valid: false,
      heightFeet: '',
      heightCm: 0,
      error: 'Inches part after dot must be 0 to 11 (e.g. 5.7 for 5 ft 7 in, 5.11 for 5 ft 11 in).',
    };
  }

  const totalInches = feet * 12 + inches;
  const heightCm = Math.min(250, Math.max(40, Math.round(totalInches * 2.54)));
  const heightFeet = `${feet}.${inches}`;

  return { valid: true, heightFeet, heightCm };
}

export function cmToFeetDisplay(heightCm?: number): string {
  if (!heightCm || !Number.isFinite(heightCm) || heightCm < 40) return '';
  const totalInches = Math.round(heightCm / 2.54);
  const feet = Math.floor(totalInches / 12);
  const inches = totalInches % 12;
  return `${feet}.${inches}`;
}

export function formatHeightDisplay(heightFeet?: string | number, heightCm?: number): string {
  const cleanFeet = String(heightFeet ?? '').trim();
  if (cleanFeet) return `${cleanFeet} ft`;
  const converted = cmToFeetDisplay(heightCm);
  return converted ? `${converted} ft` : '';
}

export interface UtmAttribution {
  source: string;
  campaign: string;
  medium?: string;
  landingHash?: string;
  capturedAt: string;
}

export function extractUtmFromLocation(
  search: string,
  hash: string
): Omit<UtmAttribution, 'capturedAt'> | null {
  const readParams = (qs: string) => {
    try {
      return new URLSearchParams(qs);
    } catch {
      return new URLSearchParams();
    }
  };

  const searchParams = readParams(search.startsWith('?') ? search.slice(1) : search);
  const hashQueryIndex = hash.indexOf('?');
  const hashParams = readParams(hashQueryIndex >= 0 ? hash.slice(hashQueryIndex + 1) : '');

  const rawSource =
    searchParams.get('utm_source') ||
    searchParams.get('source') ||
    hashParams.get('utm_source') ||
    hashParams.get('source') ||
    '';

  const rawCampaign =
    searchParams.get('utm_campaign') ||
    searchParams.get('campaign') ||
    hashParams.get('utm_campaign') ||
    hashParams.get('campaign') ||
    '';

  const rawMedium =
    searchParams.get('utm_medium') || hashParams.get('utm_medium') || '';

  if (!rawSource.trim() && !rawCampaign.trim()) return null;

  return {
    source: (rawSource.trim() || 'direct').toLowerCase().slice(0, 60),
    campaign: rawCampaign.trim().slice(0, 100),
    medium: rawMedium.trim().slice(0, 60),
    landingHash: hash.split('?')[0].slice(0, 80),
  };
}

export interface AttributionPerformanceInput {
  leadsCount: number;
  registrationsCount: number;
  paidRegistrationsCount: number;
  attributedRevenuePkr: number;
  adSpendPkr: number;
}

export interface AttributionPerformanceMetrics {
  cplPkr: number | null;
  cpaPkr: number | null;
  roas: number | null;
  conversionRatePct: number;
  paidConversionPct: number;
}

/**
 * Pure financial marketing calculation returning null (displayed as "N/A") when denominators are zero,
 * preventing misleading 0/NaN distortions.
 */
export function computeCampaignPerformance(
  input: AttributionPerformanceInput
): AttributionPerformanceMetrics {
  const leads = Math.max(0, Number(input.leadsCount) || 0);
  const regs = Math.max(0, Number(input.registrationsCount) || 0);
  const paid = Math.max(0, Number(input.paidRegistrationsCount) || 0);
  const rev = Math.max(0, Number(input.attributedRevenuePkr) || 0);
  const spend = Math.max(0, Number(input.adSpendPkr) || 0);

  return {
    cplPkr: leads > 0 ? Math.round((spend / leads) * 100) / 100 : null,
    cpaPkr: paid > 0 ? Math.round((spend / paid) * 100) / 100 : null,
    roas: spend > 0 ? Math.round((rev / spend) * 100) / 100 : null,
    conversionRatePct: leads > 0 ? Math.round((regs / leads) * 1000) / 10 : 0,
    paidConversionPct: regs > 0 ? Math.round((paid / regs) * 1000) / 10 : 0,
  };
}

export function formatMetricOrNa(
  value: number | null | undefined,
  formatter?: (val: number) => string
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return 'N/A';
  }
  return formatter ? formatter(value) : String(value);
}

/**
 * Deduplicates confirmed revenue transactions by txRef / doc id so artist registration fees
 * are never double-counted across campaign/channel attribution or profit dashboards.
 */
export function deduplicateCompletedRevenuePkr<
  T extends { id?: string; txRef?: string; direction?: string; status?: string; amountPkr?: number }
>(transactions: T[]): number {
  const seenRefs = new Set<string>();
  let total = 0;
  for (const tx of transactions) {
    if (tx.direction !== 'inflow' || tx.status !== 'completed') continue;
    const key = (tx.txRef || tx.id || '').trim();
    if (key) {
      if (seenRefs.has(key)) continue;
      seenRefs.add(key);
    }
    const amt = Number(tx.amountPkr);
    if (Number.isFinite(amt) && amt > 0) {
      total += amt;
    }
  }
  return Math.round(total);
}

export function isDuplicateLeadPhone(
  phone: string,
  existingPhones: string[]
): boolean {
  const normalize = (p: string) => {
    const digits = p.replace(/\D/g, '');
    if (digits.startsWith('92') && digits.length >= 12) return `0${digits.slice(2, 12)}`;
    if (digits.startsWith('3') && digits.length === 10) return `0${digits}`;
    return digits;
  };
  const target = normalize(phone);
  if (target.length < 7) return false;
  return existingPhones.some((existing) => normalize(existing) === target);
}
