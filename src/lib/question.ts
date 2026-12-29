/**
 * Reads what a chat message asks for before any model sees it: an emergency, facts of the plan on
 * screen, a camping rule, or a request to leave the plan alone. Pure functions.
 */
import { CHANGE_WORDS, extractCity, extractGroupSize, namedCities, normalizeText } from "./interpretation";
import type { PlanTopic } from "./plan-answer";
import { isRulesTopic } from "./rag-answer";
import type { CityId, Locale } from "./types";

const L = "(?<!\\p{L})";
const R = "(?!\\p{L})";

/* ---------------------------------------------------------------- emergencies */

export type Urgent = "air" | "fire" | "flood" | "injury" | "lost" | "number";

const URGENT: [Urgent, RegExp][] = [
  // Someone feeling faint or sick around a tent, heater or coals: treat it as carbon monoxide.
  ["air", /(?:دايخ|دايخة|دوخ[ةه]|دوار|أختنق|اختنق|يختنق|نختنق|مختنق|ما\s*(?:أقدر|اقدر|يقدر|تقدر)\s*(?:أتنفس|اتنفس|يتنفس|تتنفس)|(?:صداع|راسي|غثيان).{0,40}(?:خيم|دفاي|فحم|جمر|حطب|منقل)|(?:خيم|دفاي|فحم|جمر|منقل).{0,40}(?:صداع|راسي|غثيان)|\bdizz(?:y|iness)\b|\blight-?headed\b|\bfaint(?:ing)?\b|\bchoking\b|\bcan(?:'t|not)\s+breathe\b|\b(?:headache|nausea|nauseous)\b.{0,50}\b(?:tent|heater|coal|charcoal|grill|fire)|\b(?:tent|heater|coals?|charcoal|grill)\b.{0,50}\b(?:headache|nausea|nauseous))/iu],
  ["injury", /(?:(?:لدغ|لدغت|لدغته|لدغتني|لدغني|قرص|قرصت|قرصني|قرصته).{0,20}(?:عقرب|حي[ةه]|ثعبان|أفعى|افعى)|(?:عقرب|حي[ةه]|ثعبان|أفعى|افعى).{0,20}(?:لدغ|قرص|عض)|(?:أغمي|اغمي|أغمى|اغمى|مغمى|فاقد\s+الوعي|فقد\s+الوعي|ينزف|أنزف|انزف|نزيف|ما\s+يتنفس|احترقت\s+(?:يدي|يده|رجلي|رجله)|ضربة\s+شمس)|\b(?:snake|scorpion)\b.{0,25}\b(?:bit|bite|bitten|stung|sting)|\b(?:bit|bitten|stung)\b.{0,25}\b(?:snake|scorpion)|\bunconscious\b|\bpassed\s+out\b|\bnot\s+breathing\b|\bbleeding\b|\bheat\s*stroke\b|\bburn(?:ed|t)\s+(?:my|his|her|their)\b)/iu],
  ["fire", /(?:(?:الخيم[ةه]|خيمتنا|السيار[ةه])\s+(?:تحترق|احترقت|ولعت|شبت)|(?:النار|الحريق[ةه]?)\s+(?:انتشرت|تنتشر|كبرت|طلعت\s+عن\s+السيطرة|خرجت\s+عن\s+السيطرة|مسكت)|\b(?:tent|car|camp)\s+(?:is|has|just)?\s*(?:caught|on)\s+fire\b|\bfire\s+(?:is\s+|has\s+)?(?:spreading|spread|(?:gets?|got|getting|gotten)?\s*out\s+of\s+control)\b)/iu],
  ["flood", /(?:(?:السيل|السيول|سيل)\s+(?:جاي|جاء|جا|وصل|داهمنا|يقرب|حاصرنا)|(?:جانا|جاءنا|داهمنا|حاصرنا)\s+(?:ال)?سيل|الماي?\s+(?:يرتفع|حاصرنا)|\bflood(?:water|ing)?\b.{0,15}\b(?:is|are)\s+(?:coming|rising|here)|\bwater\s+is\s+rising\b|\b(?:trapped|stuck)\b.{0,20}\bflood)/iu],
  ["lost", new RegExp(`(?:${L}(?:ضعنا|ضعت|ضايعين|تايهين|تهنا|ضيعنا\\s+الطريق)${R}|\\b(?:we(?:'re|\\s+are)|i(?:'m|\\s+am)|we\\s+got|i\\s+got)\\s+lost\\b)`, "iu")],
  ["number", /(?:(?:رقم|أرقام|ارقام).{0,20}(?:الطوارئ|طوارئ|الإسعاف|الاسعاف|الدفاع\s+المدني|الهلال)|\b(?:emergency|ambulance|civil\s+defen[cs]e)\b.{0,20}\bnumbers?\b|\bnumbers?\b.{0,30}\b(?:emergency|ambulance|civil\s+defen[cs]e)\b)/iu],
];

/** Numbers as listed by the Communications, Space and Technology Commission (cst.gov.sa). */
const CALL: Record<Locale, string> = { ar: "الإسعاف 997، والدفاع المدني 998.", en: "Ambulance 997, Civil Defense 998." };
const URGENT_TEXT: Record<Exclude<Urgent, "number">, Record<Locale, string>> = {
  air: {
    ar: "اطلع من الخيمة للهوا الطلق الحين، وطلّع كل اللي معك. ممكن يكون تسمم بأول أكسيد الكربون من النار أو الفحم أو الدفاية، وهو غاز ما له ريحة. لا ترجع للخيمة، واتصل بالإسعاف 997 فورًا، حتى لو تحسنت.",
    en: "Get out of the tent into fresh air now, and bring everyone out with you. It could be carbon monoxide from a fire, coals or a heater, a gas with no smell. Don't go back in, and call an ambulance on 997 right away, even if you start to feel better.",
  },
  injury: {
    ar: "اتصل بالإسعاف 997 الحين واتبع تعليماتهم. خلّ المصاب مرتاح وبدون حركة، وابعدوا عن مصدر الخطر، وأرسل لهم موقعك.",
    en: "Call an ambulance on 997 now and follow their instructions. Keep the person still and calm, move away from the danger, and share your location with them.",
  },
  fire: {
    ar: "ابعدوا كلكم عن النار الحين، عكس اتجاه الهوا، واتصل بالدفاع المدني 998. لا ترجع عشان الأغراض. إذا فيه مصاب، الإسعاف 997.",
    en: "Get everyone away from the fire now, out of the wind's path, and call Civil Defense on 998. Don't go back for your things. If anyone is hurt, call 997.",
  },
  flood: {
    ar: "اطلعوا من الوادي لمكان مرتفع الحين، ولا تقطعوا السيل مشي ولا بالسيارة. اتصل بالدفاع المدني 998.",
    en: "Get out of the valley to high ground now, and don't cross the water on foot or by car. Call Civil Defense on 998.",
  },
  lost: {
    ar: "خلكم عند السيارة ولا تتفرقون، ووفّروا الماء وبطارية الجوال. اتصل بالدفاع المدني 998 وأرسل لهم موقعك.",
    en: "Stay with the car and stay together, and save your water and phone battery. Call Civil Defense on 998 and share your location.",
  },
};

/** "I'm not bleeding", «حنا مو تايهين»: a denial right before the words. */
const DENIED = /(?:(?<!\p{L})(?:مو|مب|ماني|مانا|ماحنا|ماهو|محد|لا|ما|بدون|ما\s+(?:فيه|في|عندي|عندنا))|\b(?:not|never|no|without|nobody\s+is|no\s+one\s+is)|n't)\s+(?:(?:feeling|really|getting|actually|any|أحس|احس|حاس)\s+)?$/iu;
/** Planning ahead or an old story, not something happening now. */
const PREVENTING = /(?:كيف\s+(?:أتجنب|اتجنب|نتجنب|أحمي|احمي|نحمي|أمنع|امنع|نمنع)|(?:تجنب|الوقاية|نتفادى|أتفادى)|\b(?:avoid|prevent|protect\s+(?:us|me|against|from))\w*\b|\blast\s+(?:year|month|week|time|trip|winter)\b|\byears?\s+ago\b|(?:السنة|المرة|الطلعة|الشهر)\s+(?:الماضي[ةه]?|اللي\s+(?:فاتت|فات|راحت)))/iu;
/** "What if someone gets bitten?": the same steps help, but nobody is told it is happening. */
const WHAT_IF = /(?:(?<!\p{L})(?:لو|اذا|إذا|في\s+حال)(?!\p{L})|\b(?:if|in\s+case)\b)/iu;
const IF_IT_HAPPENS: Record<Locale, string> = { ar: "إذا صار هالشي:", en: "If that happens:" };

/** Fixed guidance for someone in trouble; it never waits for a search or a model. */
export function urgentReply(text: string, locale: Locale): string | null {
  const t = plain(text);
  const happens = (re: RegExp) => [...t.matchAll(new RegExp(re.source, `${re.flags}g`))].some((m) => !DENIED.test(t.slice(0, m.index)));
  const kind = URGENT.find(([, re]) => happens(re))?.[0];
  if (!kind) return null;
  if (kind === "number") return CALL[locale];
  if (PREVENTING.test(t)) return null;
  return WHAT_IF.test(t) ? `${IF_IT_HAPPENS[locale]} ${URGENT_TEXT[kind][locale]}` : URGENT_TEXT[kind][locale];
}

/* ---------------------------------------------------------------- leave the plan alone */

const plain = (text: string) => normalizeText(text).replace(/[’‘]/gu, "'");

const KEEP_AR = `${L}(?:و)?(?:لا|ما|بدون\\s+ما|بدون|من\\s+(?:غير|دون)\\s+ما|من\\s+(?:غير|دون))\\s*(?:(?:أبي|ابي|أبغى|ابغى|نبي|نبغى|ودي|ودنا|أبيك|ابيك|أبغاك|ابغاك)\\s+)?(?:[أاتني]?غي{1,2}ر\\p{L}*|تغيير\\p{L}*|[أاتني]?بد{1,2}ل\\p{L}*|تبديل\\p{L}*|تخل(?:ي|و)\\p{L}*|تحط\\p{L}*|تنقل\\p{L}*)`;
const KEEP_EN = "\\b(?:do\\s+not|don't|dont|never|without|no\\s+need\\s+to|not)\\s+(?:want\\s+(?:you\\s+)?to\\s+|asking\\s+(?:you\\s+)?to\\s+|to\\s+)?(?:chang(?:e|ing)|switch(?:ing)?|mov(?:e|ing)|set(?:ting)?|mak(?:e|ing)\\s+it)\\b";
/** The rest of the refusal, up to the end of the clause or the start of a real request. */
const KEEP_REST = "[^،,.;؛!?؟]*?(?=\\s+(?:بس|لكن|but)(?!\\p{L})|\\s+و(?:خل|حط|غير|بدل|نبي|أبي|ابي|كم|متى|هل|وش|ليش)|\\s+and\\s+(?:make|set|change|move|switch|how|when|what|do|is)\\b|[،,.;؛!?؟]|$)";
const KEEP = new RegExp(`(?:${KEEP_AR}|${KEEP_EN})${KEEP_REST}`, "giu");

/**
 * "Don't change it to Friday", «بدون ما أغير الخطة»: the words that refuse a change are removed, so
 * the night or group they name is never read as a request. What's left is what was asked for.
 */
export function withoutRefusedChange(text: string): { text: string; refused: boolean } {
  const t = plain(text);
  const rest = t.replace(KEEP, " ");
  return { text: rest.replace(/^[\s،,.;؛!?؟]+/u, "").replace(/\s+/gu, " ").trim(), refused: rest !== t };
}

export const KEPT: Record<Locale, string> = { ar: "تمام، خطتك مثل ما هي وما غيّرت فيها شي.", en: "OK, your plan stays as it is. I haven't changed anything." };

/* ---------------------------------------------------------------- what is being asked */

const PLAN_NOUN = "(?:ال|لل)?(?:خط[ةه]|رحل[ةه]|طلع[ةه]|مشوار|كشت[ةه])";
const EXPLAIN = new RegExp(`(?:اشرح|إشرح|شرح|فص{1,2}ل|تفصيل|تفاصيل|لخص|ملخص|علمني|قل\\s*لي).{0,30}${PLAN_NOUN}|\\b(?:explain|explanation|describe|summar\\w+|details?|walk\\s+me\\s+through|tell\\s+me\\s+(?:more\\s+)?about)\\b.{0,30}\\b(?:plan|trip|outing)\\b`, "iu");
const DISTANCE = /(?:كم\s+(?:\p{L}+\s+)?(?:يبعد|تبعد|بعد|بعيد|المساف|مساف|كيلو|كم(?!\p{L}))|المساف[ةه]|(?<!\p{L})[وف]?(?:يبعد|تبعد)(?!\p{L})|\bhow\s+far\b(?!\s+(?:ahead|in\s+advance))|\bdistance\b|\bhow\s+many\s+(?:km|kilomet)|(?:المشوار|الطريق|المكان)\s+(?:\p{L}+\s+)?\d+\s*(?:كم(?!\s*\/)|كيلو)|\b(?:drive|trip|road|place|it)\b.{0,15}\b\d+\s*(?:km\b(?!\s*\/)|kilomet))/iu;
const DURATION = /(?:كم\s+(?:ياخذ|يأخذ|تاخذ|تأخذ|الطريق|المشوار|ساع[ةه])|كم\s+مد[ةه]\s+(?:الطريق|المشوار|السواق[ةه])|\bhow\s+long\b.{0,20}\b(?:drive|driving|trip|road|get\s+there|journey)\b|\bdrive\s+time\b|\bhow\s+many\s+hours\b)/iu;
const LEAVE = /(?:(?:متى|أي\s+ساعة|اي\s+ساعة|كم\s+الساعة|الساعة\s+كم|وقت).{0,20}(?:نطلع|أطلع|اطلع|نمشي|أمشي|امشي|نتحرك|أتحرك|اتحرك|الطلعة|الطلعه|نوصل|أوصل|اوصل|نروح|أروح|اروح)|(?:أطلع|اطلع|نطلع|نمشي|نتحرك)\s+(?:بدري|مبكر)|\b(?:when|what\s+time|how\s+early)\b.{0,25}\b(?:leave|set\s+off|set\s+out|depart|head\s+out|get\s+going|start\s+driving|arrive|get\s+there)\b|\bleav(?:e|ing)\s+(?:so\s+|this\s+)?early\b)/iu;
const PACK = /(?:(?:وش|ايش|إيش|ماذا|شنو|اللي).{0,20}(?:آخذ|اخذ|ناخذ|نأخذ|أجيب|اجيب|نجيب|أجهز|اجهز|نجهز|أحتاج|احتاج|نحتاج|أحط|احط)|\bwhat\s+(?:should|do|must|to|else)\b.{0,20}\b(?:bring|pack|take|prepare|need)\b|\bpacking\b|\bchecklist\b)/iu;
const PERMIT = /(?:(?:أحتاج|احتاج|نحتاج|يحتاج|تحتاج|لازم|يلزم|مطلوب).{0,20}(?:تصريح|ترخيص)|(?:تصريح|ترخيص).{0,12}(?:مطلوب|لازم|ضروري)|\b(?:need|require[ds]?)\b.{0,20}\bpermit\b|\bpermit\b.{0,12}\b(?:needed|required|necessary)\b)/iu;
const CLOSER = /(?:(?:كيف|وشلون|شلون).{0,30}(?:أقرب|اقرب)|\bhow\b.{0,40}\b(?:closer|nearer)\b)/iu;
/** General forecast questions; a question about one value ("what does 0% cloud mean?") is not here. */
export const WEATHER = /(?:طقس|الجو|حرار[ةه]|برد|بارد|رياح|هوا|غبار|مطر|غيم|غيوم|weather|forecast|temperature|\bcold\b|\bwarm\b|\bwind|\bgust|\bdust|\brain|\bcloud)/iu;

/** Things a permit can be for other than camping, and what a rule says about one. Those go to the documents. */
const PERMIT_DETAIL = /(?:(?:وش|ايش|إيش|ماذا)\s|\bwhat\b|غرام|مخالف|عقوب|مد[ةه]|كم(?!\p{L})|كيف|رسوم|سعر|تكلف|شروط|أوراق|اوراق|بيانات|مستند|حطب|احتطاب|فحم|نار|شوي|درون|فعالي|تأجير|تاجير|صيد|fine|penalt|how\s+(?:long|much|do)|cost|price|fee|document|paper|firewood|wood|fire|charcoal|drone|event|rent|hunt)/iu;
/** "How far must the camp be from the highway?" is a rule, not the drive. */
const SITE_DISTANCE = /(?:(?<!\p{L})عن\s+(?:ال)?(?:طريق|طرق|وادي|أودي|اودي|خط|شارع|شجر|نار|سد|بئر|بير|مزرع|منشآت)|\bfrom\s+(?:the\s+|a\s+|any\s+)?(?:highway|road|power|high|valley|wadi|tree|fire|fence|farm|well|facilit)|\b(?:camp|tent|fire)\b.{0,20}\b(?:need|must|should|have)\b.{0,10}\bbe\b|\bapart\b)/iu;
const HARD_RULE = /(?:غرام|مخالف|عقوب|ممنوع|مسموح|يجوز|\bfine[sd]?\b|penalt|illegal|\ballowed\b|\blegal\b)/iu;
const DARK_HOURS = /(?:ظلام|قمر|نجوم|\bdark|\bmoon|\bstars?\b)/iu;
const WHY = /(?:ليش|ليه|لماذا|\bwhy\b)/iu;
const PLACE_WHY = /(?:مكان|موقع|ليل[ةه]|اخترت|اختار|رشح|هنا|مناسب|الأفضل|\bplace\b|\bspot\b|\bsite\b|\bnight\b|\bpick|\bchose\b|\bchoose\b|\brecommend|\bhere\b|\bthis\s+one\b|\bsuit)/iu;
const ONLY_WHY = /^(?:طيب\s+)?و?(?:ليش|ليه|لماذا|why|but\s+why|and\s+why)\s*[؟?!.]*$/iu;
const ONLY_SURE = /^(?:طيب\s+)?(?:متأكد(?:ة|ين)?|متاكد(?:ة|ه|ين)?|أكيد|اكيد|صح|are\s+you\s+sure(?:\s+(?:about\s+that|of\s+that))?|is\s+that\s+right|really)\s*[؟?!.]*$/iu;

export interface Reading {
  /** What the message asks about the plan on screen. */
  topics: PlanTopic[];
  /** The part that asks about a camping rule, or null. */
  rules: string | null;
  /** True when some of it is neither, so the model still has to read the message. */
  other: boolean;
  /** Asks why this place or night was picked. */
  whyPlace: boolean;
  /** "Why?" or "are you sure?" alone: about the answer just before it. */
  bare: "why" | "sure" | null;
  why: boolean;
}

/** One question per piece: at sentence ends, commas, and an "and" that starts a new question. */
function clauses(text: string): string[] {
  return plain(text)
    .split(/[؟?!.؛;،,\n]+|\s+(?=و(?:كم|هل|متى|كيف|ليش|ليه|وش|ايش|إيش|وين|اذا|إذا|لو|خل|حط|غير)(?:\p{L}{0,3})(?!\p{L}))|\s+and\s+(?=(?:how|what|when|why|do|does|is|are|can|make|set|change|where|should)\b)/iu)
    .map((c) => c.trim())
    .filter(Boolean);
}

function topicsOf(c: string): PlanTopic[] {
  const out: PlanTopic[] = [];
  const permit = /(?:تصريح|ترخيص|رخص[ةه]|permit|licen[cs]e)/iu.test(c);
  if (EXPLAIN.test(c)) out.push("explain");
  if (CLOSER.test(c)) out.push("closer");
  if (DISTANCE.test(c) && !SITE_DISTANCE.test(c)) out.push("distance");
  if (DURATION.test(c) && !DARK_HOURS.test(c)) out.push("duration");
  if (LEAVE.test(c) && !/(?:أطلع|اطلع|نطلع)\s+(?:ال)?(?:تصريح|ترخيص|رخص)/iu.test(c)) out.push("leave");
  if (PERMIT.test(c) && !PERMIT_DETAIL.test(c)) out.push("permit");
  if (PACK.test(c) && !permit) out.push("pack");
  return out;
}

export function readQuestion(text: string): Reading {
  const topics = new Set<PlanTopic>();
  const rules: string[] = [];
  let other = false;
  const full = plain(text);
  for (const c of clauses(text)) {
    const found = topicsOf(c);
    found.forEach((t) => topics.add(t));
    const rule = isRulesTopic(c);
    if (rule && (!found.length || HARD_RULE.test(c))) rules.push(c);
    else if (!found.length && (c.split(/\s+/u).length >= 3 || extractGroupSize(c) !== null || extractCity(c) !== null)) other = true;
  }
  const why = WHY.test(full);
  const bare = ONLY_WHY.test(full) ? "why" : ONLY_SURE.test(full) ? "sure" : null;
  return {
    topics: [...topics],
    rules: rules.length ? rules.join(full.includes("؟") || /[؀-ۿ]/u.test(full) ? "؟ " : "? ") + (/[؀-ۿ]/u.test(full) ? "؟" : "?") : null,
    other: other && !bare,
    whyPlace: why && PLACE_WHY.test(full) && !WEATHER.test(full) && !topics.size,
    bare,
    why,
  };
}

/** Whether the message uses words that ask for a change ("make it", «خلها», «نبي نطلع»). */
export const asksForChange = (text: string) => CHANGE_WORDS.some((re) => re.test(plain(text)));

/** A question about the drive from a city other than the plan's: the plan's numbers don't answer it. */
export const otherCity = (text: string, city: CityId) => namedCities(text).some((c) => c !== city);
