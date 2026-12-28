"use client";

import { ChevronDown, LoaderCircle, LocateFixed, MapPin } from "lucide-react";
import { useEffect, useId, useRef, useState, useSyncExternalStore, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { ORIGINS, RECOMMENDABLE, estimateDrive } from "@/lib/destinations";
import { inSupportedArea, nearestCity, roundOrigin } from "@/lib/origin";
import { SAUDI_FRAME as F, SAUDI_PATH, projectSA } from "@/lib/saudi-map";
import { CITY_IDS, type CityId, type Experience, type LatLon } from "@/lib/types";
import { useI18n } from "./locale-provider";

const SITES = RECOMMENDABLE.map((d) => ({ d, ...projectSA(d) }));
const CITY_AT = Object.fromEntries(CITY_IDS.map((c) => [c, projectSA(ORIGINS[c])])) as Record<CityId, { x: number; y: number }>;
/** The map is drawn about this many pixels wide; dots and the label are sized for it. */
const K = F.width / 300;

/** Phones get a bottom sheet; wider screens a popover under the chip. */
const SHEET_QUERY = "(max-width: 820px)";
const subscribeSheet = (cb: () => void) => {
  const mq = window.matchMedia(SHEET_QUERY);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
};
const useSheet = () => useSyncExternalStore(subscribeSheet, () => window.matchMedia(SHEET_QUERY).matches, () => false);

type Geo = "idle" | "asking" | "denied" | "unavailable" | "outside";
export type StartChoice = { city: CityId; origin: LatLon | null };

/**
 * Where the trip starts. A small chip that opens one calm surface: "Use my location" first, then a
 * small outline map of the kingdom where every starting city is a dot, and the same cities as one
 * quiet list. The list is the keyboard and touch path; pointing at either side lights the other.
 * Location is asked for only when that button is pressed, and is rounded before it is used.
 */
export function CityPicker({
  value,
  origin = null,
  onChange,
  experience,
  maxDriveHours,
  tone = "night",
  className = "",
}: {
  value: CityId;
  /** The visitor's own location, when they chose it; `value` is then its nearest city. */
  origin?: LatLon | null;
  onChange: (next: StartChoice) => void;
  experience: Experience;
  maxDriveHours: number;
  tone?: "night" | "sand";
  className?: string;
}) {
  const { dict, locale } = useI18n();
  const t = dict.plan;
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const locateBtn = useRef<HTMLButtonElement>(null);
  const optionRefs = useRef(new Map<CityId, HTMLButtonElement>());
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<CityId | null>(null);
  const [geo, setGeo] = useState<Geo>("idle");
  // Picking a city while the browser is still locating wins over the late answer.
  const request = useRef(0);
  const sheet = useSheet();
  const ar = locale === "ar";

  // The same reach rule as the planner: the app's drive estimate against the drive limit.
  const inReach = (from: CityId | LatLon) => RECOMMENDABLE.filter((d) => d.experiences.includes(experience) && estimateDrive(d, from).hours <= maxDriveHours);
  const usingHere = !!origin;
  const shownFrom: CityId | LatLon = preview ?? origin ?? value;
  const reachSlugs = new Set(inReach(shownFrom).map((d) => d.slug));
  const cityName = dict.common.cities[value];
  // The roving tab stop in the list: the chosen city, or the first one while "my location" is used.
  const [cursor, setCursor] = useState<CityId>(value);
  const ROWS = sheet ? 6 : 8;

  const close = (refocus = true) => {
    setOpen(false);
    setPreview(null);
    if (refocus) trigger.current?.focus();
  };
  const commit = (next: StartChoice) => {
    close();
    if (next.city !== value || (next.origin?.lat ?? null) !== (origin?.lat ?? null) || (next.origin?.lon ?? null) !== (origin?.lon ?? null)) onChange(next);
  };
  const chooseCity = (c: CityId) => {
    request.current++;
    setGeo("idle");
    commit({ city: c, origin: null });
  };
  const locate = () => {
    if (geo === "asking") return;
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) return setGeo("unavailable");
    const mine = ++request.current;
    setGeo("asking");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (mine !== request.current) return;
        // Rounded here, on the device, before it is kept or sent anywhere (about 1 km).
        const p = roundOrigin({ lat: pos.coords.latitude, lon: pos.coords.longitude });
        if (!inSupportedArea(p)) return setGeo("outside");
        setGeo("idle");
        commit({ city: nearestCity(p), origin: p });
      },
      (err) => {
        if (mine !== request.current) return;
        setGeo(err.code === err.PERMISSION_DENIED ? "denied" : "unavailable");
      },
      { enableHighAccuracy: false, timeout: 12000, maximumAge: 10 * 60 * 1000 },
    );
  };

  const toggle = () => {
    if (open) return close();
    setCursor(value);
    // A message from an earlier try stays only while it still applies.
    if (geo !== "denied") setGeo("idle");
    setOpen(true);
  };

  // The opening effect reads the current choice without re-running when it changes.
  const live = useRef({ usingHere, value, close });
  useEffect(() => {
    live.current = { usingHere, value, close };
  });

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (root.current?.contains(target) || panel.current?.contains(target)) return;
      // The sheet took focus away from the page, so it goes back to the chip.
      live.current.close(sheet);
    };
    document.addEventListener("pointerdown", onDown);
    // Start where the visitor is: "my location" when it is in use, else the chosen city.
    (live.current.usingHere ? locateBtn.current : optionRefs.current.get(live.current.value))?.focus({ preventScroll: true });
    // A popover low on the page is brought fully into view.
    if (!sheet) panel.current?.scrollIntoView({ block: "nearest", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    // The sheet covers the page; the page underneath doesn't scroll with it.
    const html = document.documentElement.style;
    const before = html.getPropertyValue("overflow");
    if (sheet) html.setProperty("overflow", "hidden");
    return () => {
      document.removeEventListener("pointerdown", onDown);
      if (before) html.setProperty("overflow", before);
      else html.removeProperty("overflow");
    };
    // Focus is placed once per opening; later changes of the choice close the panel anyway.
  }, [open, sheet]);

  /** Arrow keys walk the list (down a column, across columns in reading order); Escape closes. */
  const onPanelKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      return close();
    }
    if (e.key === "Tab" && sheet) {
      // Two stops: "my location" and the list. The sheet keeps focus inside until it is closed.
      e.preventDefault();
      const inList = (e.target as HTMLElement).closest(".city-list");
      (inList ? locateBtn.current : optionRefs.current.get(cursor))?.focus();
      return;
    }
    const fromLocate = e.target === locateBtn.current;
    const i = fromLocate ? -1 : CITY_IDS.indexOf(cursor);
    const fwd = ar ? "ArrowLeft" : "ArrowRight";
    const back = ar ? "ArrowRight" : "ArrowLeft";
    let next: number | null = null;
    if (e.key === "ArrowDown") next = i + 1;
    else if (e.key === "ArrowUp") next = i - 1;
    else if (e.key === fwd) next = fromLocate ? 0 : i + ROWS;
    else if (e.key === back) next = fromLocate ? null : i - ROWS;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = CITY_IDS.length - 1;
    if (next === null) return;
    e.preventDefault();
    if (next < 0) return locateBtn.current?.focus();
    const c = CITY_IDS[Math.min(CITY_IDS.length - 1, next)];
    setCursor(c);
    optionRefs.current.get(c)?.focus();
  };

  const message = geo === "denied" ? t.locationDenied : geo === "unavailable" ? t.locationUnavailable : geo === "outside" ? t.locationOutside : "";
  const label = (c: CityId) => {
    const at = CITY_AT[c];
    const name = dict.common.cities[c];
    // Kept inside the frame: the outermost cities sit near its edges.
    const half = (name.length * (ar ? 5.6 : 6.2) * K) / 2 + 4 * K;
    return { x: Math.min(F.minX + F.width - half, Math.max(F.minX + half, at.x)), y: at.y - 10 * K, name };
  };
  const hereAt = origin ? projectSA(origin) : null;
  const tag = preview ? label(preview) : hereAt ? { x: hereAt.x, y: hereAt.y - 12 * K, name: t.myLocation } : label(value);

  const surface = (
    <div
      ref={panel}
      id={`${id}-panel`}
      className="city-panel"
      data-sheet={sheet || undefined}
      data-mode={experience}
      role="dialog"
      aria-modal={sheet || undefined}
      aria-labelledby={`${id}-legend`}
      dir={ar ? "rtl" : "ltr"}
      onKeyDown={onPanelKey}
      onBlur={(e) => {
        // The popover closes once keyboard focus moves on to the rest of the page.
        const to = e.relatedTarget as Node | null;
        if (!sheet && to && !panel.current?.contains(to) && !root.current?.contains(to)) close(false);
      }}
    >
      {sheet && <span className="city-grab" aria-hidden="true" />}
      <button
        ref={locateBtn}
        type="button"
        className="city-locate"
        aria-pressed={usingHere}
        aria-busy={geo === "asking" || undefined}
        aria-describedby={message ? `${id}-msg` : undefined}
        onClick={locate}
        onFocus={() => setPreview(null)}
      >
        {geo === "asking" ? <LoaderCircle aria-hidden size={18} className="city-spin" /> : <LocateFixed aria-hidden size={18} />}
        <span className="city-locate-name">{geo === "asking" ? t.locating : usingHere ? t.myLocation : t.useMyLocation}</span>
        {usingHere && geo !== "asking" && <span className="city-locate-near">{t.near(cityName)}</span>}
      </button>
      <p id={`${id}-msg`} className="city-msg" role="status">{message}</p>

      <div className="city-body">
        {/* The picture of the choice. The list beside it is the keyboard and screen-reader path. */}
        <svg className="city-map" viewBox={`${F.minX} ${F.minY} ${F.width} ${F.height}`} style={{ direction: "ltr" }} aria-hidden="true">
          <defs>
            <radialGradient id={`${id}-glow`} r="0.5">
              <stop offset="0" stopColor="var(--accent)" stopOpacity="0.55" />
              <stop offset="1" stopColor="var(--accent)" stopOpacity="0" />
            </radialGradient>
          </defs>
          <path d={SAUDI_PATH} className="cm-land" />
          {SITES.map(({ d, x, y }) => (
            <circle key={d.slug} cx={x} cy={y} r={1.3 * K} className={reachSlugs.has(d.slug) ? "cm-site cm-site--in" : "cm-site"} />
          ))}
          {CITY_IDS.map((c) => {
            const on = !usingHere && c === value;
            const hot = c === preview;
            const { x, y } = CITY_AT[c];
            return (
              <g
                key={c}
                className="cm-city"
                data-on={on || undefined}
                data-hot={hot || undefined}
                onClick={() => chooseCity(c)}
                onPointerEnter={() => setPreview(c)}
                onPointerLeave={() => setPreview((p) => (p === c ? null : p))}
              >
                <circle cx={x} cy={y} r={11 * K} fill="transparent" />
                {on && <circle key={`glow-${value}`} cx={x} cy={y} r={14 * K} fill={`url(#${id}-glow)`} className="cm-glow" />}
                <circle cx={x} cy={y} r={(on ? 4 : 3) * K} className="cm-dot" />
              </g>
            );
          })}
          {hereAt && (
            <g className="cm-here" transform={`translate(${hereAt.x} ${hereAt.y})`}>
              <circle key={`${origin!.lat},${origin!.lon}`} r={16 * K} fill={`url(#${id}-glow)`} className="cm-glow" />
              <circle r={7 * K} className="cm-here-ring" />
              <circle r={3.6 * K} className="cm-here-dot" />
            </g>
          )}
          {tag && (
            <text x={tag.x} y={tag.y} textAnchor="middle" direction={ar ? "rtl" : "ltr"} fontSize={12 * K} className="cm-label">
              {tag.name}
            </text>
          )}
        </svg>

        <ul className="city-list" style={{ ["--rows" as string]: ROWS }}>
          {CITY_IDS.map((c) => {
            const n = inReach(c).length;
            const on = !usingHere && c === value;
            return (
              <li key={c}>
                <button
                  ref={(el) => { if (el) optionRefs.current.set(c, el); else optionRefs.current.delete(c); }}
                  type="button"
                  className="city-option"
                  tabIndex={c === cursor ? 0 : -1}
                  aria-pressed={on}
                  data-hot={c === preview || undefined}
                  aria-label={`${dict.common.cities[c]}${ar ? "، " : ", "}${t.cityReach(n, maxDriveHours)}`}
                  onClick={() => chooseCity(c)}
                  onPointerEnter={() => setPreview(c)}
                  onPointerLeave={() => setPreview((p) => (p === c ? null : p))}
                  onFocus={() => { setCursor(c); setPreview(c); }}
                  onBlur={() => setPreview((p) => (p === c ? null : p))}
                >
                  {dict.common.cities[c]}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );

  return (
    <div ref={root} className={`city-picker ${tone === "sand" ? "on-sand" : ""} ${className}`}>
      <span id={`${id}-legend`} className="small mb-3 block font-medium">{t.cityLegend}</span>
      <button
        ref={trigger}
        type="button"
        className="city-trigger"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? `${id}-panel` : undefined}
        aria-labelledby={`${id}-legend ${id}-value`}
        onClick={toggle}
      >
        {usingHere ? <LocateFixed aria-hidden size={18} /> : <MapPin aria-hidden size={18} />}
        <span id={`${id}-value`} className="city-trigger-name">
          {usingHere ? t.myLocation : cityName}
          {usingHere && <span className="city-trigger-near"> {t.near(cityName)}</span>}
        </span>
        <span className="city-trigger-meta">{t.cityReach(inReach(origin ?? value).length, maxDriveHours)}</span>
        <ChevronDown aria-hidden size={16} className="city-trigger-chev" />
      </button>

      {open && (sheet
        ? createPortal(
          <div className="city-sheet-layer" data-mode={experience}>
            <div className="city-scrim" aria-hidden="true" onClick={() => close()} />
            {surface}
          </div>,
          document.body,
        )
        : surface)}
    </div>
  );
}
