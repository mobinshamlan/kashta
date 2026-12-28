"use client";

import { Check, Flag } from "lucide-react";
import type { CSSProperties, HTMLAttributes, ReactNode } from "react";
import { useI18n } from "./locale-provider";

export type RailStep = {
  n: 1 | 2 | 3 | 4;
  label: string;
  /** What was chosen, shown under a completed step on wider screens. */
  value?: string;
  /** A shorter form of the choice, shown in place of the label on phones. */
  brief?: string;
  /** Whether the step can be opened from here. */
  reachable: boolean;
};

/**
 * One rail for both planners: activity → night → place → plan. Wide screens: four lanterns on a
 * line that fills as the plan advances, the choice under each finished step. Phones: four short
 * segments, each finished one showing what was chosen. Finished steps stay tappable to go back;
 * a step after the current one is "to do" again whenever an earlier choice changes.
 */
export function PlanRail({
  steps,
  step,
  onStep,
  label,
  ready = false,
  showValues = true,
  variant = "sand",
  navigate = false,
  reached,
}: {
  steps: RailStep[];
  step: 1 | 2 | 3 | 4;
  /** The furthest step opened so far, when the visitor can go back to an earlier one: every step
   *  before it is finished, even while an earlier one is on screen. Defaults to `step`. */
  reached?: 1 | 2 | 3 | 4;
  onStep: (n: 1 | 2 | 3 | 4) => void;
  label: string;
  /** Every choice is made and the plan is the next thing: mark the last step as "next", not "current". */
  ready?: boolean;
  showValues?: boolean;
  /** "night": the dark, glassy rail over the scene. */
  variant?: "sand" | "night";
  /** Section navigation: every reachable step (the current one too) scrolls to its section. */
  navigate?: boolean;
}) {
  const { dict } = useI18n();
  const far = Math.max(step, reached ?? step);
  const progress = ready ? 1 : (far - 1) / 3;
  return (
    <nav className={`plan-rail ${variant === "night" ? "plan-rail--night" : ""}`} aria-label={label}>
      <ol style={{ "--rail-progress": progress } as CSSProperties}>
        {steps.map((s) => {
          const done = ready ? s.n < 4 : s.n < far && s.n !== step;
          const current = !ready && s.n === step;
          const state = done ? "done" : current ? "current" : ready && s.n === 4 ? "next" : "todo";
          const clickable = s.reachable && (navigate || !current);
          const brief = s.brief ?? s.value;
          return (
            <li key={s.n} data-state={state}>
              <button
                type="button"
                className="rail-node"
                disabled={!clickable}
                aria-current={current ? "step" : undefined}
                onClick={() => onStep(s.n)}
                aria-label={`${dict.plan.stepOf(s.n, 4)}: ${s.label}${done && s.value ? `, ${s.value}` : ""}`}
              >
                <span className="rail-bar" aria-hidden />
                <span className="rail-dot num" aria-hidden>
                  {done ? <Check size={15} strokeWidth={2.5} /> : s.n === 4 ? <Flag size={14} /> : s.n}
                </span>
                <span className="rail-text" aria-hidden>
                  <span className="rail-label" data-brief={done && brief ? "" : undefined}>{s.label}</span>
                  {done && brief && <span className="rail-brief">{brief}</span>}
                  {showValues && done && s.value && <span className="rail-value">{s.value}</span>}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** A night as briefly as a phone rail allows: "الاثنين 28", "Mon 28". */
export function nightBrief(date: string, locale: "ar" | "en") {
  const d = new Date(`${date}T12:00:00Z`);
  const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale === "ar" ? "ar-SA-u-ca-gregory-nu-latn" : "en-GB", { ...o, timeZone: "UTC" }).format(d);
  return `${f({ weekday: locale === "ar" ? "long" : "short" })} ${f({ day: "numeric" })}`;
}

/**
 * The line above every step's heading, so the page and the rail always name the same step:
 * "Step 2 of 4 · Night".
 */
export function StepKicker({ n, label, className = "", children, ...rest }: { n: 1 | 2 | 3 | 4; label: string; children?: ReactNode } & HTMLAttributes<HTMLParagraphElement>) {
  const { dict } = useI18n();
  return (
    <p {...rest} className={`step-kicker ${className}`}>
      <span className="num">{dict.plan.stepOf(n, 4)}</span>
      <span aria-hidden>·</span>
      <b>{label}</b>
      {children}
    </p>
  );
}
