"use client";

import "leaflet/dist/leaflet.css";
import type * as Leaflet from "leaflet";
import { useEffect, useRef, useState } from "react";
import { DESTINATIONS, ORIGINS } from "@/lib/destinations";
import { rating } from "@/lib/score";
import type { CityId, LatLon } from "@/lib/types";
import { useI18n } from "./locale-provider";

/** The land from above: NASA Blue Marble (public domain), served by NASA GIBS. Sharp up to level 8. */
const LAND_TILES = "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_ShadedRelief_Bathymetry/default/GoogleMapsCompatible_Level8/{z}/{y}/{x}.jpeg";
/** The whole-country view: centred on where the places are, close enough for the dots to read on a phone. */
const OPEN_AT: [number, number] = [24.2, 43.4];
/** Phones open a step farther out than wide screens, so the whole country fits both. */
const openZoom = (width: number) => (width < 700 ? 5 : 5.5);
const REACH: [[number, number], [number, number]] = [[6, 22], [42, 68]];
/** Cities named on the land so the map reads without roads or borders. */
const NAMED: CityId[] = ["riyadh", "jeddah", "dammam", "tabuk", "hail", "abha"];

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** On touch screens one finger scrolls the page; two fingers (or the buttons) move the map. */
const touchScreen = () => window.matchMedia("(pointer: coarse)").matches;

/**
 * Every place on the real land at night, each dot coloured by the score it is given (the
 * planner's own, never changed here). The map loads only when it is about to scroll into view.
 */
export function LandMap({ scores, numbers, near = false, selected, hovered = null, onSelect, onHover, scoredOnly = false, city, origin, label }: {
  /** Score by place; a place that is missing has none and stays a hollow dot. */
  scores: ReadonlyMap<string, number>;
  /** Numbers that tie dots to a list beside the map. */
  numbers?: ReadonlyMap<string, number>;
  /** Open on the listed places and the start, instead of the whole country. */
  near?: boolean;
  selected: string | null;
  hovered?: string | null;
  onSelect: (slug: string) => void;
  onHover?: (slug: string | null) => void;
  /** Only scored places can be chosen. */
  scoredOnly?: boolean;
  city: CityId;
  origin: LatLon | null;
  label: string;
}) {
  const { locale, dict } = useI18n();
  const t = dict.home.landMap;
  const box = useRef<HTMLDivElement>(null);
  const layer = useRef<Leaflet.LayerGroup | null>(null);
  const framed = useRef(false);
  const pins = useRef(new Map<string, { marker: Leaflet.Marker; z: number }>());
  const [ready, setReady] = useState<{ lf: typeof Leaflet; map: Leaflet.Map } | null>(null);
  const [hint, setHint] = useState(false);
  // The latest handlers, so a new one never rebuilds the dots (and drops keyboard focus).
  const on = useRef({ onSelect, onHover });
  useEffect(() => { on.current = { onSelect, onHover }; });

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
        map = lf.map(el, {
          zoomControl: false,
          scrollWheelZoom: false,
          dragging: !touchScreen(),
          zoomSnap: 0.5,
          minZoom: 4,
          maxZoom: 8,
          maxBounds: REACH,
          maxBoundsViscosity: 0.8,
          // A pinch stops at the limits instead of overshooting and springing back.
          bounceAtZoomLimits: false,
        });
        map.setView(OPEN_AT, openZoom(el.clientWidth));
        map.attributionControl.setPrefix('<a href="https://leafletjs.com" rel="noreferrer">Leaflet</a>');
        lf.tileLayer(LAND_TILES, { maxNativeZoom: 8, attribution: t.credit }).addTo(map);
        lf.control.zoom({ position: "topright", zoomInTitle: t.zoomIn, zoomOutTitle: t.zoomOut }).addTo(map);
        layer.current = lf.layerGroup().addTo(map);
        setReady({ lf, map });
      });
    }, { rootMargin: "600px" });
    io.observe(el);
    return () => {
      gone = true;
      io.disconnect();
      layer.current = null;
      map?.remove();
      setReady(null);
    };
  }, [t.credit, t.zoomIn, t.zoomOut]);

  // A sideways one-finger drag is someone trying to move the map: say how, for a moment.
  useEffect(() => {
    const el = box.current;
    if (!el || !touchScreen()) return;
    let x = 0;
    let y = 0;
    let timer = 0;
    const start = (e: TouchEvent) => {
      x = e.touches[0].clientX;
      y = e.touches[0].clientY;
      // A second finger is the right way in: the hint has done its job.
      if (e.touches.length > 1) {
        window.clearTimeout(timer);
        setHint(false);
      }
    };
    const move = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      const dx = Math.abs(e.touches[0].clientX - x);
      const dy = Math.abs(e.touches[0].clientY - y);
      if (dx < 24 || dx < dy * 1.5) return;
      setHint(true);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setHint(false), 1800);
    };
    el.addEventListener("touchstart", start, { passive: true });
    el.addEventListener("touchmove", move, { passive: true });
    return () => {
      window.clearTimeout(timer);
      el.removeEventListener("touchstart", start);
      el.removeEventListener("touchmove", move);
    };
  }, []);

  // Compared by value: callers build these maps on every render.
  const scoreKey = [...scores].map(([slug, s]) => `${slug}:${s}`).join("|");
  const numberKey = [...(numbers ?? [])].map(([slug, n]) => `${slug}:${n}`).join("|");
  const data = useRef({ scores, numbers });
  useEffect(() => { data.current = { scores, numbers }; });

  useEffect(() => {
    const group = layer.current;
    if (!ready || !group) return;
    const L = ready.lf;
    const made = pins.current;
    group.clearLayers();
    made.clear();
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
      const score = data.current.scores.get(d.slug);
      const scored = score !== undefined;
      const n = data.current.numbers?.get(d.slug);
      const rt = scored ? rating(score) : "unknown";
      const name = `${d.name[locale]} — ${scored ? dict.rating[rt] : t.none}`;
      const z = n ? 900 - n : scored ? Math.round(score) : -500;
      const marker = L.marker([d.lat, d.lon], {
        // Only scored places take a tab stop.
        keyboard: scored,
        title: name,
        zIndexOffset: z,
        icon: L.divIcon({
          className: "hm-pin",
          iconSize: [32, 32],
          html: `<span class="hm-dot${n ? " hm-dot--num num" : ""}" data-rating="${rt}" aria-hidden="true">${n ?? ""}</span><span class="sr-only">${esc(name)}</span>`,
        }),
      });
      if (scored || !scoredOnly) marker.on("click", () => on.current.onSelect(d.slug));
      marker.on("mouseover", () => on.current.onHover?.(d.slug)).on("mouseout", () => on.current.onHover?.(null));
      marker.addTo(group);
      made.set(d.slug, { marker, z });
    }
  }, [ready, scoreKey, numberKey, scoredOnly, locale, city, origin, dict, t.none]);

  // The chosen and pointed-at dots, marked in place so a keyboard user keeps their spot.
  useEffect(() => {
    for (const [slug, { marker, z }] of pins.current) {
      const el = marker.getElement();
      if (!el) continue;
      const isOn = slug === selected;
      el.dataset.on = String(isOn);
      el.dataset.hover = String(slug === hovered);
      if (el.hasAttribute("tabindex")) el.setAttribute("aria-pressed", String(isOn));
      marker.setZIndexOffset(isOn ? 2000 : slug === hovered ? 1500 : z);
    }
  }, [ready, scoreKey, numberKey, scoredOnly, locale, city, origin, dict, t.none, selected, hovered]);

  // Open on the places in reach; do it again if they change or the map's own box is resized
  // (the assistant opening beside it), which the library can't see by itself.
  useEffect(() => {
    const el = box.current;
    if (!ready || !el) return;
    const { map, lf } = ready;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const frame = (animate: boolean) => {
      if (!near) return;
      const listed = data.current.numbers ?? data.current.scores;
      const start = origin ?? ORIGINS[city];
      const points = DESTINATIONS.filter((d) => listed.has(d.slug)).map((d): [number, number] => [d.lat, d.lon]);
      map.fitBounds(lf.latLngBounds([[start.lat, start.lon], ...points]), { padding: [36, 36], maxZoom: 8, animate });
    };
    frame(framed.current && !calm);
    framed.current = true;
    let width = el.clientWidth;
    const ro = new ResizeObserver(() => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      map.invalidateSize({ animate: false });
      frame(false);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [ready, near, scoreKey, numberKey, city, origin]);

  // A place picked from the list is brought into view if the map was moved away from it.
  useEffect(() => {
    const at = selected ? pins.current.get(selected)?.marker.getLatLng() : undefined;
    if (!ready || !near || !at) return;
    ready.map.panInside(at, { padding: [44, 44], animate: !window.matchMedia("(prefers-reduced-motion: reduce)").matches });
  }, [ready, near, selected]);

  return (
    <div className="hm-frame min-w-0">
      <div ref={box} className="hm-land" dir="ltr" role="group" aria-label={label} />
      <p className="hm-hint" data-on={hint} aria-hidden>{t.twoFingers}</p>
    </div>
  );
}

/** The colour key: one quiet line, from the best rating to the worst, then "no score". */
export function LandMapKey({ children }: { children: string }) {
  const { dict } = useI18n();
  return (
    <p className="hm-key small">
      <span className="sr-only">{children}</span>
      <span aria-hidden>
        {dict.rating.excellent}
        <span className="hm-scale-dots"><i data-rating="good" /><i data-rating="fair" /><i data-rating="poor" /></span>
        {dict.rating.poor}
      </span>
      <span><i data-rating="unknown" />{dict.home.landMap.none}</span>
    </p>
  );
}
