/**
 * Guards applied to everything Llama writes before it reaches the page.
 * Pure functions so they can be unit-tested without the network.
 */

/** Pulls the first JSON object out of a model reply (models sometimes wrap it in prose or fences). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end <= start) throw new Error("no JSON object found");
  return JSON.parse(candidate.slice(start, end + 1));
}

const ARABIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";

export function normaliseDigits(text: string): string {
  return text.replace(/[٠-٩]/g, (d) => String(ARABIC_DIGITS.indexOf(d))).replace(/٫/g, ".");
}

export function numbersIn(text: string): number[] {
  return (normaliseDigits(text).match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
}

/**
 * True when every number in `text` matches a number we gave the model (within 0.5).
 * Stops Llama from inventing measurements: a sentence quoting a temperature or wind speed
 * that is not in the forecast we passed is dropped.
 */
export function isGrounded(text: string, allowed: number[]): boolean {
  return numbersIn(text).every((n) => allowed.some((a) => Math.abs(a - n) <= 0.5));
}

export function keepGrounded(items: string[], allowed: number[]): { kept: string[]; dropped: number } {
  const kept = items.filter((t) => isGrounded(t, allowed));
  return { kept, dropped: items.length - kept.length };
}

/** Collects every number in a facts object so the guard knows what Llama may quote. */
export function collectNumbers(value: unknown, out: number[] = []): number[] {
  if (typeof value === "number" && Number.isFinite(value)) {
    out.push(value, Math.round(value));
  } else if (typeof value === "string") {
    out.push(...numbersIn(value));
  } else if (Array.isArray(value)) {
    value.forEach((v) => collectNumbers(v, out));
  } else if (value && typeof value === "object") {
    Object.values(value).forEach((v) => collectNumbers(v, out));
  }
  return out;
}

/** Internal field names (camelCase or snake_case identifiers) must never reach the visitor. */
export function hasInternalKey(text: string): boolean {
  return /\b[a-z]+[A-Z][A-Za-z0-9]*\b|\b[a-z]+_[a-z_]+\b/u.test(text);
}

export type Unit = "km" | "kmh" | "hours" | "driveHours" | "degrees" | "percent" | "dust" | "mm";
/** What may be quoted, by what it measures: a wind gust of 22 km/h doesn't make "22 km away" true. */
export interface Quantities {
  byUnit: Partial<Record<Unit, number[]>>;
  /** Numbers with no unit we know (counts, days of the month). */
  plain: number[];
  /** Clock times as minutes in a 12-hour day, so "15:45" and "3:45" match. */
  times: number[];
}

const UNIT_AFTER: [Unit | "minutes", RegExp][] = [
  ["kmh", /^\s*(?:كم\s*\/\s*(?:س|ساعة)|كيلو(?:متر)?\s*(?:في|ب|\/)\s*ال?ساعة|km\s*\/\s*h|kph|kmh)/iu],
  ["km", /^\s*(?:كم(?!\p{L})|كيلو|km\b|kilomet)/iu],
  ["mm", /^\s*(?:ملم|مم|mm\b|millimet)/iu],
  ["hours", /^\s*(?:ساع|h\b|hrs?\b|hours?\b|-hour)/iu],
  ["minutes", /^\s*(?:دقيق|دقائق|دقايق|min(?:ute)?s?\b)/iu],
  ["degrees", /^\s*(?:°|درج|degree)/iu],
  ["percent", /^\s*(?:%|٪|percent|ب?المئة|ب?المية|في المئة)/iu],
  ["dust", /^\s*(?:[µμ]g|ug\b|ميكرو)/iu],
];
const UNIT_OF_KEY: [Unit, RegExp][] = [
  ["kmh", /Kmh$|^gust$/],
  ["km", /Km$/],
  ["mm", /Mm$/],
  ["hours", /[hH]ours?$|^free$|^dark$/],
  ["degrees", /(?:TempC|LikeC)$|^evening$|^coldest$/],
  ["percent", /Pct$|^chance$|^cloud$|^lit$/],
  ["dust", /[uU]gm3$|^dust$/],
];
const ABOUT_DRIVE = /(?:مشوار|سيارة|السيار|قياد|سواق|توصل|يبعد|تبعد|طريق|\bdriv|\bcar\b|\broad\b|\btrip takes\b|\baway\b)/iu;
const INVISIBLE = /[‎‏⁦-⁩]/gu;

function readNumbers(text: string): { value: number; unit: Unit | null }[] {
  const t = normaliseDigits(text.replace(INVISIBLE, "")).replace(/\d{1,2}:\d{2}/g, " ").replace(/(\d),(?=\d{3}(?!\d))/g, "$1");
  return [...t.matchAll(/(?<![\d.])-?\d+(?:\.\d+)?/g)].map((m) => {
    const unit = UNIT_AFTER.find(([, re]) => re.test(t.slice(m.index + m[0].length)))?.[0] ?? null;
    return unit === "minutes" ? { value: Number(m[0]) / 60, unit: "hours" as const } : { value: Number(m[0]), unit };
  });
}

const timesIn = (text: string) =>
  [...normaliseDigits(text.replace(INVISIBLE, "")).matchAll(/(\d{1,2}):(\d{2})/g)].map((m) => (Number(m[1]) % 12) * 60 + Number(m[2]));

/** Sorts every number in the facts (and in extra text such as the visitor's message) by its unit. */
export function quantitiesIn(facts: unknown, ...texts: string[]): Quantities {
  const out: Quantities = { byUnit: {}, plain: [], times: [] };
  const add = (unit: Unit | null, value: number) => {
    if (unit) (out.byUnit[unit] ??= []).push(value);
    else out.plain.push(value);
  };
  const addText = (text: string) => {
    out.times.push(...timesIn(text));
    readNumbers(text).forEach((n) => add(n.unit, n.value));
  };
  const walk = (value: unknown, key: string, drive: boolean) => {
    if (typeof value === "number" && Number.isFinite(value)) {
      const unit = UNIT_OF_KEY.find(([, re]) => re.test(key))?.[0] ?? null;
      add(unit === "hours" && drive ? "driveHours" : unit, value);
    } else if (typeof value === "string") addText(value);
    else if (Array.isArray(value)) value.forEach((v) => walk(v, key, drive));
    else if (value && typeof value === "object") Object.entries(value).forEach(([k, v]) => walk(v, k, drive || /drive/i.test(k)));
  };
  walk(facts, "", false);
  texts.forEach(addText);
  return out;
}

/** True when every number in `text` is in the facts as the same kind of measurement. Small bare counts (0–10) pass. */
export function isGroundedByUnit(text: string, allowed: Quantities): boolean {
  if (!timesIn(text).every((t) => allowed.times.includes(t))) return false;
  return text.split(/(?<=[.!؟?])\s+|\n/u).every((sentence) =>
    readNumbers(sentence).every(({ value, unit }) => {
      if (!unit) return (Number.isInteger(value) && value >= 0 && value <= 10) || allowed.plain.some((a) => Math.abs(a - value) <= 0.01);
      const pool = unit !== "hours" ? allowed.byUnit[unit] : ABOUT_DRIVE.test(sentence) ? allowed.byUnit.driveHours : [...(allowed.byUnit.hours ?? []), ...(allowed.byUnit.driveHours ?? [])];
      return (pool ?? []).some((a) => Math.abs(a - value) <= 0.5);
    }),
  );
}
