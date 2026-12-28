"use client";

import { Check, Flame, Sparkles } from "lucide-react";
import { useId } from "react";
import type { Experience } from "@/lib/types";
import { useI18n } from "./locale-provider";
import { Camp } from "./night-scene";

/** Kashta or stargazing: one choice, two real radio inputs. */
export function ModeSwitch({
  value,
  onChange,
  tone = "night",
  legend,
  className = "",
}: {
  value: Experience;
  onChange: (next: Experience) => void;
  tone?: "night" | "sand";
  legend?: string;
  className?: string;
}) {
  const { dict } = useI18n();
  const name = useId();
  return (
    <fieldset className={className}>
      <legend className={legend ? "small mb-3 font-medium" : "sr-only"}>{legend ?? dict.plan.experienceLabel}</legend>
      <div className={`mode-switch ${tone === "sand" ? "on-sand" : ""}`}>
        {(["kashta", "stars"] as const).map((x) => (
          <label key={x} className="mode-option" data-opt={x}>
            <input type="radio" name={name} value={x} checked={value === x} onChange={() => onChange(x)} />
            {x === "kashta" ? <Flame aria-hidden size={18} /> : <Sparkles aria-hidden size={18} />}
            {dict.experience[x]}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** A few stars around one bright one: the stargazing card's picture. */
function StarsArt() {
  return (
    <svg className="choice-stars" viewBox="0 0 120 60" aria-hidden="true" focusable="false">
      <path d="M60 10c.9 8.3 6 13.4 14.3 14.3-8.3.9-13.4 6-14.3 14.3-.9-8.3-6-13.4-14.3-14.3 8.3-.9 13.4-6 14.3-14.3z" fill="currentColor" />
      {[[18, 14, 1.6], [34, 36, 1.1], [26, 50, 0.9], [88, 12, 1.3], [100, 34, 1.7], [82, 48, 1], [108, 52, 0.8], [10, 32, 0.8], [46, 6, 0.9], [72, 54, 0.8]].map(([x, y, r]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r={r} fill="currentColor" opacity={0.75} />
      ))}
    </svg>
  );
}

/**
 * The first step's question as two large choices: a picture from the scene, the name and what the
 * night is scored for. Real radio inputs, so keyboards and screen readers get a radio group.
 */
export function ActivityCards({ value, onChange, labelledBy }: { value: Experience; onChange: (next: Experience) => void; labelledBy: string }) {
  const { dict } = useI18n();
  const name = useId();
  return (
    <fieldset className="choice-cards" aria-labelledby={labelledBy}>
      {(["kashta", "stars"] as const).map((x) => (
        <label key={x} className="choice-card" data-opt={x}>
          <input type="radio" className="choice-input" name={name} value={x} checked={value === x} onChange={() => onChange(x)} />
          <span className="choice-art" aria-hidden>{x === "kashta" ? <Camp /> : <StarsArt />}</span>
          <span className="choice-text">
            <span className="choice-name">{dict.experience[x]}</span>
            <span className="choice-line">{dict.home.choiceLine[x]}</span>
          </span>
          <span className="choice-check" aria-hidden><Check size={14} strokeWidth={3} /></span>
        </label>
      ))}
    </fieldset>
  );
}
