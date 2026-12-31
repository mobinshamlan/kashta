import { extractJson, hasInternalKey, isGroundedByUnit, normaliseDigits, quantitiesIn } from "@/lib/ai-guards";
import { apiError, fromException, privateJson, rateLimited, readJson } from "@/lib/http";
import { chatLlama, llamaConfig, LlamaError } from "@/lib/llm";
import { upcomingNights } from "@/lib/nights";
import { applyInterpretationGuards, asksForChangeToo, chatIntent, hasExplicitActivityChoice, hasExplicitPlanChange, hasPlanChange, messageLocale, readModelDate, settleNight, statedPart } from "@/lib/interpretation";
import { isRulesFollowUp, isRulesQuestion, isRulesTopic, UNAVAILABLE } from "@/lib/rag-answer";
import { asksForChange, KEPT, otherCity, readQuestion, urgentReply, WEATHER, withoutRefusedChange } from "@/lib/question";
import { planSummary, planText, type PlanSummary } from "@/lib/plan-answer";
import { answerRulesQuestion, type RulesAnswer } from "@/lib/rules-assistant";
import { answerFacts, scorePlan } from "@/lib/plan-facts";
import { chatAnswerSchema, interpretRequestSchema, interpretedPrefsSchema, type InterpretedPrefs } from "@/lib/schemas";
import { WeatherError } from "@/lib/weather";
import type { ScoreRow } from "@/lib/api-types";
import { CITY_IDS } from "@/lib/types";
import type { Locale, PlanPrefs } from "@/lib/types";

const WEEKDAYS_AR = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const WEEKDAYS_EN = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function systemPrompt(nights: string[], language: string, previousQuestion?: string) {
  const calendar = nights
    .map((d, i) => {
      const wd = new Date(`${d}T12:00:00Z`).getUTCDay();
      return `${d} = ${WEEKDAYS_AR[wd]} / ${WEEKDAYS_EN[wd]}${i === 0 ? " (tonight / الليلة)" : ""}`;
    })
    .join("\n");

  return `The user writes in ${language}; any text you write must be in ${language}.
You are KASHTA's trip assistant for kashta (كشتة) and stargazing trips in Saudi Arabia. Classify the user's message and, when they clearly ask to change their plan, convert it into planner settings.
Reply with ONE JSON object and nothing else. Only include a field when the user clearly said it; otherwise omit it.
If the message is only a question about KASHTA, set only "question": true. That includes why a place or night was recommended, the selected place, the forecast or what a value means, the drive, permits, camping rules, fines, fires and firewood, safety, what to bring, and kashta or stargazing in Saudi Arabia. Another step answers it from the app's data; never answer it yourself.
If the user also clearly asks to change a planner setting in the same message, set "question": true and include only those explicitly stated settings. Do not drop a clear date or group size because the same message asks about a rule.
Only for messages genuinely unrelated to KASHTA (jokes, other topics), set only "redirect" to one or two short, warm sentences in the user's language that invite them back to planning their kashta or stargazing night. A light Saudi-style joke is fine when it fits; never mock the user, and don't mention emergencies there.
For serious safety concerns, set only "redirect" to calm, direct safety guidance in the user's language. Do not joke; if there may be immediate danger, urge the user to move to safety and contact local emergency services.
When "redirect" is present, do not include any planning fields. When "question" is present, include planning fields only for a separate, explicit plan change in the same message.
Never infer a preference from the planner's defaults or from the user's activity alone. Only set group size when a headcount is stated, temperature when a temperature preference is stated, and driving hours when a limit is stated.

Fields:
- "experience": "kashta" (camping, fire, gathering) or "stars" (stargazing, نجوم, درب التبانة).
- "city": where they set out from, only when they say so: ${CITY_IDS.map((c) => `"${c}"`).join(" | ")} ("طالعين من جدة" = "jeddah", "من الأحساء" or "Hofuf" = "ahsa", "من الجوف" = "sakaka").
- "groupSize": integer number of people (e.g. "حنا خمسة" = 5).
- "tempPref": "cool" | "mild" | "warm" — the evening temperature they want.
- "windTolerance": "low" (they hate wind / wind matters a lot) | "medium" | "high" (wind does not bother them).
- "maxDriveHours": number, maximum one-way driving hours (1.5–12). "Closer", "one hour max", "أقرب" and similar are plan changes, not questions: set it to the number they said (the app keeps it within 1.5–12).
- "date": "flexible" for "هالأسبوع", "هالاسبوع", "هذا الأسبوع", "this week" or any night in the coming week; otherwise one date from the calendar below when they name a specific day ("الخميس", "tonight", "بكرة"). Do not mark a recognized week phrase unclear.
  Nights are dated by the evening they start. In Saudi Arabic «ليلة <day>» means the night BEFORE that day: «ليلة الجمعة» = the Thursday evening date, «ليلة السبت» = the Friday evening date. A bare day name («يوم الخميس», «الخميس») or English "Friday night" means that day's own evening.
- "priorities": up to 3 of "temp","wind","rain","dust","clouds","moon" that they said matter most.
  ("غبار" = dust, "هوا/رياح" = wind, "مطر" = rain, "غيوم/سماء صافية" = clouds, "ظلام/بدون قمر" = moon. A request to see or watch the moon is not a dark-sky preference; do not add "moon" for it. This planner cannot optimize moon viewing, so put that request in "unclear".)
- "summary": one short sentence in the same language that lists the settings understood. Do not copy or paraphrase the full original description.
- "unclear": list of short phrases from the user you could not map to a field.
- "question": true when the user asks about KASHTA rather than asking to change the plan.
- "redirect": a short same-language response only for unrelated requests or serious safety concerns. Leave it out for anything about KASHTA.

${previousQuestion ? `The user's previous message was the question «${previousQuestion}», which was answered. A message that follows up on it ("why?", "what if I want more?", "and for the second time?") is a question, not a plan change. A clear new plan request such as "Friday night, six of us" is still a plan change.\n\n` : ""}Calendar of the next seven nights (Saudi time):
${calendar}

Never invent weather, places, permits or numbers. Never add fields that are not listed.`;
}

type Context = { slug: string; date: string; prefs: PlanPrefs };
type Previous = { kind: "rules" | "plan"; question: string; answer: string; status?: "answered" | "not_covered" | "unchecked" };

export async function POST(request: Request) {
  if (rateLimited(request)) return apiError("too_many_requests", "Too many AI requests, try again in a minute");
  const parsed = interpretRequestSchema.safeParse(await readJson(request));
  if (!parsed.success) return apiError("invalid_input", "Describe your trip in a few words (4–600 characters)", parsed.error.issues);
  const { text, context = null } = parsed.data;
  const previous: Previous | null = parsed.data.previous ?? null;
  const lang: Locale = writesArabic(text, parsed.data.locale) ? "ar" : "en";

  // Someone in trouble gets help at once, before any search or model.
  const urgent = urgentReply(text, lang);
  if (urgent) return privateJson({ answer: urgent, urgent: true });

  try {
    // "Don't change it to Friday": the refused change is taken out, so nothing downstream can apply it.
    const { text: message, refused } = withoutRefusedChange(text);
    if (refused && message.split(/\s+/u).filter(Boolean).length < 2) return privateJson({ answer: KEPT[lang] });
    const asked = readQuestion(message || text);
    const wantsChange = asksForChange(message);

    // The plan's facts answer these outright: no model, so they agree with the page and work without a provider.
    let plan: Awaited<ReturnType<typeof loadPlan>> | undefined;
    const getPlan = async () => (plan ??= await loadPlan(context, lang));
    const fromPlan = async (): Promise<string | null> => {
      // "Why?" and "are you sure?" repeat the subject of the answer they follow.
      const earlier = asked.bare && previous?.kind === "plan" ? readQuestion(previous.question).topics : [];
      const topics = asked.topics.length ? asked.topics : earlier;
      if (!topics.length) return null;
      if (!context) return NO_PLAN[lang];
      const { summary } = await getPlan();
      if (!summary) return OLD_NIGHT[lang];
      if (topics.some((t) => t === "distance" || t === "duration" || t === "leave") && otherCity(text, context.prefs.city)) return `${planText(summary, ["distance"], lang)} ${OTHER_CITY[lang]}`;
      const body = planText(summary, topics, lang, { why: asked.why });
      return asked.bare === "sure" ? `${SURE[lang]} ${body}` : body;
    };
    // With no plan on screen, "do I need a permit?" is a question for the documents.
    const permitOnly = !context && asked.topics.length === 1 && asked.topics[0] === "permit";
    const planPart = permitOnly ? null : await fromPlan();
    if (planPart && !wantsChange && !asked.other) {
      if (!asked.rules) return privateJson({ answer: planPart, followUp: asked.bare !== null });
      if (!llamaConfig().configured) return privateJson({ answer: `${planPart}\n\n${UNAVAILABLE[lang]}` });
      const rules = await rulesOrUnavailable(asked.rules, lang);
      return privateJson({ answer: `${planPart}\n\n${rules.answer}`, rules: { ...rules, followUp: false } });
    }

    if (!llamaConfig().configured) return planPart ? privateJson({ answer: planPart }) : apiError("ai_not_configured", "No Llama provider is configured");
    const nights = upcomingNights();
    const reply = await chatLlama(
      [
        { role: "system", content: systemPrompt(nights, lang === "ar" ? "Arabic" : "English", previous?.question) },
        { role: "user", content: message },
      ],
      { maxTokens: 400, temperature: 0 },
    );

    let raw: unknown;
    try {
      raw = extractJson(normaliseDigits(reply.content));
    } catch {
      return apiError("ai_invalid_output", "Llama did not return JSON");
    }
    const result = interpretedPrefsSchema.safeParse(readModelDate(raw, nights));
    if (!result.success) return apiError("ai_invalid_output", "Llama returned settings in an unexpected shape", result.error.issues);
    const guarded = applyInterpretationGuards(message, result.data);
    const prefs = guarded.prefs;
    // The planner writes its own summary from guarded settings; Llama's sentence may predate them.
    prefs.summary = null;
    // Settled here so every reply that carries settings, also one that answers a question too, has the right night.
    prefs.date = settleNight(message, prefs.date, nights);
    if (prefs.priorities) prefs.priorities = [...new Set(prefs.priorities)];
    // Use the model's raw fields to identify a separate change. The guards may infer the activity
    // from a rules question like "Can I rent my camp?"; that mention alone must not change the plan.
    const canApplySettings = hasExplicitPlanChange(message, result.data);
    // "I want to see the stars" picks an activity even when the model files it as a question.
    const wish = hasExplicitActivityChoice(message) && !asked.rules && !/[?؟]/u.test(message);
    const inferredIntent = chatIntent(message, result.data, { hasPlanChange: wish || hasPlanChange(result.data) });
    // Camping rules, permits, fines, fire and safety are answered from the official documents (RAG).
    // Right after a rules answer, a follow-up stays on that rule (with the earlier question for context).
    const followUp = previous?.kind === "rules" && isRulesFollowUp(message, previous.question);
    const intent = followUp && !canApplySettings ? "question" : inferredIntent;
    // A question that follows a plan answer is about the plan unless it names a rule.
    const aboutRules = !planPart && (previous?.kind === "plan" ? isRulesTopic(message) : isRulesQuestion(message));
    if (intent !== "change" && (followUp || aboutRules || asked.rules)) {
      // With a plan part answered above, only the rules part is searched.
      const question = planPart && asked.rules ? asked.rules : message;
      const rules = await rulesOrUnavailable(question, lang, followUp ? previous : null);
      if (intent === "question" || rules.status === "answered") {
        // A rule topic such as firewood or renting a camp must not change the selected activity.
        if (intent === "question" && canApplySettings && !hasExplicitActivityChoice(message)) prefs.experience = null;
        return privateJson({
          answer: planPart ? `${planPart}\n\n${rules.answer}` : rules.answer,
          rules: { ...rules, followUp },
          ...(intent === "question" && canApplySettings ? { prefs, unsupported: guarded.unsupported } : {}),
        });
      }
    }
    // «ليش هالمكان؟ وخلها ليلة السبت»: answer it, and pass the change along as well.
    if (intent === "question" && !hasExplicitActivityChoice(message)) prefs.experience = null;
    const changesToo = intent === "question" && asksForChangeToo(message, prefs);
    const change = changesToo ? { prefs: statedPrefs(message, result.data, prefs, nights), unsupported: guarded.unsupported } : {};
    if (intent === "redirect") {
      const redirect = result.data.redirect!;
      return privateJson({ redirect: inLanguage(redirect, lang) ? redirect : REDIRECT[lang] });
    }
    if (intent === "question") {
      if (planPart && (changesToo || !asked.other)) return privateJson({ answer: planPart, ...change });
      // "Why this place" is answered from the app's own reasons (the same ones the plan card shows), not prose.
      if (context && (asked.whyPlace || (asked.bare === "why" && !previous))) return privateJson({ answer: null, why: true, ...change });
      const { facts, summary } = await getPlan();
      const written = await answer(text, lang, facts, previous?.kind === "plan" ? previous : null).catch((err) => {
        if (planPart) return null;
        throw err;
      });
      return privateJson({ answer: written ?? planPart ?? fallback(text, summary, lang), ...change });
    }
    if (refused && !hasPlanChange(prefs)) return privateJson({ answer: KEPT[lang] });
    return privateJson({ prefs, unsupported: guarded.unsupported, model: reply.model, provider: reply.provider });
  } catch (err) {
    return fromException(err);
  }
}

/** The settings from the sentences that ask for the change, not from a day or a wish the question mentions. */
function statedPrefs(text: string, model: InterpretedPrefs, whole: InterpretedPrefs, nights: string[]): InterpretedPrefs {
  const stated = statedPart(text);
  if (stated === text) return whole;
  const prefs = applyInterpretationGuards(stated, model).prefs;
  if (!hasExplicitActivityChoice(stated)) prefs.experience = null;
  return { ...prefs, summary: null, date: settleNight(stated, prefs.date, nights) };
}

/** The plan on screen, recomputed on the server; the browser's numbers are never trusted. */
async function loadPlan(context: Context | null, locale: Locale): Promise<{ summary: PlanSummary | null; facts: unknown }> {
  let plan: Awaited<ReturnType<typeof scorePlan>> = null;
  try {
    plan = context ? await scorePlan(context.slug, context.date, context.prefs) : null;
  } catch (err) {
    // The forecast service is down or over its limit: the drive and the permit don't depend on it.
    if (!context || !(err instanceof WeatherError)) throw err;
    const row: ScoreRow = { slug: context.slug, date: context.date, score: null, assessment: "incomplete", missing: [], dealbreakers: [], factors: [] };
    return { summary: planSummary(row, null, context.prefs, locale), facts: { selectedPlace: null, note: "The forecast can't be reached right now; say so, and ask them to try again shortly." } };
  }
  if (!plan || !context) return { summary: null, facts: { selectedPlace: null, note: context ? "The selected night is no longer in the seven-day forecast; ask them to pick a new night." : "The user has not picked a place and night yet." } };
  return { summary: planSummary(plan.chosen, plan.chosen.metrics, context.prefs, locale), facts: answerFacts(plan, context.prefs, locale) };
}

/** A rules answer; when the model can't be reached either, that is said plainly rather than losing the rest of the reply. */
async function rulesOrUnavailable(question: string, locale: Locale, previous?: Previous | null): Promise<RulesAnswer> {
  try {
    return await answerRulesQuestion(question, locale, previous);
  } catch (err) {
    if (err instanceof LlamaError) return { status: "unavailable", answer: UNAVAILABLE[locale], sources: [], retrieved: [] };
    throw err;
  }
}

/** When the model's sentence doesn't pass the checks: what the plan does know about the subject, or a plain "I don't know". */
function fallback(text: string, plan: PlanSummary | null, locale: Locale): string {
  if (plan && WEATHER.test(text)) return planText(plan, ["weather"], locale);
  return CANT_ANSWER[locale];
}

const NO_PLAN: Record<Locale, string> = {
  ar: "اختر مكان وليلة أول، وأجاوبك من بياناتها.",
  en: "Pick a place and night first, and I'll answer from its data.",
};
const OLD_NIGHT: Record<Locale, string> = {
  ar: "هالليلة طلعت من الأسبوع اللي عندي توقعاته. اختر ليلة جديدة وأجاوبك من بياناتها.",
  en: "That night is no longer in the week I have a forecast for. Pick a new night and I'll answer from its data.",
};
const OTHER_CITY: Record<Locale, string> = {
  ar: "إذا انطلاقك من مدينة ثانية، قل «طالعين من …» وأحسب الخطة منها.",
  en: "If you're setting out from another city, say \"leaving from …\" and I'll plan from there.",
};
const SURE: Record<Locale, string> = { ar: "هذي أرقام خطتك الحالية، والمشوار والجو تقدير ممكن يتغير.", en: "These are your current plan's numbers; the drive and weather are estimates and can change." };
const CANT_ANSWER: Record<Locale, string> = {
  ar: "ما عندي معلومة مؤكدة عن هذا. أقدر أفيدك من خطتك عن المسافة ووقت الطلعة والتصريح والجو والأغراض.",
  en: "I don't have reliable information on that. From your plan I can tell you the distance, when to leave, the permit, the weather and what to pack.",
};

const REDIRECT: Record<Locale, string> = {
  ar: "هذي برا اختصاصي 😄 بس إذا ودك بكشتة أو ليلة نجوم، أنا حاضر.",
  en: "That's outside my patch of desert! Ask me about a kashta or a stargazing night instead.",
};

/** The language the user wrote in; the page's language only when the text has no letters. */
const writesArabic = (text: string, locale: Locale) => messageLocale(text, locale) === "ar";
const inLanguage = (x: string, locale: Locale) => (locale === "ar" ? /[\u0600-\u06FF]/u.test(x) && !/[A-Za-z]{4,}/u.test(x) : !/[\u0600-\u06FF]/u.test(x));

/** Things the app has no data on; answered plainly instead of letting the model guess. */
const NO_DATA = /(?:أطفال|اطفال|عيال|دورات?\s*مياه|دورة\s*مياه|حمام|حمامات|خدمات|مرافق|kids?|child(?:ren)?|toilets?|restrooms?|bathrooms?|facilit(?:y|ies)|services)/iu;
const NO_DATA_REPLY: Record<Locale, string> = {
  ar: "ما عندنا معلومات عن المرافق أو مناسبة المكان للأطفال. شوف صفحة المكان أو دليل التخييم الرسمي.",
  en: "KASHTA has no information on facilities or suitability for children. Check the place page or the official camping guide.",
};

/**
 * Answers a question from the plan on screen. Returns null when the reply quotes a number the
 * facts don't contain as that measurement, or drifts language. Answering never changes preferences.
 */
async function answer(text: string, locale: Locale, facts: unknown, previous: Previous | null): Promise<string | null> {
  if (NO_DATA.test(text)) return NO_DATA_REPLY[locale];
  const language = locale === "ar" ? "Arabic (natural Saudi tone, not heavy slang; units as °م، كم/س، ٪)" : "English";
  const system = `You are KASHTA's trip assistant. KASHTA recommends an upcoming night and a verified place in Saudi Arabia for a kashta (desert camping) or stargazing, from the forecast.
Answer the user's question in ${language}, in at most three short sentences. Use ONLY the facts JSON below for anything about the selected place, night, forecast, drive, permit, ranking or packing.
- "Why this place": in two short sentences, use whyThisPlace only: describe each mainReasons condition with its measured value and unit (evening/coldest °C, gust km/h, rain chance %, cloud %, dust µg/m³, moon-free dark hours), then, only if rankedFirstWithinDriveLimitThatNight is true, say it ranked first within the drive limit that night; otherwise say that scoredHigherThatNight fit better that night. Present "helped" conditions as reasons and a "held it back" condition as a caution, never as a plus. Do not use otherForecastDetails for this. It is a forecast: say "expected".
- otherForecastDetails: use only when the user asks about a specific value.
- A forecast value: say what it means for this night in plain words (for example 0% cloud means a clear sky is expected).
- Packing: list packingChecklist.keyItems as written, then say the full list is on the place page. Never add items.
- Drive: it is a rough estimate. leaveStartBefore is the time to set out to arrive before sunset.
- Answer the question that was asked first; don't list weather numbers unless it is about the weather. If the facts don't answer it, say so plainly.
- "Why" about a weather value: the forecast gives values, not causes; say that rather than inventing a cause. Permit: repeat the permit facts only; never claim legality beyond them.
- General kashta or stargazing questions in Saudi Arabia: brief, practical, no numbers, places or permit claims that are not in the facts.
- If selectedPlace is null and the question is about the plan, ask them to pick a place and night first.
- Temperatures: "evening" is early in the night and "coldest" is the lowest feels-like temperature before dawn. Never call the evening value the lowest.
- Anything the facts don't cover (facilities, toilets, services, crowds, suitability for children): say, in ${language}, that KASHTA has no information on it and suggest the place page or the official guide. Never guess.
- Write every number with Western digits (0-9), also in Arabic.
- Quote measurements with their units exactly as given. Never quote scores. Never invent weather, places, permits, reasons or measurements. Never write JSON field names.
- Do not offer to change settings; this is only an answer.
Reply with ONE JSON object and nothing else: {"answer": string}

Facts:
${JSON.stringify(facts)}`;

  const reply = await chatLlama(
    [
      { role: "system", content: system },
      ...(previous ? [{ role: "user" as const, content: previous.question }, { role: "assistant" as const, content: JSON.stringify({ answer: previous.answer }) }] : []),
      { role: "user", content: text },
    ],
    { maxTokens: 350, temperature: 0.2 },
  );
  let raw: unknown;
  try {
    raw = extractJson(normaliseDigits(reply.content));
  } catch {
    return null;
  }
  const result = chatAnswerSchema.safeParse(raw);
  if (!result.success) return null;
  const out = result.data.answer;
  // A number must be in the facts as the same kind of measurement. The visitor's own numbers don't
  // count, or "it's 999 km, right?" could be confirmed.
  if (hasInternalKey(out) || !inLanguage(out, locale) || !isGroundedByUnit(out, quantitiesIn(facts))) return null;
  return out;
}
