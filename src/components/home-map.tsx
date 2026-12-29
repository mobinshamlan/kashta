"use client";

import Link from "next/link";
import { useMemo, useState, type CSSProperties } from "react";
import type { PlanResponse, ScoreRow } from "@/lib/api-types";
import { estimateDrive, getDestination } from "@/lib/destinations";
import { approxHours, formatNight, startName } from "@/lib/i18n";
import { tempValues } from "@/lib/reasons";
import { rating } from "@/lib/score";
import type { CityId, Experience, LatLon } from "@/lib/types";
import { LandMap, LandMapKey } from "./land-map";
import { useI18n } from "./locale-provider";
import { RATING_COLOR } from "./ui";

/**
 * The landing's map: every place on the real land at night, each dot coloured by its best night
 * this week (the planner's own scores, never changed here). Tapping a dot opens that place's card
 * under the map.
 */
export function HomeMap({ mode, data, pick, city, origin, maxDriveHours, carry = "" }: {
  mode: Experience;
  /** This week's scores; null while they load, and the dots stay uncoloured. */
  data: PlanResponse | null;
  /** The place shown before the visitor taps one (the week's pick). */
  pick?: string;
  city: CityId;
  origin: LatLon | null;
  /** The drive limit the scores were made with; places beyond it have none. */
  maxDriveHours: number;
  /** Plan settings carried to the place page. */
  carry?: string;
}) {
  const { locale, dict } = useI18n();
  const t = dict.home.landMap;
  const [tapped, setTapped] = useState<string | null>(null);
  const current = tapped ?? pick ?? null;

  // Each place's best scored night this week.
  const best = useMemo(() => {
    const m = new Map<string, ScoreRow>();
    for (const r of data?.results ?? []) {
      if (r.score === null) continue;
      const top = m.get(r.slug);
      if (!top || r.score > (top.score ?? -1)) m.set(r.slug, r);
    }
    return m;
  }, [data]);

  const scores = useMemo(() => new Map([...best].map(([slug, r]) => [slug, r.score!])), [best]);

  const d = current ? getDestination(current) : undefined;
  const row = d ? best.get(d.slug) : undefined;
  const rt = row ? rating(row.score) : "unknown";
  const temp = row && data ? tempValues(data.metrics[`${row.slug}|${row.date}`]) : null;
  // Why a place has no score, in the fewest true words.
  const why = !d || row ? null
    : !data ? dict.common.loading
    : d.permit.status === "unverified" ? dict.permit.excluded
    : data.excludedByDistance.includes(d.slug) ? t.far(maxDriveHours)
    : t.incomplete;

  return (
    <div className="home-map">
      <LandMapKey>{t.key}</LandMapKey>

      <div className="hm-body">
        <LandMap scores={scores} selected={current} onSelect={setTapped} city={city} origin={origin} label={dict.map.title} />

        <div className="hm-card" aria-live="polite">
          {d ? (
            <>
              <h3 className="hm-name">{d.name[locale]}</h3>
              <p className="hm-where" style={{ "--rating": RATING_COLOR[rt] } as CSSProperties}>
                {(row || data) && <strong>{row ? dict.rating[rt] : t.none}</strong>}
                <span>{t.from(approxHours(estimateDrive(d, origin ?? city).hours, locale), startName(dict, { city, origin }))}</span>
              </p>
              {row ? (
                <dl className="hm-facts">
                  <div><dt>{t.bestNight}</dt><dd>{formatNight(row.date, locale)}</dd></div>
                  {temp && <div><dt>{t.evening}</dt><dd className="num">{temp.evening}°</dd></div>}
                </dl>
              ) : (
                <p className="hm-none">{why}</p>
              )}
              <Link href={`/destinations/${d.slug}?exp=${mode}${row ? `&night=${row.date}` : ""}${carry ? `&${carry}` : ""}`} className="quiet-link">{dict.home.placeDetails}</Link>
            </>
          ) : (
            <p className="hm-none">{t.pickOne}</p>
          )}
        </div>
      </div>
    </div>
  );
}
