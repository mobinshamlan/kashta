import { getDestination } from "./destinations";
import { riyadhToday } from "./nights";
import type { Experience } from "./types";

/**
 * Trips the visitor saved, kept in this browser only. A trip is its plan link (the address of
 * step 4) plus what the landing needs to name it; the forecast is always fetched fresh.
 */
export type SavedTrip = {
  slug: string;
  night: string;
  mode: Experience;
  /** The plan's own address parameters, without "?". Never carries the visitor's location. */
  query: string;
  /** The checklist rows shown in the plan, to count what is ready. */
  items: string[];
};
export type TripCard = SavedTrip & { ready: number };

const KEY = "kashta:trips:v1";
const CHANGED = "kashta:trips-changed";
const MAX_TRIPS = 6;

/** Shared with the place page's checklist, so a tick made in one place shows in the other. */
export const checklistKey = (slug: string, night: string) => `kashta:checklist:${slug}:${night}`;

const isDate = (s: string) => {
  const d = new Date(`${s}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};
/** The plan link opens what the card says: the same place, night and activity. */
const matchesLink = (t: Pick<SavedTrip, "slug" | "night" | "mode" | "query">) => {
  const q = new URLSearchParams(t.query);
  return q.get("place") === t.slug && q.get("night") === t.night && q.get("mode") === t.mode;
};

/** Valid trips whose night hasn't passed, soonest first. Anything unreadable is dropped. */
export function parseTrips(raw: string | null, today = riyadhToday()): SavedTrip[] {
  try {
    const list: unknown = JSON.parse(raw ?? "[]");
    if (!Array.isArray(list)) return [];
    return list
      .filter((x): x is SavedTrip => {
        const t = x as Partial<SavedTrip> | null;
        return !!t && typeof t.slug === "string" && !!getDestination(t.slug)
          && typeof t.night === "string" && /^\d{4}-\d{2}-\d{2}$/.test(t.night) && isDate(t.night) && t.night >= today
          && (t.mode === "kashta" || t.mode === "stars") && typeof t.query === "string"
          && matchesLink(t as SavedTrip)
          && Array.isArray(t.items) && t.items.every((i) => typeof i === "string");
      })
      .sort((a, b) => a.night.localeCompare(b.night));
  } catch {
    return [];
  }
}

/** The list with this trip added, or brought up to date if its place and night are already saved. */
export function withTrip(trips: SavedTrip[], trip: SavedTrip): SavedTrip[] {
  const rest = trips.filter((t) => t.slug !== trip.slug || t.night !== trip.night);
  return [trip, ...rest].slice(0, MAX_TRIPS);
}

function read(): SavedTrip[] {
  try {
    return parseTrips(window.localStorage.getItem(KEY));
  } catch {
    return [];
  }
}
/** False when the browser won't store anything (private mode, storage full). */
function write(trips: SavedTrip[]): boolean {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(trips));
  } catch {
    return false;
  }
  window.dispatchEvent(new Event(CHANGED));
  return true;
}
export const saveTrip = (trip: SavedTrip) => write(withTrip(read(), trip));
export const removeTrip = (slug: string, night: string) => write(read().filter((t) => t.slug !== slug || t.night !== night));

/* For useSyncExternalStore: the trips with their ready counts, as one comparable string. */
export function subscribeTrips(cb: () => void) {
  window.addEventListener(CHANGED, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(CHANGED, cb);
    window.removeEventListener("storage", cb);
  };
}
export function tripsSnapshot(): string {
  return JSON.stringify(read().map((t): TripCard => {
    let ticked: unknown = [];
    try {
      ticked = JSON.parse(window.localStorage.getItem(checklistKey(t.slug, t.night)) ?? "[]");
    } catch {
      /* no ticks */
    }
    return { ...t, ready: Array.isArray(ticked) ? t.items.filter((i) => ticked.includes(i)).length : 0 };
  }));
}
export const NO_TRIPS = "[]";
