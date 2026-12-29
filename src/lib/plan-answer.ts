/**
 * Answers about the plan written from its own facts, with no language model: distance, drive time,
 * when to leave, the permit, packing and the forecast. The chat and the server both use it, so an
 * answer always agrees with the plan on screen and works when the AI provider is down.
 */
import type { NightSummary, ScoreRow } from "./api-types";
import { buildChecklist, type ChecklistItem } from "./checklist";
import { estimateDrive, getDestination } from "./destinations";
import { approxHours, DICTS, formatNight, listJoin, ltr, startName } from "./i18n";
import { startOf } from "./origin";
import { nightReasons } from "./reasons";
import { rating } from "./score";
import type { Locale, PermitStatus, PlanPrefs } from "./types";

export type PlanTopic = "explain" | "distance" | "duration" | "leave" | "permit" | "pack" | "closer" | "weather";

/** Sunset minus the rounded drive estimate the plan shows, down to a quarter hour ("15:45"). */
export function leaveBy(sunset: string | null | undefined, driveHours: number): string | null {
  if (!sunset) return null;
  const [h, min] = sunset.split(":").map(Number);
  const total = h * 60 + min - Math.max(0.5, Math.round(driveHours * 2) / 2) * 60;
  if (!Number.isFinite(total) || total < 0) return null;
  const q = Math.floor(total / 15) * 15;
  return `${String(Math.floor(q / 60)).padStart(2, "0")}:${String(q % 60).padStart(2, "0")}`;
}

/** The few items worth naming in a chat: this night's weather or sky items lead, then the basics. */
export function keyItems(checklist: ChecklistItem[], count: number): ChecklistItem[] {
  const rank = (i: ChecklistItem) => (i.id === "permit" ? 0 : i.group === "weather" || i.group === "stars" ? 1 : ["water", "fuelwood", "firstaid"].includes(i.id) ? 2 : 3);
  return [...checklist].sort((a, b) => rank(a) - rank(b)).slice(0, count);
}

export interface PlanSummary {
  place: string;
  start: string;
  date: string;
  mode: PlanPrefs["experience"];
  people: number;
  roadKm: number;
  driveHours: number;
  sunset: string | null;
  leave: string | null;
  permit: PermitStatus;
  items: string[];
  itemCount: number;
  metrics: NightSummary | null;
  row: ScoreRow;
}

/** The facts behind the plan on screen; null when the place is unknown. */
export function planSummary(row: ScoreRow, metrics: NightSummary | null | undefined, prefs: PlanPrefs, locale: Locale): PlanSummary | null {
  const dest = getDestination(row.slug);
  if (!dest) return null;
  const drive = estimateDrive(dest, startOf(prefs));
  const checklist = buildChecklist({ experience: prefs.experience, groupSize: prefs.groupSize, metrics: metrics ?? null, permitStatus: dest.permit.status });
  return {
    place: dest.name[locale],
    start: startName(DICTS[locale], prefs),
    date: row.date,
    mode: prefs.experience,
    people: prefs.groupSize,
    roadKm: drive.roadKm,
    driveHours: drive.hours,
    sunset: metrics?.sunset ?? null,
    leave: leaveBy(metrics?.sunset, drive.hours),
    permit: dest.permit.status,
    // The permit has its own line, and the arrival item repeats the time to leave.
    items: keyItems(checklist.filter((i) => i.id !== "permit" && i.id !== "arrive"), 5).map((i) => i.label[locale]),
    itemCount: checklist.length,
    metrics: metrics ?? null,
    row,
  };
}

/** "15:45" as people say it: "3:45 العصر" / "3:45 pm". */
export function spokenTime(time: string, locale: Locale): string {
  const [h, m] = time.split(":").map(Number);
  const clock = `${h % 12 || 12}:${String(m).padStart(2, "0")}`;
  if (locale === "en") return `${clock} ${h < 12 ? "am" : "pm"}`;
  const at = h + m / 60;
  return `${clock} ${at < 5 ? "الفجر" : at < 12 ? "الصبح" : at < 15 ? "الظهر" : at < 17.5 ? "العصر" : at < 19 ? "المغرب" : "الليل"}`;
}

const people = (n: number, ar: boolean) =>
  ar ? (n === 1 ? "لشخص واحد" : n === 2 ? "لشخصين" : n <= 10 ? `لـ${n} أشخاص` : `لـ${n} شخصًا`) : n === 1 ? "for one person" : `for ${n} people`;

function permitLine(p: PlanSummary, ar: boolean): string {
  switch (p.permit) {
    case "permit_required":
      return ar
        ? `التخييم في ${p.place} يحتاج تصريح: اطلبه من منصة نباتي قبل الطلعة، وتأكد فيها من الموسم الحالي.`
        : `Camping at ${p.place} needs a permit: request it on the Nabati platform before you go, and check the current season there.`;
    case "verified_permitted":
      return ar ? `التخييم مسموح في ${p.place} حسب المصدر الرسمي في صفحة المكان.` : `Camping is permitted at ${p.place}, according to the official source on its page.`;
    case "restricted":
      return ar ? `التخييم في ${p.place} مقيّد. شوف المصدر الرسمي في صفحة المكان قبل الطلعة.` : `Camping at ${p.place} is restricted. See the official source on its page before you go.`;
    default:
      return ar
        ? `ما لقينا مصدر رسمي يأكد قواعد التخييم الحالية في ${p.place}. تأكد من الجهة المسؤولة قبل الطلعة.`
        : `We found no official source for the current camping rules at ${p.place}. Check with the responsible authority before you go.`;
  }
}

/** The forecast's own numbers for the night; only what was measured. */
function weatherLine(p: PlanSummary, locale: Locale): string {
  const ar = locale === "ar";
  const m = p.metrics;
  const n = (v: number | null) => (v === null ? null : Math.round(v));
  const parts: string[] = [];
  const add = (v: number | null, text: (x: number) => string) => {
    const x = n(v);
    if (x !== null) parts.push(text(x));
  };
  if (m) {
    add(m.eveningTemp, (x) => (ar ? `${ltr(`${x}°`)} أول الليل` : `${x}° early evening`));
    add(m.minFeels, (x) => (ar ? `أبرد إحساس ${ltr(`${x}°`)}` : `feels like ${x}° at its coldest`));
    add(m.maxGust, (x) => (ar ? `أقوى هبة هوا ${x}\u00a0كم\u2060/\u2060س` : `gusts up to ${x} km/h`));
    add(m.maxPrecipProb, (x) => (ar ? `احتمال المطر ${ltr(`${x}%`)}` : `${x}% chance of rain`));
    add(m.meanCloud, (x) => (ar ? `الغيم ${ltr(`${x}%`)}` : `${x}% cloud`));
  }
  if (!parts.length) return ar ? "بيانات الجو لهالليلة ناقصة." : "Weather data for this night is missing.";
  return ar ? `الجو المتوقع: ${listJoin(parts, locale)}.` : `Expected weather: ${listJoin(parts, locale)}.`;
}

/** The app's verdict in one line, with the reason that weighs most against a poor night. */
function verdictLine(p: PlanSummary, locale: Locale): string | null {
  if (rating(p.row.score) !== "poor") return null;
  const t = DICTS[locale].reasons;
  const caution = p.metrics ? nightReasons(p.row, p.metrics, 1).find((r) => r.tone === "caution") : undefined;
  const why = caution ? ` (${t.caution[caution.factor]}${locale === "ar" ? "، " : ", "}${t.detail[caution.factor](caution.values)})` : "";
  return locale === "ar" ? `بس انتبه: حسب تقييم كشتة هالليلة غير مناسبة${why}.` : `Watch out: by KASHTA's scores this night isn't suitable${why}.`;
}

/**
 * The answer to the topics asked about, one line each. `why` adds the reason for the time to leave
 * ("why so early?"). The full explanation covers every topic, so it stands alone.
 */
export function planText(p: PlanSummary, topics: PlanTopic[], locale: Locale, opts: { why?: boolean } = {}): string {
  const ar = locale === "ar";
  const night = formatNight(p.date, locale);
  const hours = approxHours(p.driveHours, locale).replace(/^~/, "about ").replace(/ h$/, p.driveHours <= 1.2 && p.driveHours >= 0.8 ? " hour" : " hours");
  const drive = ar ? `المشوار من ${p.start} إلى ${p.place} ${p.roadKm} كم تقريبًا، ${hours} بالسيارة.` : `It's roughly ${p.roadKm} km from ${p.start} to ${p.place}, ${hours} by car (an estimate).`;
  const method = ar ? "هذا تقدير من المسافة بين النقطتين، مو من مسار فعلي، فتأكد من الخرائط قبل الطلعة." : "That's estimated from the distance between the two points, not from an actual route, so check a map before you go.";
  const early = opts.why
    ? ar ? ` السبب: الغروب ${p.sunset && spokenTime(p.sunset, locale)} والمشوار ${hours}، والوصول بالنور أسهل للتنصيب.` : ` That's because sunset is at ${p.sunset && spokenTime(p.sunset, locale)} and the drive takes ${hours}; setting up is easier in daylight.`
    : "";
  const leave = p.leave && p.sunset
    ? (ar
        ? `اطلع من ${p.start} قبل ${spokenTime(p.leave, locale)} عشان توصل قبل الغروب${opts.why ? "" : ` (${spokenTime(p.sunset, locale)})`}.`
        : `Leave ${p.start} by ${spokenTime(p.leave, locale)} to arrive before sunset${opts.why ? "" : ` (${spokenTime(p.sunset, locale)})`}.`) + early
    : ar ? `ما أقدر أحسب وقت الطلعة الحين، لأن وقت الغروب مو متوفر أو المشوار طويل. ${drive}` : `I can't work out a time to leave: the sunset time is missing or the drive is too long. ${drive}`;
  const pack = (n: number) => ar ? `جهّز: ${p.items.slice(0, n).join(ar ? "؛ " : "; ")}. والقائمة كاملة في صفحة المكان.` : `Pack: ${p.items.slice(0, n).join(ar ? "؛ " : "; ")}. The full list is on the place page.`;

  if (topics.includes("explain")) {
    const what = ar ? (p.mode === "stars" ? "طلعتك لرصد النجوم" : "كشتتك") : p.mode === "stars" ? "Your stargazing trip" : "Your kashta";
    return [
      ar ? `${what} يوم ${night}، ${people(p.people, ar)}، من ${p.start} إلى ${p.place}.` : `${what} is on ${night}, ${people(p.people, ar)}, from ${p.start} to ${p.place}.`,
      ar ? `المشوار ${p.roadKm} كم تقريبًا، ${hours} بالسيارة.` : `The drive is roughly ${p.roadKm} km, ${hours} by car (an estimate).`,
      ...(p.leave ? [leave] : []),
      permitLine(p, ar),
      weatherLine(p, locale),
      ...[verdictLine(p, locale)].filter((x): x is string => x !== null),
      pack(3),
    ].join("\n");
  }
  const lines: string[] = [];
  if (topics.includes("closer")) {
    lines.push(ar
      ? `${p.place} يبعد حوالي ${p.roadKm} كم من ${p.start}. عشان يطلع لك مكان أقرب، قلل حد المشوار أو غيّر مدينة الانطلاق، وهذا يغيّر المكان المقترح. ما غيّرت شي في خطتك.`
      : `${p.place} is roughly ${p.roadKm} km from ${p.start}. To get somewhere closer, lower the drive limit or change your starting city; that changes the suggested place. I haven't changed your plan.`);
  } else if (topics.includes("distance") || topics.includes("duration")) lines.push(opts.why && !topics.includes("leave") ? `${drive} ${method}` : drive);
  if (topics.includes("leave")) lines.push(leave);
  if (topics.includes("permit")) lines.push(permitLine(p, ar));
  if (topics.includes("weather")) lines.push(weatherLine(p, locale));
  if (topics.includes("pack")) lines.push(pack(5));
  return lines.join("\n");
}
