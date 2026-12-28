"use client";

import { Star, Thermometer } from "lucide-react";
import { useRef, type CSSProperties, type KeyboardEvent } from "react";
import type { NightSummary, ScoreRow } from "@/lib/api-types";
import { tempValues, type NightPick } from "@/lib/reasons";
import { getDestination } from "@/lib/destinations";
import { formatNight, formatWeekday, formatWeekdayShort } from "@/lib/i18n";
import { rating, type Rating } from "@/lib/score";
import { DUST_LIMITS } from "@/lib/score";
import type { Experience, Factor } from "@/lib/types";
import { useI18n } from "./locale-provider";
import { Camp } from "./night-scene";

/** The weighted factor that cost the night the most, if any scored under 70. */
function limitingFactor(row: ScoreRow): Factor | null {
  let worst: { factor: Factor; cost: number } | null = null;
  for (const f of row.factors) {
    if (f.score === null || f.weight <= 0.04 || f.score >= 70) continue;
    const cost = (100 - f.score) * f.weight;
    if (!worst || cost > worst.cost) worst = { factor: f.factor, cost };
  }
  return worst?.factor ?? null;
}

/** Deterministic random numbers, so server and client draw the same sky. */
function rng(seed: number) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type StarDot = { x: number; y: number; s: number; a: number; tw: boolean; d: number };
const MAX_STARS = 84;
/** One fixed field per window; how many of them show comes from that night's forecast. */
const FIELDS: StarDot[][] = Array.from({ length: 7 }, (_, i) => {
  const r = rng(97 + i * 131);
  return Array.from({ length: MAX_STARS }, () => ({
    x: 4 + r() * 92,
    y: 3 + r() * 66,
    s: r() < 0.12 ? 2.2 : 1 + r() * 0.9,
    a: 0.35 + r() * 0.65,
    tw: r() < 0.22,
    d: r() * 5,
  }));
});
const CLOUD_SEEDS = Array.from({ length: 7 }, (_, i) => {
  const r = rng(503 + i * 71);
  return Array.from({ length: 3 }, () => ({ x: -30 + r() * 60, y: 10 + r() * 45, w: 110 + r() * 60, h: 16 + r() * 16, k: 0.6 + r() * 0.4, d: r() * 20 }));
});

/** The far dune's ridge (the same curve the sky draws), sampled so the camp can stand on it. */
const RIDGE: [number, number][][] = [
  [[0, 46], [90, 30], [170, 22], [260, 34]],
  [[260, 34], [350, 46], [420, 62], [520, 48]],
  [[520, 48], [620, 34], [700, 18], [800, 26]],
  [[800, 26], [880, 32], [950, 44], [1000, 40]],
];
const RIDGE_AT: [number, number][] = RIDGE.flatMap((seg) =>
  Array.from({ length: 21 }, (_, k) => {
    const t = k / 20, u = 1 - t;
    const at = (n: 0 | 1) => u * u * u * seg[0][n] + 3 * u * u * t * seg[1][n] + 3 * u * t * t * seg[2][n] + t * t * t * seg[3][n];
    return [at(0), at(1)] as [number, number];
  }),
);
/** Height of the ridge (0 top … 1 bottom of the dunes) at a fraction of the width. */
function ridgeAt(fraction: number) {
  const x = fraction * 1000;
  const p = RIDGE_AT.reduce((best, q) => (Math.abs(q[0] - x) < Math.abs(best[0] - x) ? q : best));
  return p[1] / 100;
}

const LEVEL: Record<Rating, number> = { unknown: 0, poor: 1, fair: 2, good: 3, excellent: 4 };

/** The moon drawn from its real illuminated fraction; waxing is lit on the right (as seen from Saudi Arabia). */
function SkyMoon({ illumination, waxing }: { illumination: number; waxing: boolean }) {
  const r = 8;
  const k = Math.abs(1 - 2 * illumination) * r;
  const outer = waxing ? 1 : 0;
  const inner = illumination > 0.5 ? outer : 1 - outer;
  return (
    <svg className="sky-moon" viewBox="0 0 18 18" aria-hidden="true">
      <circle className="sky-moon-dark" cx="9" cy="9" r={r} />
      {illumination > 0.02 && <path className="sky-moon-lit" d={`M9 1 A${r} ${r} 0 0 ${outer} 9 17 A${k} ${r} 0 0 ${inner} 9 1Z`} />}
    </svg>
  );
}

/**
 * The week as one sky over the dunes, cut into seven night windows. Each window draws that
 * night's real forecast: the moon's phase, cloud, how many stars get through, dust haze and
 * wind. The best night glows and the small camp stands under it; picking a night selects it.
 * A night without a full forecast shows an empty, dashed window, never a made-up sky.
 */
export function SevenNights({
  nights,
  metricsFor,
  moonFor,
  selected,
  bestNight,
  onSelect,
  mode,
  selectAll = false,
}: {
  nights: NightPick[];
  /** The forecast summary behind each night's pick. */
  metricsFor: (night: string) => NightSummary | undefined;
  /** The moon for a night even when it has no pick (the moon is the same at every site). */
  moonFor?: (night: string) => { illumination: number; waxing: boolean } | undefined;
  selected: string | null;
  bestNight: string | null;
  onSelect: (night: string) => void;
  mode: Experience;
  /** Let unscored nights be chosen too (a place page still has their hourly forecast to show). */
  selectAll?: boolean;
}) {
  const { locale, dict } = useI18n();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const sep = locale === "ar" ? "، " : ", ";
  const focusIndex = Math.max(0, nights.findIndex((n) => n.night === selected));
  // Each rated night shows its pick's temperatures; the key below names them once.
  const temps = nights.map((n) => (n.best ? tempValues(metricsFor(n.night)) : null));

  const onKey = (e: KeyboardEvent<HTMLOListElement>) => {
    const rtl = document.documentElement.dir === "rtl";
    const i = refs.current.findIndex((b) => b === document.activeElement);
    if (i < 0) return;
    let next = i;
    if (e.key === (rtl ? "ArrowLeft" : "ArrowRight")) next = Math.min(nights.length - 1, i + 1);
    else if (e.key === (rtl ? "ArrowRight" : "ArrowLeft")) next = Math.max(0, i - 1);
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = nights.length - 1;
    else return;
    e.preventDefault();
    refs.current[next]?.focus();
    const n = nights[next];
    if (n && (n.best || selectAll)) onSelect(n.night);
  };

  return (
    <SkyBand mode={mode}>
    <ol className="sky-nights" aria-label={dict.home.sky.label} onKeyDown={onKey}>
      {nights.map(({ night, best, missing }, i) => {
        const m = best ? metricsFor(night) : undefined;
        const moon = m ? { illumination: m.moonIllumination, waxing: m.moonWaxing } : moonFor?.(night);
        const r = best ? rating(best.score) : "unknown";
        const isBest = night === bestNight;
        const isSel = night === selected;
        const place = best ? getDestination(best.slug)?.name[locale] : undefined;
        const limit = best ? limitingFactor(best) : null;

        // What the sky shows, from the forecast only. Unknown values draw nothing.
        const cloud = m?.meanCloud ?? null;
        const dust = m?.maxDust ?? null;
        const gust = m?.maxGust ?? null;
        const moonWash = (moon?.illumination ?? 0) * (mode === "stars" ? 0.35 : 0.3);
        const dustCut = dust === null ? 0 : Math.min(0.5, Math.max(0, (dust - DUST_LIMITS.good) / (DUST_LIMITS.bad - DUST_LIMITS.good)) * 0.5);
        const clarity = Math.max(0, 1 - (cloud ?? 0) / 90 - dustCut - moonWash);
        const shown = best ? Math.round(mode === "stars" ? 12 + 72 * clarity : 4 + 26 * clarity) : 0;
        const clouds = cloud === null || cloud < 8 ? 0 : cloud < 30 ? 1 : cloud < 60 ? 2 : 3;
        const cloudK = cloud === null ? 0 : Math.min(0.85, cloud / 65);
        const winds = gust === null ? 0 : gust < 20 ? 0 : gust < 30 ? 1 : gust < 40 ? 2 : 3;
        const haze = dust === null ? 0 : Math.min(0.75, Math.max(0, (dust - DUST_LIMITS.good) / (DUST_LIMITS.bad - DUST_LIMITS.good)));

        const parts = best && place
          ? [
              dict.rating[r],
              place,
              ...(limit ? [locale === "ar" ? `يحدّ منها: ${dict.factor[limit]}` : `held back by ${dict.factor[limit].toLowerCase()}`] : []),
              ...(temps[i] ? [dict.reasons.detail.temp(temps[i]!)] : []),
              ...(moon ? [`${dict.detail.moon} ${dict.detail.moonLit(Math.round(moon.illumination * 100))}`] : []),
              ...(isBest ? [dict.home.sevenBest] : []),
            ]
          : [missing.length ? dict.home.weekNoFactor(factorList(missing, locale, dict.factor)) : dict.home.weekEmpty];

        return (
          <li key={night} className="min-w-0">
            <button
              ref={(el) => { refs.current[i] = el; }}
              type="button"
              className="sky-night"
              data-best={isBest || undefined}
              data-state={!best ? "incomplete" : r}
              aria-pressed={isSel}
              aria-label={`${formatNight(night, locale)}: ${parts.join(sep)}`}
              // Unscored nights stay focusable so their label (what's missing) can be read.
              aria-disabled={(!best && !selectAll) || undefined}
              tabIndex={i === focusIndex ? 0 : -1}
              onClick={() => (best || selectAll) && onSelect(night)}
            >
              <span className="sky-window" aria-hidden style={{ "--veil": cloud === null ? 0 : Math.min(0.6, cloud / 140) } as CSSProperties}>
                <span className="sky-beam" />
                <span className="sky-stars">
                  {FIELDS[i % 7].slice(0, shown).map((s, j) => (
                    <i
                      key={j}
                      className={s.tw ? "tw" : undefined}
                      style={{ left: `${s.x.toFixed(1)}%`, top: `${s.y.toFixed(1)}%`, width: `${s.s}px`, height: `${s.s}px`, "--a": s.a.toFixed(2), "--d": `${s.d.toFixed(1)}s` } as CSSProperties}
                    />
                  ))}
                </span>
                {CLOUD_SEEDS[i % 7].slice(0, clouds).map((c, j) => (
                  <span
                    key={j}
                    className="sky-cloud"
                    style={{ left: `${c.x.toFixed(0)}%`, top: `${c.y.toFixed(0)}%`, width: `${c.w.toFixed(0)}%`, height: `${c.h.toFixed(0)}%`, opacity: (cloudK * c.k).toFixed(2), animationDelay: `-${c.d.toFixed(0)}s` }}
                  />
                ))}
                {haze > 0 && <span className="sky-haze" style={{ opacity: haze.toFixed(2) }} />}
                {moon && <SkyMoon illumination={moon.illumination} waxing={moon.waxing} />}
                {isBest && (
                  <span className="sky-tag"><Star size={11} fill="currentColor" />{dict.home.sevenBest}</span>
                )}
                {isBest && (
                  <svg className="sky-spark" viewBox="0 0 24 24"><path d="M12 1c.7 6.4 4.6 10.3 11 11-6.4.7-10.3 4.6-11 11-.7-6.4-4.6-10.3-11-11 6.4-.7 10.3-4.6 11-11z" fill="currentColor" /></svg>
                )}
                {winds > 0 && (
                  <span className="sky-wind" style={{ "--gust": `${Math.max(1.6, 3.6 - (gust ?? 0) / 25).toFixed(1)}s` } as CSSProperties}>
                    {Array.from({ length: winds }, (_, l) => <span key={l} style={{ width: `${Math.min(100, 30 + (gust ?? 0) * 1.4 - l * 12)}%` }} />)}
                  </span>
                )}
              </span>
              {isBest && (
                <span className="sky-camp" aria-hidden style={{ "--ridge": ridgeAt(locale === "ar" ? 1 - (i + 0.5) / nights.length : (i + 0.5) / nights.length).toFixed(3) } as CSSProperties}>
                  <span className="sky-camp-glow" />
                  <Camp />
                </span>
              )}
              <span className="sky-labels" aria-hidden>
                <span className="sky-wd">
                  {i === 0 ? dict.common.tonight : locale === "ar" ? formatWeekday(night, locale) : formatWeekdayShort(night, locale)}
                </span>
                <span className="sky-dd num">{Number(night.slice(8))}</span>
                <span className="sky-rt" data-r={best ? r : "unknown"}>{best ? dict.rating[r] : dict.home.sky.unscored}</span>
                {temps[i] && (
                  <span className="sky-tp num">
                    <bdi dir="ltr">{temps[i]!.evening}°</bdi>
                    {temps[i]!.coldest !== undefined && <><span className="sky-tp-sep">/</span><bdi dir="ltr">{temps[i]!.coldest}°</bdi></>}
                  </span>
                )}
              </span>
              <span className="sky-ring" aria-hidden />
            </button>
          </li>
        );
      })}
    </ol>
    {temps.some(Boolean) && (
      <p className="sky-tkey">
        <Thermometer aria-hidden size={13} />
        <span>{dict.home.sky.tempKey}</span>
      </p>
    )}
    </SkyBand>
  );
}

/** The sky the windows stand in: night gradient, the Milky Way (strong when stargazing) and the dunes. */
function SkyBand({ mode, busy = false, children }: { mode: Experience; busy?: boolean; children: React.ReactNode }) {
  return (
    <div className="sky" data-mode={mode} aria-busy={busy || undefined}>
      <div className="sky-bg" aria-hidden><span className="sky-milky" /><span className="sky-horizon" /></div>
      <svg className="sky-dunes" viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true" focusable="false">
        <path className="far" d="M0 46 C90 30 170 22 260 34 C350 46 420 62 520 48 C620 34 700 18 800 26 C880 32 950 44 1000 40 V100 H0Z" />
        <path className="ridge" d="M0 46 C90 30 170 22 260 34 C350 46 420 62 520 48 C620 34 700 18 800 26 C880 32 950 44 1000 40" />
        <path className="near" d="M0 74 C120 62 240 60 360 68 C470 75 560 78 680 70 C790 63 900 60 1000 66 V100 H0Z" />
      </svg>
      {children}
    </div>
  );
}

/** Seven sky-shaped placeholders while the forecast loads. */
export function SevenNightsLoading({ mode }: { mode: Experience }) {
  return (
    <SkyBand mode={mode} busy>
    <ol className="sky-nights sky-nights--loading" aria-hidden>
      {Array.from({ length: 7 }, (_, i) => (
        <li key={i} className="min-w-0">
          <span className="sky-night">
            <span className="sky-window"><span className="sky-shimmer" style={{ animationDelay: `${i * 90}ms` }} /></span>
            <span className="sky-labels">
              <span className="sky-bone sky-bone--wd" />
              <span className="sky-bone sky-bone--dd" />
              <span className="sky-bone sky-bone--rt" />
            </span>
          </span>
        </li>
      ))}
    </ol>
    </SkyBand>
  );
}

/** The four-step meter that sits beside a rating word; never colour alone. */
export function RatingMeter({ value }: { value: Rating }) {
  return (
    <span className="rating-meter" aria-hidden>
      {[1, 2, 3, 4].map((k) => <i key={k} className={k <= LEVEL[value] ? "on" : undefined} />)}
    </span>
  );
}

function factorList(factors: Factor[], locale: "ar" | "en", names: Record<Factor, string>) {
  const words = factors.map((f) => (locale === "ar" ? names[f] : names[f].toLowerCase()));
  return new Intl.ListFormat(locale === "ar" ? "ar" : "en", { type: "conjunction" }).format(words);
}

/** Why some nights have no rating: kept close to the sky, behind one disclosure. */
export function WeekLegend({ nights, className = "" }: { nights: NightPick[]; className?: string }) {
  const { locale, dict } = useI18n();
  const t = dict.home;
  const incomplete = nights.filter((n) => !n.best);
  if (!incomplete.length) return null;
  const missing = [...new Set(incomplete.flatMap((n) => n.missing))];
  const days = new Intl.ListFormat(locale === "ar" ? "ar" : "en", { type: "conjunction" }).format(incomplete.map((n) => formatWeekday(n.night, locale)));
  return (
    <details className={`week-legend small ${className}`}>
      <summary>{t.weekMissingSummary(incomplete.length)}</summary>
      <p>{missing.length ? t.weekMissing(days, factorList(missing, locale, dict.factor)) : t.weekIncomplete}</p>
    </details>
  );
}
