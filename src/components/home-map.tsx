"use client";

import "leaflet/dist/leaflet.css";
import type * as Leaflet from "leaflet";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { PlanResponse, ScoreRow } from "@/lib/api-types";
import { DESTINATIONS, ORIGINS, estimateDrive, getDestination } from "@/lib/destinations";
import { approxHours, formatNight, startName } from "@/lib/i18n";
import { tempValues } from "@/lib/reasons";
import { rating } from "@/lib/score";
import type { CityId, Experience, LatLon } from "@/lib/types";
import { useI18n } from "./locale-provider";
import { RATING_COLOR } from "./ui";

/** The land from above: NASA Blue Marble (public domain), served by NASA GIBS. Sharp up to level 8. */
const LAND_TILES = "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_ShadedRelief_Bathymetry/default/GoogleMapsCompatible_Level8/{z}/{y}/{x}.jpeg";
/** The opening view: centred on where the places are, close enough for the dots to read on a phone. */
const OPEN_AT: [number, number] = [24.2, 43.4];
/** Phones open a step farther out than wide screens, so the whole country fits both. */
const openZoom = (width: number) => (width < 700 ? 5 : 5.5);
const REACH: [[number, number], [number, number]] = [[6, 22], [42, 68]];
/** Cities named on the land so the map reads without roads or borders. */
const NAMED: CityId[] = ["riyadh", "jeddah", "dammam", "tabuk", "hail", "abha"];

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/**
 * The landing's map: every place on the real land at night, each dot coloured by its best night
 * this week (the planner's own scores, never changed here). Tapping a dot opens that place's card
 * under the map. The map loads only when it is about to scroll into view.
 */
export function HomeMap({ mode, data, pick, city, origin, carry = "" }: {
  mode: Experience;
  /** This week's scores; null while they load, and the dots stay uncoloured. */
  data: PlanResponse | null;
  /** The place shown before the visitor taps one (the week's pick). */
  pick?: string;
  city: CityId;
  origin: LatLon | null;
  /** Plan settings carried to the place page. */
  carry?: string;
}) {
  const { locale, dict } = useI18n();
  const t = dict.home.landMap;
  const box = useRef<HTMLDivElement>(null);
  const layer = useRef<Leaflet.LayerGroup | null>(null);
  const [L, setL] = useState<typeof Leaflet | null>(null);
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

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let gone = false;
    let map: Leaflet.Map | null = null;
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      io.disconnect();
      void import("leaflet").then((lf) => {
        if (gone) return;
        // On touch screens one finger scrolls the page; two fingers (or the buttons) move the map.
        const touch = window.matchMedia("(pointer: coarse)").matches;
        map = lf.map(el, {
          zoomControl: false,
          scrollWheelZoom: false,
          dragging: !touch,
          zoomSnap: 0.5,
          minZoom: 4,
          maxZoom: 8,
          maxBounds: REACH,
          maxBoundsViscosity: 0.8,
        });
        map.setView(OPEN_AT, openZoom(el.clientWidth));
        map.attributionControl.setPrefix('<a href="https://leafletjs.com" rel="noreferrer">Leaflet</a>');
        lf.tileLayer(LAND_TILES, { maxNativeZoom: 8, attribution: t.credit }).addTo(map);
        // Night falls on the daylight image: one navy veil over the land, under the dots.
        lf.rectangle([[-85, -180], [85, 180]], { stroke: false, fillColor: "#0b1020", fillOpacity: 0.5, interactive: false }).addTo(map);
        lf.control.zoom({ position: "topright", zoomInTitle: t.zoomIn, zoomOutTitle: t.zoomOut }).addTo(map);
        layer.current = lf.layerGroup().addTo(map);
        setL(() => lf);
      });
    }, { rootMargin: "600px" });
    io.observe(el);
    return () => {
      gone = true;
      io.disconnect();
      layer.current = null;
      map?.remove();
      setL(null);
    };
  }, [t.credit, t.zoomIn, t.zoomOut]);

  useEffect(() => {
    const group = layer.current;
    if (!L || !group) return;
    group.clearLayers();
    const start = origin ?? ORIGINS[city];
    for (const id of NAMED) {
      const here = !origin && id === city;
      L.marker([ORIGINS[id].lat, ORIGINS[id].lon], {
        interactive: false,
        keyboard: false,
        zIndexOffset: -1000,
        icon: L.divIcon({ className: "hm-city", iconSize: [0, 0], html: `<span${here ? ' data-start="true"' : ""}>${esc(dict.common.cities[id])}</span>` }),
      }).addTo(group);
    }
    if (origin || !NAMED.includes(city)) {
      L.marker([start.lat, start.lon], {
        interactive: false,
        keyboard: false,
        zIndexOffset: -900,
        icon: L.divIcon({ className: "hm-city", iconSize: [0, 0], html: `<span data-start="true">${esc(origin ? dict.plan.myLocation : dict.common.cities[city])}</span>` }),
      }).addTo(group);
    }
    for (const d of DESTINATIONS) {
      const row = best.get(d.slug);
      const rt = row ? rating(row.score) : "unknown";
      const on = d.slug === current;
      const name = `${d.name[locale]} — ${row ? dict.rating[rt] : t.none}`;
      L.marker([d.lat, d.lon], {
        // Only scored places take a tab stop; every dot answers a tap or click.
        keyboard: !!row,
        title: name,
        zIndexOffset: on ? 1000 : row ? Math.round(row.score ?? 0) : -500,
        icon: L.divIcon({
          className: "hm-pin",
          iconSize: [32, 32],
          html: `<span class="hm-dot" data-rating="${rt}"${on ? ' data-on="true"' : ""}></span><span class="sr-only">${esc(name)}</span>`,
        }),
      }).on("click", () => setTapped(d.slug)).addTo(group);
    }
  }, [L, best, current, locale, city, origin, dict, t.none]);

  const d = current ? getDestination(current) : undefined;
  const row = d ? best.get(d.slug) : undefined;
  const rt = row ? rating(row.score) : "unknown";
  const temp = row && data ? tempValues(data.metrics[`${row.slug}|${row.date}`]) : null;

  return (
    <div className="home-map">
      <p className="hm-key small">
        <span className="hm-key-label">{t.key}</span>
        <span><i data-rating="good" />{dict.rating.excellent} / {dict.rating.good}</span>
        <span><i data-rating="fair" />{dict.rating.fair}</span>
        <span><i data-rating="poor" />{dict.rating.poor}</span>
        <span><i data-rating="unknown" />{t.none}</span>
      </p>

      <div className="hm-body">
        <div className="min-w-0">
          <div ref={box} className="hm-land" dir="ltr" role="group" aria-label={dict.map.title} />
          <p className="hm-touch small">{t.twoFingers}</p>
        </div>

        <div className="hm-card" aria-live="polite">
          {d ? (
            <>
              <div className="hm-card-head">
                <div className="min-w-0">
                  <h3 className="hm-name">{d.name[locale]}</h3>
                  <p className="hm-where">{d.region[locale]} · {t.from(approxHours(estimateDrive(d, origin ?? city).hours, locale), startName(dict, { city, origin }))}</p>
                </div>
                <p className="hm-rate" style={{ "--rating": RATING_COLOR[rt] } as CSSProperties}>
                  <strong>{row ? dict.rating[rt] : t.none}</strong>
                  {row && row.score !== null && <span className="num">{t.score(Math.round(row.score))}</span>}
                </p>
              </div>
              {row ? (
                <dl className="hm-facts">
                  <div><dt>{t.bestNight}</dt><dd>{formatNight(row.date, locale)}</dd></div>
                  {temp && <div><dt>{t.evening}</dt><dd className="num">{temp.evening}°</dd></div>}
                  <div><dt>{t.permit}</dt><dd>{dict.permit.short[d.permit.status]}</dd></div>
                </dl>
              ) : (
                <p className="hm-none">{data ? t.noScoreLine : dict.common.loading}</p>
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
