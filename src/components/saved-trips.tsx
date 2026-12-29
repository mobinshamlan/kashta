"use client";

import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { useSyncExternalStore } from "react";
import { getDestination } from "@/lib/destinations";
import { formatNight } from "@/lib/i18n";
import { NO_TRIPS, removeTrip, subscribeTrips, tripsSnapshot, type TripCard } from "@/lib/saved-trips";
import { useI18n } from "./locale-provider";

/** Saved trips whose night is still ahead, soonest first (this browser only). */
export function useSavedTrips(): TripCard[] {
  return JSON.parse(useSyncExternalStore(subscribeTrips, tripsSnapshot, () => NO_TRIPS)) as TripCard[];
}

/** The landing's way back to a saved plan. Nothing shows until there is one. */
export function SavedTrips({ onOpen }: { onOpen: (query: string) => void }) {
  const { locale, dict } = useI18n();
  const t = dict.home.trips;
  const trips = useSavedTrips();
  const Forward = locale === "ar" ? ChevronLeft : ChevronRight;
  if (!trips.length) return null;
  return (
    <section className="saved-trips" aria-labelledby="saved-trips-title">
      <h2 id="saved-trips-title" className="saved-trips-title">{trips.length > 1 ? t.many : t.next}</h2>
      <ul>
        {trips.map((trip) => {
          const name = getDestination(trip.slug)!.name[locale];
          return (
            <li key={`${trip.slug}|${trip.night}`} className="saved-trip">
              <a
                href={`/?${trip.query}`}
                className="saved-trip-open"
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                  e.preventDefault();
                  onOpen(trip.query);
                }}
              >
                <span className="min-w-0 flex-1">
                  <span className="saved-trip-name">{name}</span>
                  <span className="saved-trip-meta">{formatNight(trip.night, locale)}{trip.items.length > 0 && <> · {t.ready(trip.ready, trip.items.length)}</>}</span>
                </span>
                <Forward aria-hidden size={18} />
              </a>
              <button type="button" className="saved-trip-remove" aria-label={t.removeNamed(name)} onClick={() => removeTrip(trip.slug, trip.night)}><X aria-hidden size={16} /></button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
