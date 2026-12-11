import { useEffect, useRef, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useAdvancedMarkerRef,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { ExternalLink, MapPin, Navigation } from 'lucide-react';
import { useCompanySettings } from '../../context/CompanySettingsContext';
import { BKTA_AGENCY_INFO } from '../../types/bkta';

interface LatLngLiteral {
  lat: number;
  lng: number;
}

interface MapsLatLng {
  lat: () => number;
  lng: () => number;
}

interface MapsPolyline {
  getMap?: () => unknown;
  setMap: (map: unknown | null) => void;
  setOptions: (options: {
    strokeColor?: string;
    strokeOpacity?: number;
    strokeWeight?: number;
  }) => void;
}

interface MapsLatLngBounds {
  extend: (pt: MapsLatLng) => void;
}

interface MapsRoute {
  path?: MapsLatLng[];
  distanceMeters?: number;
  durationMillis?: number;
  viewport?: unknown;
  createPolylines: () => MapsPolyline[];
}

interface MapsRoutesLibrary {
  Route: {
    computeRoutes: (req: {
      origin: LatLngLiteral;
      destination: LatLngLiteral;
      travelMode: unknown;
      fields: string[];
    }) => Promise<{ routes?: MapsRoute[] }>;
  };
}

interface MapsGlobalNamespace {
  maps?: {
    TravelMode?: { DRIVING?: unknown };
    LatLngBounds?: new () => MapsLatLngBounds;
  };
}

const CITY_CENTER_COORDS: Record<string, LatLngLiteral> = {
  Karachi: { lat: 24.9180, lng: 67.0971 },
  Lahore: { lat: 31.5204, lng: 74.3587 },
  Islamabad: { lat: 33.6844, lng: 73.0479 },
  Rawalpindi: { lat: 33.5651, lng: 73.0169 },
  Hyderabad: { lat: 25.3960, lng: 68.3578 },
  Multan: { lat: 30.1575, lng: 71.5249 },
  Faisalabad: { lat: 31.4504, lng: 73.1350 },
  Peshawar: { lat: 34.0151, lng: 71.5249 },
  Quetta: { lat: 30.1798, lng: 66.9750 },
};

const ORIGIN_PRESETS: { id: string; label: string; coords: LatLngLiteral }[] = [
  { id: 'clifton', label: 'Clifton / Sea View, Karachi', coords: { lat: 24.8138, lng: 67.0300 } },
  { id: 'saddar', label: 'Saddar / I.I. Chundrigar Rd', coords: { lat: 24.8532, lng: 67.0160 } },
  { id: 'airport', label: 'Jinnah Intl Airport / Shahrah-e-Faisal', coords: { lat: 24.9008, lng: 67.1681 } },
  { id: 'nazimabad', label: 'North Nazimabad (Hyderi)', coords: { lat: 24.9389, lng: 67.0434 } },
  { id: 'dha', label: 'DHA Phase 6, Karachi', coords: { lat: 24.8012, lng: 67.0642 } },
];

function computePathDistanceMeters(path: MapsLatLng[]): number {
  let total = 0;
  for (let i = 1; i < path.length; i++) {
    const p1 = path[i - 1];
    const p2 = path[i];
    const toRad = (deg: number) => (deg * Math.PI) / 180;
    const R = 6371000;
    const dLat = toRad(p2.lat() - p1.lat());
    const dLng = toRad(p2.lng() - p1.lng());
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(p1.lat())) *
        Math.cos(toRad(p2.lat())) *
        Math.sin(dLng / 2) *
        Math.sin(dLng / 2);
    total += 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }
  return total;
}

function isQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return /429|RESOURCE_EXHAUSTED|OVER_QUERY_LIMIT|OverQuota|QuotaExceeded/i.test(msg);
}

interface RouteOverlayProps {
  origin: LatLngLiteral;
  destination: LatLngLiteral;
  enabled: boolean;
  onSummary: (summary: string | null) => void;
}

function RoutesPolylineOverlay({ origin, destination, enabled, onSummary }: RouteOverlayProps) {
  const map = useMap();
  const routesLib = useMapsLibrary('routes') as unknown as MapsRoutesLibrary | null;
  const polylinesRef = useRef<MapsPolyline[]>([]);
  const inFlightRef = useRef<{
    key: string;
    promise: Promise<{ routes?: MapsRoute[] }>;
  } | null>(null);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const onSummaryRef = useRef(onSummary);
  onSummaryRef.current = onSummary;

  const originLat = origin.lat;
  const originLng = origin.lng;
  const destLat = destination.lat;
  const destLng = destination.lng;

  useEffect(() => {
    if (!enabled || !map || !routesLib) {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      if (!enabled) {
        lastFetchedKeyRef.current = null;
        onSummaryRef.current(null);
      }
      return;
    }

    const requestKey = `${originLat.toFixed(5)},${originLng.toFixed(5)}->${destLat.toFixed(5)},${destLng.toFixed(5)}:DRIVING`;
    if (lastFetchedKeyRef.current === requestKey) {
      polylinesRef.current.forEach((p) => {
        if (!p.getMap || p.getMap() !== map) {
          p.setMap(map);
        }
      });
      return;
    }

    const gMaps = (window as unknown as { google?: MapsGlobalNamespace }).google?.maps;
    let cancelled = false;
    let activePromise: Promise<{ routes?: MapsRoute[] }>;

    if (inFlightRef.current?.key === requestKey) {
      activePromise = inFlightRef.current.promise;
    } else {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      lastFetchedKeyRef.current = null;

      activePromise = routesLib.Route.computeRoutes({
        origin: { lat: originLat, lng: originLng },
        destination: { lat: destLat, lng: destLng },
        travelMode: gMaps?.TravelMode?.DRIVING ?? 'DRIVING',
        fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
      });
      inFlightRef.current = { key: requestKey, promise: activePromise };
    }

    activePromise
      .then((res) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;

        const route = res.routes?.[0];
        if (!route) {
          onSummaryRef.current('No driving route returned for this pair.');
          return;
        }
        const created = route.createPolylines();
        created.forEach((line) => {
          line.setOptions({
            strokeColor: '#D4AF37',
            strokeOpacity: 0.92,
            strokeWeight: 5,
          });
          line.setMap(map);
        });
        polylinesRef.current = created;

        const pathPoints = route.path || [];
        if (route.viewport) {
          map.fitBounds(route.viewport as Parameters<typeof map.fitBounds>[0], 48);
        } else if (pathPoints.length > 0 && gMaps?.LatLngBounds) {
          const bounds = new gMaps.LatLngBounds();
          pathPoints.forEach((pt) => bounds.extend(pt));
          map.fitBounds(bounds as unknown as Parameters<typeof map.fitBounds>[0], 48);
        }

        const meters =
          typeof route.distanceMeters === 'number' && route.distanceMeters > 0
            ? route.distanceMeters
            : pathPoints.length > 0
              ? computePathDistanceMeters(pathPoints)
              : 0;
        const durationMin =
          typeof route.durationMillis === 'number' && route.durationMillis > 0
            ? Math.max(1, Math.round(route.durationMillis / 60000))
            : null;

        if (meters > 0) {
          const distKm = (meters / 1000).toFixed(1);
          onSummaryRef.current(
            durationMin !== null
              ? `Driving route plotted (~${distKm} km · ~${durationMin} min)`
              : `Driving route plotted (~${distKm} km)`
          );
        } else {
          onSummaryRef.current('Driving route plotted.');
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;
        if (isQuotaError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        const msg = err instanceof Error ? err.message : 'Unable to compute route.';
        onSummaryRef.current(`Route lookup error: ${msg}`);
      });

    return () => {
      cancelled = true;
    };
  }, [enabled, map, routesLib, originLat, originLng, destLat, destLng]);

  useEffect(() => {
    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, []);

  return null;
}

export interface BktaLocationMapProps {
  title?: string;
  address?: string;
  city?: string;
  heightClass?: string;
  enableRoutePlanner?: boolean;
}

export function BktaLocationMap({
  title,
  address,
  city = 'Karachi',
  heightClass = 'h-[340px]',
  enableRoutePlanner = true,
}: BktaLocationMapProps) {
  const { settings } = useCompanySettings();
  const resolvedTitle = title || `${settings.agencyName} — Karachi Head Office`;
  const resolvedAddress = address || settings.headOfficeAddress;
  const apiKey = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim() || '';
  const targetCoords = CITY_CENTER_COORDS[city] || BKTA_AGENCY_INFO.officeCoords;

  const [infoOpen, setInfoOpen] = useState(true);
  const [selectedOriginId, setSelectedOriginId] = useState<string>('saddar');
  const [showRoute, setShowRoute] = useState(false);
  const [routeSummary, setRouteSummary] = useState<string | null>(null);
  const [markerRef, markerAnchor] = useAdvancedMarkerRef();

  const selectedOrigin =
    ORIGIN_PRESETS.find((o) => o.id === selectedOriginId)?.coords || ORIGIN_PRESETS[1].coords;

  const googleMapsSearchUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    `${resolvedAddress}, ${city}, Pakistan`
  )}`;

  if (!apiKey) {
    return (
      <div className="bg-[#070709] border border-[#D4AF37]/30 p-5 space-y-3 text-xs">
        <div className="flex items-start gap-2.5 text-[#F3E5AB]">
          <MapPin className="w-4 h-4 shrink-0 mt-0.5 text-[#D4AF37]" />
          <div>
            <div className="font-semibold text-sm text-[#F7F3E8]">{resolvedTitle}</div>
            <p className="text-[#A8A6B3] mt-1">{resolvedAddress}</p>
            <p className="text-[#D4AF37] font-mono mt-1">{settings.phoneDisplay}</p>
          </div>
        </div>
        <a
          href={googleMapsSearchUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 border border-[#D4AF37] px-3 py-1.5 text-xs font-semibold text-[#F3E5AB] hover:bg-[#D4AF37]/10"
        >
          <ExternalLink className="w-3.5 h-3.5" /> Open in Google Maps
        </a>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {enableRoutePlanner && (
        <div className="bg-[#070709] border border-[#D4AF37]/25 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[#A8A6B3]">Route from:</span>
            <select
              value={selectedOriginId}
              onChange={(e) => {
                setSelectedOriginId(e.target.value);
                if (!showRoute) setShowRoute(true);
              }}
              className="bg-[#111116] border border-[#D4AF37]/30 px-2.5 py-1.5 text-xs text-[#F7F3E8]"
            >
              {ORIGIN_PRESETS.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setShowRoute((prev) => !prev)}
              className={`min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border cursor-pointer ${
                showRoute
                  ? 'bkta-gold-gradient border-[#D4AF37]'
                  : 'bg-[#111116] text-[#F3E5AB] border-[#D4AF37]/40 hover:border-[#D4AF37]'
              }`}
            >
              <Navigation className="w-3.5 h-3.5" />
              {showRoute ? 'Hide Driving Route' : 'Show Route to Location'}
            </button>
          </div>
          <div className="flex items-center gap-3">
            {routeSummary && <span className="font-mono text-[11px] text-[#F3E5AB]">{routeSummary}</span>}
            <a
              href={googleMapsSearchUrl}
              target="_blank"
              rel="noreferrer"
              className="text-[#D4AF37] hover:text-[#F3E5AB] inline-flex items-center gap-1 whitespace-nowrap"
            >
              <ExternalLink className="w-3 h-3" /> Open App
            </a>
          </div>
        </div>
      )}

      <div className={`w-full ${heightClass} border border-[#D4AF37]/35 overflow-hidden bg-[#111116]`}>
        <APIProvider apiKey={apiKey} language="en" region="PK">
          <GoogleMap
            defaultCenter={targetCoords}
            defaultZoom={15}
            mapId="DEMO_MAP_ID"
            internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
            style={{ width: '100%', height: '100%' }}
            gestureHandling="cooperative"
          >
            <AdvancedMarker
              ref={markerRef}
              position={targetCoords}
              onClick={() => setInfoOpen((prev) => !prev)}
              title={resolvedTitle}
            >
              <Pin background="#D4AF37" borderColor="#070709" glyphColor="#070709" />
            </AdvancedMarker>

            {showRoute && (
              <AdvancedMarker position={selectedOrigin} title="Selected Starting Point">
                <Pin background="#0B0B0F" borderColor="#F3E5AB" glyphColor="#F3E5AB" />
              </AdvancedMarker>
            )}

            {infoOpen && (
              <InfoWindow
                anchor={markerAnchor}
                position={!markerAnchor ? targetCoords : undefined}
                onCloseClick={() => setInfoOpen(false)}
              >
                <div className="text-[#070709] p-1 max-w-[230px] space-y-1">
                  <div className="font-bold text-xs">{resolvedTitle}</div>
                  <div className="text-[11px] leading-snug">{resolvedAddress}</div>
                  <div className="font-mono text-[11px] font-semibold">
                    {settings.phoneDisplay}
                  </div>
                </div>
              </InfoWindow>
            )}

            <RoutesPolylineOverlay
              origin={selectedOrigin}
              destination={targetCoords}
              enabled={showRoute}
              onSummary={setRouteSummary}
            />
          </GoogleMap>
        </APIProvider>
      </div>
    </div>
  );
}
