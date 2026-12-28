"use client";

import { useMemo, useSyncExternalStore } from "react";
import { estimateDrive } from "@/lib/destinations";
import { approxHours, startName } from "@/lib/i18n";
import { loadPrefs } from "@/lib/prefs-storage";
import type { CityId, LatLon } from "@/lib/types";
import { useI18n } from "./locale-provider";

const subscribeNever = () => () => {};

/**
 * The drive to a place from the visitor's start. Links carry only the city, so when the visitor
 * chose "My location" (kept on this device) and the link names its nearest city, the drive is
 * measured from their location instead, exactly as on the page they came from.
 */
export function DriveFromStart({ place, city, show }: { place: LatLon; city: CityId; show: "hours" | "km" }) {
  const { dict, locale } = useI18n();
  // Kept on this device only, so the server render and first paint use the city.
  const saved = useSyncExternalStore(
    subscribeNever,
    () => {
      const prefs = loadPrefs();
      return prefs.origin && prefs.city === city ? `${prefs.origin.lat},${prefs.origin.lon}` : "";
    },
    () => "",
  );
  const origin = useMemo<LatLon | null>(() => {
    if (!saved) return null;
    const [lat, lon] = saved.split(",").map(Number);
    return { lat, lon };
  }, [saved]);
  const drive = estimateDrive(place, origin ?? city);
  const label = dict.plan.driveFrom(startName(dict, { city, origin }, { near: false }));
  if (show === "hours") {
    return (
      <div title={dict.common.estimateNote}>
        <dt>{label}</dt>
        <dd className="num">{approxHours(drive.hours, locale)}</dd>
      </div>
    );
  }
  return (
    <div>
      <dt className="small muted">{label}</dt>
      <dd className="small mt-1"><bdi className="num">{drive.straightKm} {dict.common.km}</bdi> {dict.common.straightLine}. {dict.common.estimateNote}.</dd>
    </div>
  );
}
