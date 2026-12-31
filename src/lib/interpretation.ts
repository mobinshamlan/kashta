import type { InterpretedPrefs } from "./schemas";
import type { CityId, Locale } from "./types";

export type UnsupportedInterpretation = "moon_viewing";

const WEEK_PHRASE = /(?:هال(?:أ|ا)سبوع|(?:هذا|هاذا)\s+(?:الأسبوع|الاسبوع)|(?:الأسبوع|الاسبوع)\s+(?:هذا|هاذا)|this\s+week)/iu;
const WEEK_PHRASE_GLOBAL = /(?:هال(?:أ|ا)سبوع|(?:هذا|هاذا)\s+(?:الأسبوع|الاسبوع)|(?:الأسبوع|الاسبوع)\s+(?:هذا|هاذا)|this\s+week)/giu;
const SPECIFIC_DATE_OR_NIGHT = /(?:\b\d{4}-\d{2}-\d{2}\b|الليلة|الليله|اليوم|بكرة|بكره|بكرا|غدًا|غدا|(?:ال|ليل[ةه]\s+)(?:[أا]حد|[أإا]ثنين|ثلاثا|[أا]ربعا|خميس|جمع[ةه]|سبت)|tonight|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday)/iu;
/** A weekday however it is commonly typed, for text whose letters went through foldLetters. */
const FOLDED_DAYS = ["احد", "اثنين", "ثلاثا", "اربعا", "خميس", "جمعه", "سبت"];
const NIGHT_OF = /(?<!\p{L})(?:(ل|(?:الي|ل)\s+)|[وفب])?ليله\s+(?:يوم\s+)?(?:ال)?(احد|اثنين|ثلاثا|اربعا|خميس|جمعه|سبت)ء?(?!\p{L})/gu;
const POSITIVE_MOON_VIEWING = /(?:(?:نبي|نبغى|أبي|ابغى|أبغى|ابي|ودي|أود)\s+)?(?:نشوف|نشاهد|نرى|أشوف|اشوف|أشاهد|اشاهد)\s+(?:القمر|قمر)|\b(?:see|watch|view)\s+(?:the\s+)?moon\b/iu;
const EXPLICIT_DARK_SKY = /(?:ظلام|سماء\s+(?:مظلمة|داكنة)|بدون\s+(?:ضوء\s+)?القمر|ما\s+نبي\s+(?:ضوء\s+)?القمر|مانبي\s+(?:ضوء\s+)?القمر|moonless|no\s+moon(?:light)?|dark\s+sky|avoid\s+moonlight)/iu;
const GROUP_SIZE_MENTION = /(?:(?:حنا|احنا|إحنا|نحن|معنا|عددنا)\s*(?:عدد)?\s*(?:[0-9٠-٩]+|واحد|واحدة|أحد|احد|اثنين|اثنتين|ثلاث|ثلاثة|أربع|أربعة|اربع|اربعة|خمس|خمسة|ست|ستة|سبع|سبعة|ثمان|ثمانية|تسع|تسعة|عشر|عشرة)|(?:[0-9٠-٩]+|واحد|واحدة|أحد|احد|اثنين|اثنتين|ثلاث|ثلاثة|أربع|أربعة|اربع|اربعة|خمس|خمسة|ست|ستة|سبع|سبعة|ثمان|ثمانية|تسع|تسعة|عشر|عشرة|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s*(?:أشخاص|اشخاص|شخص|نفر|people|persons|of\s+us)|(?:we\s+are|we're|group\s+of|party\s+of)\s+(?:[0-9]+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve))/iu;
const KASHTA_MENTION = /(?:كشتة|كشته|نكشت|كشت|تخييم|نخيم|مخيم|جلسة|سواليف|(?<!\p{L})و?(?:ال)?نار(?!\p{L})|kashta|camp(?:ing|fire)?|bonfire|fire)/iu;
const STARS_MENTION = /(?:رصد|نجوم|النجوم|درب\s+التبانة|stargaz|\bstars?\b|milky\s+way)/iu;

// Longest forms first so "تسعة" is not read as "تسع" + "ة", or "ستة" as "ست".
const NUMBER_WORDS: [string, number][] = [
  ["واحدة", 1], ["واحد", 1], ["اثنتين", 2], ["اثنين", 2], ["ثلاثة", 3], ["ثلاث", 3],
  ["أربعة", 4], ["اربعة", 4], ["أربع", 4], ["اربع", 4], ["خمسة", 5], ["خمس", 5],
  ["ستة", 6], ["ست", 6], ["سبعة", 7], ["سبع", 7], ["ثمانية", 8], ["ثمان", 8],
  ["تسعة", 9], ["تسع", 9], ["عشرة", 10], ["عشر", 10],
  ["one", 1], ["two", 2], ["three", 3], ["four", 4], ["five", 5], ["six", 6], ["seven", 7],
  ["eight", 8], ["nine", 9], ["ten", 10], ["eleven", 11], ["twelve", 12],
];
const NUMBER_TOKEN = `(?:[0-9٠-٩]{1,2}|${NUMBER_WORDS.map(([w]) => w).join("|")})`;
const GROUP_BEFORE = new RegExp(`(?:حنا|احنا|إحنا|نحن|معنا|عددنا|we\\s+are|we're|group\\s+of|party\\s+of)\\s*(?:عدد)?\\s*(${NUMBER_TOKEN})(?![\\p{L}])`, "iu");
const GROUP_AFTER = new RegExp(`(?<![\\p{L}])(${NUMBER_TOKEN})\\s*(?:أشخاص|اشخاص|شخص|نفر|people|persons|of\\s+us)`, "iu");

function toNumber(token: string): number | null {
  const digits = token.replace(/[٠-٩]/gu, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
  if (/^\d+$/u.test(digits)) return Number(digits);
  return NUMBER_WORDS.find(([w]) => w === token.toLowerCase())?.[1] ?? null;
}

/** The headcount the user actually wrote, or null. Llama's number is never trusted over the text. */
export function extractGroupSize(text: string): number | null {
  const normalized = normalizeText(text);
  const m = normalized.match(GROUP_BEFORE) ?? normalized.match(GROUP_AFTER);
  if (!m) return null;
  const n = toNumber(m[1]);
  return n !== null && n >= 1 && n <= 40 ? n : null;
}
const TEMPERATURE_MENTION = /(?:حرارة|بارد|برد|معتدل|لطيف|دافئ|دافي|حار|حر|صقيع|جو\s+(?:بارد|معتدل|دافئ|دافي|حار)|temperature|cold|mild|warm|hot)/iu;
const WIND_MENTION = /(?:هوا|هواء|رياح|عواصف|عاصفة|wind)/iu;
const DRIVE_MENTION = /(?:قيادة|سواقة|سوق|ساعة|ساعات|بعيد|قريب|drive|hour|hours|far|near)/iu;
const AVOID_WIND = /(?:ما\s*نبي|مانبي|ما\s*(?:أبي|ابي)|مابغى|ما\s*ابغى|لا\s*(?:نبي|أبي|ابي)|no|avoid)\s*(?:هوا|هواء|رياح|wind)(?:\s+(?:قوي|شديد|strong))?/iu;
const LOW_WIND = /(?:هوا|هواء|رياح|wind)\s+(?:خفيف|قليل|هادئ|low|little)|\blow\s+wind\b/iu;
const AVOID_DUST = /(?:ما\s*نبي|مانبي|ما\s*(?:أبي|ابي)|مابغى|ما\s*ابغى|لا\s*(?:نبي|أبي|ابي)|no|avoid)\s*(?:(?:هوا|هواء|رياح|wind)\s*(?:و|and)\s*)?(?:غبار|تراب|dust)/iu;

/** Starting cities by the names people write; the first one named wins. */
const CITY_NAMES: [CityId, RegExp][] = [
  ["riyadh", /(?:الرياض|الرياظ|riyadh)/iu],
  ["jeddah", /(?:جدة|جده|jeddah|jiddah|jidda)/iu],
  ["makkah", /(?:مكة|مكه|makkah|mecca)/iu],
  ["madinah", /(?:المدينة|المدينه|madinah|medina)/iu],
  ["dammam", /(?:الدمام|الخبر|الظهران|dammam|khobar|dhahran)/iu],
  ["ahsa", /(?:الأحساء|الاحساء|الأحسا|الاحسا|الهفوف|al[- ]?ahsa|\bahsa\b|\bhasa\b|hofuf|hufuf)/iu],
  // Last among the east: "الشرقية" alone means the region, which Dammam has always stood for.
  ["dammam", /(?:الشرقية|الشرقيه)/iu],
  ["buraydah", /(?:بريدة|بريده|القصيم|عنيزة|عنيزه|buraydah|buraidah|qassim|unaizah)/iu],
  ["hail", /(?:حائل|حايل|\bha'?il\b|\bhayil\b)/iu],
  ["tabuk", /(?:تبوك|tabuk|tabouk)/iu],
  ["sakaka", /(?:سكاكا|الجوف|sakaka|al[- ]?jouf|al[- ]?jawf|\bjouf\b|\bjawf\b)/iu],
  ["arar", /(?:عرعر|الحدود الشمالية|\barar\b)/iu],
  ["taif", /(?:الطائف|الطايف|\bta'?if\b)/iu],
  ["baha", /(?:الباحة|الباحه|al[- ]?baha|\bbaha\b)/iu],
  ["abha", /(?:أبها|ابها|خميس مشيط|خميس امشيط|abha|khamis mushait)/iu],
  ["jazan", /(?:جازان|جيزان|jazan|jizan|gizan)/iu],
  ["najran", /(?:نجران|najran)/iu],
];
const FROM_PHRASE = /(?:من|طالع(?:ين)?\s+من|ساكن(?:ين)?\s+(?:في|ب)|في|from|in|based in|leaving)\s*$/iu;

/** Every start city the text names, wherever it appears. */
export function namedCities(text: string): CityId[] {
  const normalized = normalizeText(text);
  return [...new Set(CITY_NAMES.filter(([, re]) => re.test(normalized)).map(([id]) => id))];
}

/** The start city, only when the text says where they set out from ("من جدة", "from Dammam"). */
export function extractCity(text: string): CityId | null {
  const normalized = normalizeText(text);
  let best: { id: CityId; at: number } | null = null;
  for (const [id, re] of CITY_NAMES) {
    const m = re.exec(normalized);
    if (!m) continue;
    // A city counts only when it follows "من/في/from/in", so a passing mention is not read as the start.
    if (!FROM_PHRASE.test(normalized.slice(0, m.index).trimEnd() + " ")) continue;
    if (!best || m.index < best.at) best = { id, at: m.index };
  }
  return best?.id ?? null;
}

export function normalizeText(value: string) {
  return value.normalize("NFKC").replace(/[\u064B-\u065F\u0670]/gu, "").replace(/\s+/gu, " ").trim();
}

/** One spelling for the letters people swap when typing: أ/إ/آ and ا, ة and ه, ى and ي. */
function foldLetters(value: string) {
  return normalizeText(value).replace(/[أإآ]/gu, "ا").replace(/ة/gu, "ه").replace(/ى/gu, "ي");
}

const weekday = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();

const ENGLISH_DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

/**
 * Llama sometimes writes the day's name («السبت», "Saturday") where a calendar date belongs. A named day
 * becomes that night; anything else unreadable is left out, so the rest of the reply still counts.
 */
export function readModelDate(reply: unknown, nights: string[]): unknown {
  if (typeof reply !== "object" || reply === null || !("date" in reply) || typeof reply.date !== "string") return reply;
  const value = reply.date.trim();
  if (value === "flexible" || /^\d{4}-\d{2}-\d{2}$/.test(value)) return { ...reply, date: value };
  const words = foldLetters(value).toLowerCase();
  const day = ENGLISH_DAYS.findIndex((name, i) => words.includes(name) || new RegExp(`(?<!\\p{L})ال${FOLDED_DAYS[i]}ء?(?!\\p{L})`, "u").test(words));
  return { ...reply, date: nights.find((night) => weekday(night) === day) ?? null };
}

/**
 * The night the user asked for, as one of the nights we can forecast (or "flexible"/null).
 * Saudi usage: «ليلة الجمعة» is the night before Friday, i.e. the Thursday evening. That is settled
 * from the text itself rather than trusting the model with the convention.
 */
export function settleNight(text: string, modelDate: string | null | undefined, nights: string[]): string | null {
  const date = modelDate === "flexible" || (modelDate && nights.includes(modelDate)) ? modelDate : null;
  const folded = foldLetters(text);
  const named = [...folded.matchAll(NIGHT_OF)].map((m) => {
    const day = FOLDED_DAYS.indexOf(m[2]);
    return { day, target: Boolean(m[1]), eve: nights.find((d) => weekday(d) === (day + 6) % 7) ?? null };
  });
  if (!named.length) return date;
  // "From ليلة السبت to ليلة الجمعة": the one after "to" is the choice.
  const target = named.find((n) => n.target);
  if (target) return target.eve;
  if (named.length > 1 && named.some((n) => n.eve === date)) return date;
  // The model took the day itself for the night before it.
  const mistaken = named.find((n) => date && date !== "flexible" && weekday(date) === n.day);
  if (mistaken) return mistaken.eve;
  // "Not ليلة الجمعة, make it Saturday": another day is named, so the model's choice stands.
  const rest = folded.replace(NIGHT_OF, " ");
  if (date && date !== "flexible" && FOLDED_DAYS.some((d) => new RegExp(`(?<!\\p{L})[وفبل]?ال${d}ء?(?!\\p{L})`, "u").test(rest))) return date;
  return named.at(-1)!.eve;
}

export function applyInterpretationGuards(
  text: string,
  input: InterpretedPrefs,
): { prefs: InterpretedPrefs; unsupported: UnsupportedInterpretation[] } {
  const normalizedText = normalizeText(text);
  const next: InterpretedPrefs = { ...input };

  const asksForWeek = WEEK_PHRASE.test(normalizedText);
  if (asksForWeek && !SPECIFIC_DATE_OR_NIGHT.test(normalizedText)) {
    next.date = "flexible";
  } else if (!SPECIFIC_DATE_OR_NIGHT.test(normalizedText)) {
    next.date = null;
  }

  // Headcount and experience come from the user's words; Llama only fills what the text cannot settle.
  const statedGroup = extractGroupSize(text);
  if (statedGroup !== null) next.groupSize = statedGroup;
  else if (!GROUP_SIZE_MENTION.test(normalizedText)) next.groupSize = null;

  const saysKashta = KASHTA_MENTION.test(normalizedText);
  const saysStars = STARS_MENTION.test(normalizedText);
  if (saysKashta && !saysStars) next.experience = "kashta";
  else if (saysStars && !saysKashta) next.experience = "stars";
  else if (!saysKashta && !saysStars) next.experience = null;
  if (!TEMPERATURE_MENTION.test(normalizedText)) next.tempPref = null;
  if (!WIND_MENTION.test(normalizedText)) next.windTolerance = null;
  if (!DRIVE_MENTION.test(normalizedText)) next.maxDriveHours = null;
  // The start city comes only from the user's words, never from Llama's guess.
  next.city = extractCity(text);
  if (AVOID_WIND.test(normalizedText) || LOW_WIND.test(normalizedText)) next.windTolerance = "low";

  const mentionedFactors = new Set<string>();
  if (TEMPERATURE_MENTION.test(normalizedText)) mentionedFactors.add("temp");
  if (WIND_MENTION.test(normalizedText)) mentionedFactors.add("wind");
  if (/(?:غبار|تراب|dust)/iu.test(normalizedText)) mentionedFactors.add("dust");
  if (/(?:مطر|أمطار|امطار|rain)/iu.test(normalizedText)) mentionedFactors.add("rain");
  if (/(?:غيوم|غيم|سحاب|سماء\s+صافية|cloud|clear\s+sky)/iu.test(normalizedText)) mentionedFactors.add("clouds");
  if (EXPLICIT_DARK_SKY.test(normalizedText)) mentionedFactors.add("moon");
  const forcedPriorities: string[] = [];
  if (AVOID_WIND.test(normalizedText) || LOW_WIND.test(normalizedText)) forcedPriorities.push("wind");
  if (AVOID_DUST.test(normalizedText)) forcedPriorities.push("dust");
  if (next.priorities || forcedPriorities.length) {
    next.priorities = [...new Set([...(next.priorities ?? []).filter((factor) => mentionedFactors.has(factor)), ...forcedPriorities])].slice(0, 3) as InterpretedPrefs["priorities"];
  }

  if (input.unclear) {
    next.unclear = input.unclear.flatMap((item) => {
      const normalizedItem = normalizeText(item);
      if (normalizedItem === normalizedText) return [];
      if (asksForWeek && WEEK_PHRASE.test(normalizedItem)) {
        const remainder = normalizedItem.replace(WEEK_PHRASE_GLOBAL, "").replace(/[،,;:]/gu, " ").trim();
        return remainder ? [remainder] : [];
      }
      return [item];
    });
  }

  const wantsMoonViewing = POSITIVE_MOON_VIEWING.test(normalizedText);
  const explicitlyPrefersDarkSky = EXPLICIT_DARK_SKY.test(normalizedText);
  if (wantsMoonViewing && !explicitlyPrefersDarkSky && next.priorities) {
    next.priorities = next.priorities.filter((factor) => factor !== "moon");
  }
  if (wantsMoonViewing) {
    next.unclear = (next.unclear ?? []).filter((item) => !/(?:قمر|moon)/iu.test(item));
  }

  return {
    prefs: next,
    unsupported: wantsMoonViewing ? ["moon_viewing"] : [],
  };
}

// "Why", "what does … mean", "what should I bring", "how far": the user is asking, not changing the plan.
const ASKS_QUESTION = /(?:هل|متى|كيف|ليش|ليه|لماذا|لمَ|وش\s+يعني|ايش\s+يعني|إيش\s+يعني|يعني\s+(?:وش|ايش|إيش)|وش\s+معنى|ما\s+معنى|معنى|(?:وش|ايش|إيش)\s+(?:أحتاج|احتاج|نحتاج|آخذ|اخذ|ناخذ|أجيب|اجيب|أحط|احط|أجهز|اجهز|نجهز)|كم\s+(?:يبعد|تبعد|المسافة|المشوار|ساعة)|(?:هل\s+)?(?:ينطبق|تنطبق|يسري|تسري)|متأكد(?:ة|ين)?|متاكد|متاكدة|صح\s*[؟?]|(?:طيب\s*)?(?:و)?(?:الثاني|الثانية|الثانيه|الثالث|الثالثة|المرة\s+(?:الثانية|الثانيه))\s*[؟?]|(?:و)?المرة\s+الثانية\s*[؟?]|اشرح|\bwhy\b|\bwhen\b|\bhow\s+(?:do|can|should|does|is)\b|\bwhat\s+(?:does|do|is|are|'s)\b|\bwhat's\b|\bhow\s+(?:far|long|cold|windy|much)\b|\bdo\s+(?:i|we)\s+need\b|\bwhat\s+should\s+(?:i|we)\s+(?:bring|pack|take)\b|\b(?:and\s+)?if\s+(?:i|we)\s+(?:want|need)\s+(?:more|longer)\b|\bare\s+you\s+sure\b|\bis\s+that\s+right\b|\breally\s*[?]?|\b(?:and\s+)?(?:the\s+)?(?:first|second|third|next)\s+time\s*[?]?|\bexplain\b)/iu;
const SECOND_TIME_QUESTION = /\b(?:and\s+(?:for\s+)?|what\s+about\s+)?(?:the\s+)?(?:first|second|third|next|2nd|3rd)\s+time\b/iu;
const RULES_EXTENSION_QUESTION = /(?:و)?(?:اذا|إذا|لو)\s+(?:ابي|أبي|ابغى|أبغى|نبي|نبغى)\s+(?:اكثر|أكثر|اطول|أطول|مدة)/iu;
const RULES_QUESTION = /(?:كم\s+(?:غرام|مدة|مده|أقصى|اقصى|مخالفة|مخالفه)|(?:غرامة|غرامه|مخالفة|مخالفه).{0,24}[؟?]|(?:هل|ينفع|أقدر|اقدر|مسموح|يجوز|يحق)\s*.{0,60}(?:تصريح|ترخيص|غرام|مخالفة|حطب|نار|وادي|مخيم|تخييم)|\b(?:can\s+(?:i|we)|am\s+i\s+allowed\s+to|is\s+it\s+legal\s+to)\b.{0,100}\b(?:rent|camp|permit|licen[cs]e|fine|firewood|fire|camping)\b)/iu;
const RULE_APPLICABILITY_QUESTION = /(?:هل\s+.*(?:ينطبق|تنطبق|يسري|تسري)|\bdo(?:es)?\b.{0,40}\bapply\b|\bis\b.{0,40}\b(?:valid|applicable|in\s+effect|in\s+force)\b)/iu;
/** "Make it …", «خلها …»: words that only ever ask for a change. */
const CHANGE_REQUEST = /(?:\b(?:let's|lets|make\s+it|(?:set|switch|change|move)\s+(?:it|the\s+(?:plan|date|night|trip)))\b|(?<!\p{L})[وف]?(?:خلنا|خلينا|خلها|خليها|خله|خليه|حطها|حطه|غيرها|غيره|بدلها|اختار|(?:حط|غير|بدل)\s+(?:الموعد|الليلة|الخطة|الطلعة|اليوم|التاريخ))(?!\p{L}))/iu;
const PLAN_CHANGE_COMMAND = /(?:\b(?:let's|lets|set|change|switch|move|choose|pick|go\s+with|we\s+should|we(?:'re|\s+are)\s+going|we(?:'ll|\s+will)\s+go|plan\s+for)\b|(?:نبي|نبيها|نبغى|نبغاها|أبي|أبيها|ابي|ابيها|أبغى|أبغاها|ابغى|ابغاها|ودنا)\s+(?:نطلع|نروح|نكشت|نخيم|نرصد|ليلة|الليلة|الخطة|الطلعة|الموعد|الجمع[ةه]|الخميس|السبت|ال[أا]حد|ال[أإا]ثنين|الثلاثا|ال[أا]ربعا))/iu;
/** Words that ask for a change to the plan. */
export const CHANGE_WORDS = [CHANGE_REQUEST, PLAN_CHANGE_COMMAND];
const EXPLICIT_ACTIVITY_CHOICE = /(?:\b(?:let's|lets|we\s+should|i\s+want\s+to|we\s+want\s+to|we(?:'re|\s+are)\s+going\s+to|plan\s+to\s+go)\s+(?:go\s+|do\s+)?(?:camp(?:ing)?|stargaz(?:e|ing)|(?:see|watch)\s+(?:the\s+)?(?:stars|milky\s+way))\b|(?:نبي|نبيها|نبغى|نبغاها|أبي|أبيها|ابي|ابيها|أبغى|أبغاها|ابغى|ابغاها|ودنا|خلنا|خلينا)\s+(?:نكشت|نخيم|نتخيم|نرصد|[نأا]شوف\s+(?:(?:ال)?نجوم|درب\s+التبانة)|كشتة|كشته|تخييم|ليلة\s+(?:نجوم|رصد)))/iu;
// Words that tie a message to KASHTA's plan, forecast, places or activities.
const KASHTA_TOPIC = /(?:مكان|المكان|موقع|ليلة|الليلة|خطة|الخطة|تقييم|توقع|طقس|جو|غيم|غيوم|سحاب|هوا|هواء|رياح|حرارة|برد|مطر|غبار|قمر|نجوم|درب\s+التبانة|كشت|تخييم|تصريح|نباتي|مشوار|قيادة|أغراض|اغراض|قائمة|place|spot|site|night|plan|score|forecast|weather|cloud|wind|temperature|cold|rain|dust|moon|stars?|stargaz|milky\s+way|kashta|camp|permit|drive|checklist|pack|bring)/iu;

export type ChatIntent = "change" | "question" | "redirect";

/**
 * Settles whether a chat message changes the plan, asks about it, or is off-topic. The text
 * decides first: a question never changes preferences, and a KASHTA question is never redirected.
 */
export function chatIntent(
  text: string,
  model: { question?: boolean | null; redirect?: string | null },
  options: { hasPlanChange?: boolean } = {},
): ChatIntent {
  const normalized = normalizeText(text);
  if (ASKS_QUESTION.test(normalized) || SECOND_TIME_QUESTION.test(normalized) || RULES_EXTENSION_QUESTION.test(normalized) || RULES_QUESTION.test(normalized)) return "question";
  // Explicit settings in the user's words take precedence over a model that mistakes a
  // continuation like "Friday night, six of us" for a question about the previous exchange.
  if (options.hasPlanChange) return "change";
  if (model.question) return "question";
  if (model.redirect) return KASHTA_TOPIC.test(normalized) ? "question" : "redirect";
  return "change";
}

/** Whether an interpretation contains a planner setting rather than a question/redirect only. */
export function hasPlanChange(prefs: InterpretedPrefs): boolean {
  return Boolean(
    prefs.experience || prefs.city || prefs.groupSize || prefs.date || prefs.tempPref ||
    prefs.windTolerance || prefs.maxDriveHours || prefs.priorities?.length,
  );
}

/**
 * Settings mentioned inside a rule question are often context ("does it apply tonight?"), not
 * a request to change the plan. Allow a mixed answer to update the plan only when the text makes
 * a clear plan statement or uses a planning command.
 */
export function hasExplicitPlanChange(text: string, prefs: InterpretedPrefs): boolean {
  if (!hasPlanChange(prefs)) return false;
  const normalized = normalizeText(text);
  if (PLAN_CHANGE_COMMAND.test(normalized) || CHANGE_REQUEST.test(normalized)) return true;
  if (RULE_APPLICABILITY_QUESTION.test(normalized)) return false;
  if (extractGroupSize(text) !== null && SPECIFIC_DATE_OR_NIGHT.test(normalized)) return true;
  if (ASKS_QUESTION.test(normalized) || SECOND_TIME_QUESTION.test(normalized) || RULES_QUESTION.test(normalized) || /[?؟]/u.test(normalized)) return false;
  return true;
}

/**
 * The sentences of a mixed message that state something rather than ask: "We should go Friday, six
 * of us" in "Why this place? We should go Friday, six of us". The whole text when it has none.
 */
export function statedPart(text: string): string {
  const stated = text.split(/(?<=[؟?!.؛;،,\n])\s*/u).filter((c) => !/[؟?]\s*$/u.test(c) && !ASKS_QUESTION.test(normalizeText(c)));
  return stated.join(" ").trim() || text;
}

/** A question about the plan («ليش هالمكان؟ وخلها ليلة السبت») changes it only when a change is asked for in so many words. */
export function asksForChangeToo(text: string, prefs: InterpretedPrefs): boolean {
  if (!hasPlanChange(prefs)) return false;
  if (CHANGE_REQUEST.test(normalizeText(text))) return true;
  // Beside the question: a planning sentence, or how many are going.
  const stated = statedPart(text);
  return stated !== text && (PLAN_CHANGE_COMMAND.test(normalizeText(stated)) || extractGroupSize(stated) !== null);
}

/** An activity named as a rule topic does not by itself request an activity change. */
export function hasExplicitActivityChoice(text: string): boolean {
  return EXPLICIT_ACTIVITY_CHOICE.test(normalizeText(text));
}

/** Choose the language of the words the user wrote; the selected UI language breaks ties. */
export function messageLocale(text: string, fallback: Locale): Locale {
  const arabicWords = text.match(/[\u0600-\u06FF]+/gu)?.length ?? 0;
  const latinWords = text.match(/[A-Za-z]+/gu)?.length ?? 0;
  if (arabicWords === latinWords) return fallback;
  return arabicWords > latinWords ? "ar" : "en";
}
