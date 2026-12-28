"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, Minus, Plus } from "lucide-react";
import { buildChecklist, type ChecklistGroup, type ChecklistItem } from "@/lib/checklist";
import { getDestination } from "@/lib/destinations";
import { loadPrefs, savePrefs } from "@/lib/prefs-storage";
import type { Experience, NightMetrics } from "@/lib/types";
import { useI18n } from "./locale-provider";

const GROUP_ORDER: ChecklistGroup[] = ["documents", "vehicle", "camp", "weather", "stars"];
const DEFAULT_GROUPS = new Set<ChecklistGroup>(["documents", "vehicle"]);

function storageKey(slug: string, date: string) {
  return `kashta:checklist:${slug}:${date}`;
}

export function ChecklistPanel({
  slug,
  date,
  nightLabel,
  experience,
  groupSize: initialGroupSize,
  metrics,
  aiItems = [],
  dark = false,
}: {
  slug: string;
  date: string;
  nightLabel: string;
  experience: Experience;
  groupSize: number;
  metrics: NightMetrics | null;
  aiItems?: string[];
  dark?: boolean;
}) {
  const { locale, dict } = useI18n();
  const [groupSize, setGroupSize] = useState(initialGroupSize);
  const changeGroup = (n: number) => {
    const next = Math.min(40, Math.max(1, n));
    setGroupSize(next);
    savePrefs({ ...loadPrefs(), groupSize: next });
  };
  const items = useMemo(() => buildChecklist({ experience, groupSize, metrics, permitStatus: getDestination(slug)?.permit.status }), [experience, groupSize, metrics, slug]);
  const mainItems = items.filter((item) => DEFAULT_GROUPS.has(item.group));
  const moreItems = items.filter((item) => !DEFAULT_GROUPS.has(item.group));
  const moreCount = moreItems.length + aiItems.length;
  const allIds = [...items.map((i) => i.id), ...aiItems.map((_, i) => `ai-${i}`)];
  const [checked, setChecked] = useState<Set<string>>(new Set());

  useEffect(() => {
    // Restore ticks saved on this device for this site and night.
    let saved: string[] = [];
    try {
      saved = JSON.parse(window.localStorage.getItem(storageKey(slug, date)) ?? "[]");
    } catch {
      saved = [];
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setChecked(new Set(Array.isArray(saved) ? saved : []));
  }, [slug, date]);

  const toggle = (id: string) => {
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      try {
        window.localStorage.setItem(storageKey(slug, date), JSON.stringify([...next]));
      } catch {
        /* storage unavailable: ticks last for this visit only */
      }
      return next;
    });
  };

  const reset = () => {
    setChecked(new Set());
    try {
      window.localStorage.removeItem(storageKey(slug, date));
    } catch {
      /* ignore */
    }
  };

  const done = allIds.filter((id) => checked.has(id)).length;
  const renderGroups = (groupItems: ChecklistItem[]) => (
    <div className="grid gap-x-12 gap-y-8 md:grid-cols-2">
      {GROUP_ORDER.map((g) => {
        const rows = groupItems.filter((item) => item.group === g);
        if (!rows.length) return null;
        return (
          <section key={g} aria-label={dict.detail.groups[g]}>
            <h3 className="small mb-1 muted">{dict.detail.groups[g]}</h3>
            <ul>
              {rows.map((i) => (
                <ChecklistRow key={i.id} label={i.label[locale]} why={i.why?.[locale]} on={checked.has(i.id)} onToggle={() => toggle(i.id)} dark={dark} />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );

  return (
    <div>
      <div className="group-step mb-5" role="group" aria-labelledby={`group-${slug}`}>
        <span id={`group-${slug}`} className="small muted">{dict.detail.groupSize}</span>
        <button type="button" aria-label={locale === "ar" ? "أنقص شخص" : "One fewer person"} disabled={groupSize <= 1} onClick={() => changeGroup(groupSize - 1)}>
          <Minus aria-hidden size={16} />
        </button>
        <output className="num" aria-live="polite">{groupSize}</output>
        <button type="button" aria-label={locale === "ar" ? "زد شخص" : "One more person"} disabled={groupSize >= 40} onClick={() => changeGroup(groupSize + 1)}>
          <Plus aria-hidden size={16} />
        </button>
      </div>
      <div className="flex flex-wrap items-baseline justify-between gap-4">
        <p className="max-w-[52ch] small muted">{dict.detail.checklistLead(groupSize, nightLabel)}</p>
        <div className="flex items-center gap-4">
          <span className="num" aria-live="polite">
            {dict.detail.progress(done, allIds.length)}
          </span>
          <button type="button" onClick={reset} className="quiet-link" disabled={done === 0}>
            {dict.detail.reset}
          </button>
        </div>
      </div>
      <div className="mt-6">{renderGroups(mainItems)}</div>
      {moreCount > 0 && (
        <details className="checklist-more mt-4">
          <summary className="quiet-link">
            {dict.detail.checklistMore(moreCount)}
          </summary>
          <div className="mt-4">
            {renderGroups(moreItems)}
            {aiItems.length > 0 && (
              <section aria-label={dict.detail.aiItems} className="mt-8">
                <h3 className="small mb-1 muted">{dict.detail.aiItems}</h3>
                <ul>
                  {aiItems.map((text, i) => (
                    <ChecklistRow key={`ai-${i}`} label={text} on={checked.has(`ai-${i}`)} onToggle={() => toggle(`ai-${i}`)} dark={dark} />
                  ))}
                </ul>
              </section>
            )}
          </div>
        </details>
      )}
    </div>
  );
}

function ChecklistRow({
  label,
  why,
  on,
  onToggle,
}: {
  label: string;
  why?: string;
  on: boolean;
  onToggle: () => void;
  dark?: boolean;
}) {
  return (
    <li>
      <label className="check-row">
        <input type="checkbox" checked={on} onChange={onToggle} />
        <span className="check-box" aria-hidden><Check size={14} strokeWidth={3} /></span>
        <span className="min-w-0">
          <span className="check-label">{label}</span>
          {why && <span className="small muted mt-0.5 block">{why}</span>}
        </span>
      </label>
    </li>
  );
}
