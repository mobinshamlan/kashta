import { ORIGINS, distanceKm } from "./destinations";
import { CITY_IDS, type CityId, type LatLon } from "./types";

/**
 * "Use my location": the visitor's own starting point. Coordinates are rounded to 2 decimals
 * (about 1 km) on the device before they are stored or sent, never logged, and never put in a link.
 */

/** A generous box around Saudi Arabia and its Gulf neighbours. Anything outside falls back to a city. */
export const ORIGIN_BOUNDS = { minLat: 12, maxLat: 33, minLon: 34, maxLon: 60 } as const;

export function roundOrigin(p: LatLon): LatLon {
  const r = (n: number) => Math.round(n * 100) / 100;
  return { lat: r(p.lat), lon: r(p.lon) };
}

export function inSupportedArea(p: LatLon): boolean {
  const b = ORIGIN_BOUNDS;
  return Number.isFinite(p.lat) && Number.isFinite(p.lon) && p.lat >= b.minLat && p.lat <= b.maxLat && p.lon >= b.minLon && p.lon <= b.maxLon;
}

/** The listed city closest to a point, by straight-line distance. */
export function nearestCity(p: LatLon): CityId {
  let best: CityId = CITY_IDS[0];
  let bestKm = Infinity;
  for (const c of CITY_IDS) {
    const km = distanceKm(ORIGINS[c], p);
    if (km < bestKm) { best = c; bestKm = km; }
  }
  return best;
}

/** Where drive times are measured from: the visitor's location when they chose it, else the city. */
export function startOf(p: { city: CityId; origin?: LatLon | null }): CityId | LatLon {
  return p.origin ?? p.city;
}

/** A stored or received origin, if it is a usable, rounded point in the supported area. */
export function cleanOrigin(value: unknown): LatLon | null {
  if (typeof value !== "object" || value === null) return null;
  const { lat, lon } = value as Record<string, unknown>;
  if (typeof lat !== "number" || typeof lon !== "number") return null;
  const p = roundOrigin({ lat, lon });
  return inSupportedArea(p) ? p : null;
}

export const sameOrigin = (a?: LatLon | null, b?: LatLon | null) => (a ?? null) === (b ?? null) || (!!a && !!b && a.lat === b.lat && a.lon === b.lon);

/** A short key for caches and memo keys; empty when no location is used. */
export const originKey = (p?: LatLon | null) => (p ? `${p.lat},${p.lon}` : "");
