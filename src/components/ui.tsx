"use client";

import { CircleAlert, RotateCcw } from "lucide-react";
import type { CSSProperties } from "react";
import type { ClientErrorCode } from "@/lib/client-api";
import { rating, type Rating } from "@/lib/score";
import type { Factor, FactorScore } from "@/lib/types";
import { useI18n } from "./locale-provider";
import { formatDayMonth } from "@/lib/i18n";

export function CoverageNotice({ nights }: { nights: string[] }) {
  const { locale, dict } = useI18n();
  const dates = [...new Set(nights)];
  if (!dates.length) return null;
  return (
    <details className="week-legend sky-missing small">
      <summary>{dict.home.weekMissingSummary(dates.length)}</summary>
      <p>{dict.plan.coverageNotice(dates.map(date => formatDayMonth(date, locale)).join(locale === "ar" ? "، " : ", "))}</p>
    </details>
  );
}

export const RATING_COLOR: Record<Rating, string> = {
  excellent: "var(--color-good)",
  good: "var(--color-good)",
  fair: "var(--color-fair)",
  poor: "var(--color-poor)",
  unknown: "var(--color-ink-2)",
};

export function ErrorState({
  code,
  onRetry,
  className = "",
}: {
  code: ClientErrorCode;
  onRetry?: () => void;
  className?: string;
}) {
  const { dict } = useI18n();
  return (
    <div role="alert" className={`state-card ${className}`}>
      <p><CircleAlert aria-hidden size={18} /><span>{dict.errors[code] ?? dict.errors.internal}</span></p>
      {onRetry && (
        <button type="button" className="btn-quiet" onClick={onRetry}>
          <RotateCcw aria-hidden size={16} />
          {dict.common.retry}
        </button>
      )}
    </div>
  );
}

/** The score as a large figure with its rating word; never colour alone. */
export function ScoreFigure({ score, size = "md", dark = false }: { score: number | null; size?: "sm" | "md" | "lg"; dark?: boolean }) {
  const { dict } = useI18n();
  const r = rating(score);
  const sizes = { sm: "lead", md: "sub", lg: "display" };
  return (
    <div className={`flex gap-3 ${size === "sm" ? "items-baseline" : "items-center"}`}>
      <span className={size === "sm" ? "" : `score-orbit ${size === "lg" ? "score-orbit-lg" : ""}`}>
        {size !== "sm" && (
          <svg viewBox="0 0 88 88" aria-hidden="true" style={{ color: dark ? "var(--color-star)" : RATING_COLOR[r] }}>
            <circle className="score-track" cx="44" cy="44" r="40" fill="none" stroke="currentColor" strokeWidth="2" />
            {score !== null && <circle key={score} className="score-progress" cx="44" cy="44" r="40" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" style={{ "--score-offset": 251.33 * (1 - score / 100) } as CSSProperties} />}
          </svg>
        )}
        <span className={`num font-light leading-none ${size === "lg" ? "text-[3.5rem]" : sizes[size]}`}>{score ?? "—"}</span>
      </span>
      <span className="small font-medium" style={{ color: dark ? undefined : RATING_COLOR[r] }}>
        {dict.rating[r]}
      </span>
    </div>
  );
}

/** Horizontal bar per factor: value, weight and score, readable without colour. */
export function FactorBars({
  factors,
  dealbreakers = [],
  dark = false,
}: {
  factors: FactorScore[];
  dealbreakers?: Factor[];
  dark?: boolean;
}) {
  const { locale, dict } = useI18n();
  const track = dark ? "bg-night-3" : "bg-white/[0.06]";
  const fill = dark ? "bg-star" : "bg-star-2";
  return (
    <div>
    <ul className="flex flex-col gap-4">
      {factors.map((f) => (
        <li key={f.factor}>
          <div className="flex items-baseline justify-between gap-3">
            <span>
              {dict.factor[f.factor]}
              {dealbreakers.includes(f.factor) && (
                <span className="ms-2 small text-caution">
                  {dict.plan.dealbreaker}
                </span>
              )}
            </span>
            <span className="small num muted" dir="ltr">
              {f.value === null ? "—" : locale === "ar" ? f.value.replaceAll("km/h", "كم/س").replaceAll("°C", "°").replaceAll("μg/m³", "ميكروغرام/م³") : f.value}
            </span>
          </div>
          <div className="mt-1.5 flex items-center gap-3">
            <div className={`h-1.5 flex-1 overflow-hidden rounded-full ${track}`} aria-hidden>
              {f.score !== null && <div key={f.score} className={`factor-fill h-full rounded-full ${fill}`} style={{ width: `${f.score}%` }} />}
            </div>
            <span className="small num muted min-w-16 whitespace-nowrap text-end">
              {f.score === null ? dict.plan.missing : `${f.score}/100`}
            </span>
          </div>
        </li>
      ))}
    </ul>
    <details className="small mt-5 border-t border-line pt-1">
      <summary className="quiet-link">{dict.plan.weightDetails}</summary>
      <ul className="mt-2 space-y-3 text-star-2">
        {factors.map(factor => <li key={factor.factor}><span className="text-star">{dict.factor[factor.factor]} · <bdi className="num">{Math.round(factor.weight * 100)}%</bdi></span><p>{dict.factorHint[factor.factor]}</p></li>)}
      </ul>
    </details>
    </div>
  );
}

/** Moon drawn from its illuminated fraction; waxing is lit on the right as seen from the north. */
export function MoonGlyph({ illumination, waxing, size = 40 }: { illumination: number; waxing: boolean; size?: number }) {
  const r = 20;
  // Terminator ellipse x-radius: 1 at new/full, 0 at quarter.
  const k = Math.abs(1 - 2 * illumination) * r;
  const litRight = waxing;
  const sweepOuter = litRight ? 1 : 0;
  // Gibbous (>50%) bulges the terminator into the dark side.
  const sweepInner = illumination > 0.5 ? sweepOuter : 1 - sweepOuter;
  const d = `M ${r} 0 A ${r} ${r} 0 0 ${sweepOuter} ${r} ${2 * r} A ${k} ${r} 0 0 ${sweepInner} ${r} 0 Z`;
  return (
    <svg width={size} height={size} viewBox="-2 -2 44 44" aria-hidden className="shrink-0">
      <circle cx={r} cy={r} r={r} fill="rgb(239 230 214 / 12%)" />
      {illumination > 0.02 && <path d={d} fill="#f3ead6" />}
    </svg>
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div aria-hidden className={`skeleton ${className}`} />;
}

/** A quiet night for pages with nothing to show: one star over a dune and an empty, dashed window. */
export function LoneNight() {
  return (
    <svg className="lone-night" viewBox="0 0 240 120" aria-hidden focusable="false">
      <rect x="92" y="14" width="56" height="78" rx="14" fill="none" stroke="currentColor" strokeOpacity="0.28" strokeDasharray="4 5" />
      <circle className="lone-night-star" cx="120" cy="40" r="2.6" fill="var(--accent, #ef9152)" />
      <path d="M0 104 C 60 84, 110 86, 150 96 S 220 108, 240 100 L 240 120 L 0 120 Z" fill="currentColor" fillOpacity="0.07" />
      <path d="M0 104 C 60 84, 110 86, 150 96 S 220 108, 240 100" fill="none" stroke="currentColor" strokeOpacity="0.22" />
    </svg>
  );
}
