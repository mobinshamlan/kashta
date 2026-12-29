import { getDestination } from "./destinations";
import { addDays } from "./nights";
import type { Experience, Locale } from "./types";

const TEXT = {
  ar: {
    title: { kashta: "كشتة", stars: "طلعة نجوم" },
    leave: (time: string) => `اطلع قبل ${time} عشان توصل قبل الغروب، على تقدير المشوار.`,
    permit: "التصريح:",
    plan: "الخطة وآخر توقع للجو:",
    remind: "بكرة طلعتك: جهّز أغراضك وتأكد من التصريح والجو.",
  },
  en: {
    title: { kashta: "Kashta", stars: "Stargazing" },
    leave: (time: string) => `Leave by ${time} to arrive before sunset, based on the estimated drive.`,
    permit: "Permit:",
    plan: "Your plan and the latest forecast:",
    remind: "Your trip is tomorrow: pack, and check the permit and the weather.",
  },
};

const PLAN_KEYS = ["mode", "night", "place", "city", "group", "drive", "temp", "wind", "pri"];

/** A calendar file (iCalendar, RFC 5545) for one trip, or null if the request isn't a real plan. */
export function tripCalendar(params: URLSearchParams, site: string, now = new Date()): string | null {
  const night = params.get("night") ?? "";
  const mode = params.get("mode");
  const place = getDestination(params.get("place") ?? "");
  const leave = params.get("leave");
  const day = new Date(`${night}T12:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(night) || Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== night) return null;
  if (!place || (mode !== "kashta" && mode !== "stars") || !place.experiences.includes(mode as Experience)) return null;
  if (leave !== null && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(leave)) return null;
  const locale: Locale = params.get("lang") === "en" ? "en" : "ar";
  const t = TEXT[locale];

  // Only the plan's own settings go into the link back.
  const plan = new URL("/", site);
  for (const k of PLAN_KEYS) {
    const v = params.get(k);
    if (v && /^[a-z0-9.,-]{1,80}$/i.test(v)) plan.searchParams.set(k, v);
  }
  plan.searchParams.set("step", "4");

  const start = new Date(`${night}T${leave ?? "16:00"}:00+03:00`);
  // The app plans the evening, not how long you stay: the entry ends at midnight.
  const end = new Date(`${addDays(night, 1)}T00:00:00+03:00`);
  const notes = [
    leave ? t.leave(leave) : null,
    place.permit.applyUrl ? `${t.permit} ${place.permit.applyUrl}` : null,
    `${t.plan} ${plan.href}`,
  ].filter(Boolean).join("\n");

  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//KASHTA//Trip//AR",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${place.slug}-${night}@kashta`,
    `DTSTAMP:${stamp(now)}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:${esc(`${t.title[mode as Experience]}: ${place.name[locale]}`)}`,
    `LOCATION:${esc(place.name[locale])}`,
    `GEO:${place.lat};${place.lon}`,
    `DESCRIPTION:${esc(notes)}`,
    `URL:${plan.href}`,
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${esc(t.remind)}`,
    "TRIGGER:-P1D",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ].map(fold).join("\r\n") + "\r\n";
}

const stamp = (d: Date) => d.toISOString().replace(/[-:]|\.\d{3}/g, "");
const esc = (s: string) => s.replace(/[\;,]/g, (c) => `\\${c}`).replace(/\n/g, "\\n");

/** Lines longer than 75 bytes continue on the next line after a space; letters are never split. */
function fold(line: string): string {
  const size = (s: string) => new TextEncoder().encode(s).length;
  let out = "";
  let used = 0;
  for (const ch of line) {
    const n = size(ch);
    if (used + n > 74) {
      out += "\r\n ";
      used = 1;
    }
    out += ch;
    used += n;
  }
  return out;
}
