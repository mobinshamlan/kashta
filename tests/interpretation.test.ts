import assert from "node:assert/strict";
import { test } from "node:test";
import { applyInterpretationGuards, asksForChangeToo, chatIntent, extractGroupSize, extractCity, hasExplicitActivityChoice, hasExplicitPlanChange, messageLocale, readModelDate, settleNight, statedPart } from "../src/lib/interpretation";
import type { InterpretedPrefs } from "../src/lib/schemas";

const parsed: InterpretedPrefs = {
  groupSize: 9,
  windTolerance: "low",
  date: null,
  priorities: ["wind", "dust", "moon"],
  summary: "حنا تسع ونبي نكشت هالأسبوع ونبي نشوف القمر ومانبي هوا وغبار",
  unclear: ["هالأسبوع", "حنا تسع ونبي نكشت هالأسبوع ونبي نشوف القمر ومانبي هوا وغبار"],
};

test("Saudi week and moon-viewing phrases are guarded without reversing the preference", () => {
  const { prefs, unsupported } = applyInterpretationGuards(
    "حنا تسع ونبي نكشت هالأسبوع ونبي نشوف القمر ومانبي هوا وغبار",
    { ...parsed, windTolerance: "high" },
  );

  assert.equal(prefs.groupSize, 9);
  assert.equal(prefs.date, "flexible");
  assert.equal(prefs.windTolerance, "low");
  assert.equal(prefs.tempPref, null);
  assert.equal(prefs.maxDriveHours, null);
  assert.deepEqual(prefs.priorities, ["wind", "dust"]);
  assert.deepEqual(prefs.unclear, []);
  assert.deepEqual(unsupported, ["moon_viewing"]);
});

test("an unmentioned field is cleared so a model guess cannot overwrite a manual choice", () => {
  const { prefs } = applyInterpretationGuards("حنا تسع هالاسبوع", {
    ...parsed,
    experience: "stars",
    tempPref: "warm",
    maxDriveHours: 4,
    windTolerance: "low",
    priorities: ["temp", "moon"],
    unclear: [],
  });

  assert.equal(prefs.groupSize, 9);
  assert.equal(prefs.date, "flexible");
  assert.equal(prefs.experience, null);
  assert.equal(prefs.tempPref, null);
  assert.equal(prefs.maxDriveHours, null);
  assert.equal(prefs.windTolerance, null);
  assert.deepEqual(prefs.priorities, []);
});

test("common week spelling without hamza is understood, while a named night stays specific", () => {
  const weekOnly = applyInterpretationGuards("حنا تسع هالاسبوع", {
    ...parsed,
    date: null,
    unclear: ["هالاسبوع"],
  });
  assert.equal(weekOnly.prefs.date, "flexible");
  assert.deepEqual(weekOnly.prefs.unclear, []);

  const { prefs } = applyInterpretationGuards("هالاسبوع نطلع الخميس", {
    ...parsed,
    date: "2026-11-05",
    unclear: ["هالاسبوع"],
  });

  assert.equal(prefs.date, "2026-11-05");
  assert.deepEqual(prefs.unclear, []);
});

test("an explicit dark-sky preference can still retain the moon priority", () => {
  const { prefs, unsupported } = applyInterpretationGuards("نبي ظلام وسماء بدون قمر", parsed);

  assert.ok(prefs.priorities?.includes("moon"));
  assert.deepEqual(unsupported, []);
});

test("headcount and experience follow the user's words, not Llama's guess", () => {
  const text = "حنا تسع ونبي نكشت هالأسبوع ونبي نشوف القمر ومانبي هوا وغبار";
  const wrong = applyInterpretationGuards(text, { experience: "stars", groupSize: 5, priorities: ["moon"] });
  assert.equal(wrong.prefs.groupSize, 9);
  assert.equal(wrong.prefs.experience, "kashta");
  assert.ok(!wrong.prefs.priorities?.includes("moon"));
  const missing = applyInterpretationGuards(text, {});
  assert.equal(missing.prefs.groupSize, 9);
  assert.equal(missing.prefs.experience, "kashta");
});

test("headcount is read from digits and common spellings", () => {
  assert.equal(extractGroupSize("حنا 7 نبي نكشت"), 7);
  assert.equal(extractGroupSize("خمسة أشخاص بنطلع"), 5);
  assert.equal(extractGroupSize("٣ اشخاص"), 3);
  assert.equal(extractGroupSize("حنا تسعة"), 9);
  assert.equal(extractGroupSize("نبي نكشت الخميس"), null);
});

test("questions about the plan are answered, never applied or redirected", () => {
  assert.equal(chatIntent("ليش اخترت المكان ذا؟", { redirect: "أنا أساعد في تخطيط الطلعات بس" }), "question");
  assert.equal(chatIntent("وش يعني الغيم 0٪؟", {}), "question");
  assert.equal(chatIntent("وش أحتاج آخذ معي للكشتة؟", {}), "question");
  assert.equal(chatIntent("Why did you pick this place?", {}), "question");
  assert.equal(chatIntent("Is the permit needed here", { redirect: "I only plan trips." }), "question");
  assert.equal(chatIntent("Tell me a joke", { redirect: "Ha! Let's plan a night out instead." }), "redirect");
  assert.equal(chatIntent("نبيها ليلة الجمعة، وحنا ستة", {}), "change");
});

test("short contextual follow-ups are questions, while a clear plan change stays a change", () => {
  for (const text of ["طيب والثانية؟", "والمرة الثانية؟", "واذا ابي اكثر؟", "متأكد؟", "and the second time?", "and for the second time?", "what about the second time?", "And if I want longer?", "Are you sure?"]) {
    assert.equal(chatIntent(text, {}), "question", text);
  }
  assert.equal(chatIntent("Friday night, six of us", { question: true }, { hasPlanChange: true }), "change");
  assert.equal(chatIntent("Friday night, six of us, and how much is the firewood fine?", { question: true }, { hasPlanChange: true }), "question");
  assert.equal(chatIntent("Can I rent my camp out to other people?", {}), "question");
  assert.equal(chatIntent("كم غرامة نقل الحطب بالسيارة؟", {}), "question");
  assert.equal(chatIntent("وكم يبعد؟", {}), "question");
  assert.equal(chatIntent("وايش آخذ معي؟", {}), "question");
  assert.equal(chatIntent("وايش أجيب معي؟", {}), "question");
});

test("a time reference in a rules follow-up does not apply inferred planner settings", () => {
  const inferredDate = { date: "2026-12-11" };
  assert.equal(hasExplicitPlanChange("هل ينطبق هالشي الليلة؟", inferredDate), false);
  assert.equal(hasExplicitPlanChange("Does that apply Friday night for six people?", { ...inferredDate, groupSize: 6 }), false);
  assert.equal(hasExplicitPlanChange("Does the three-month rule apply tonight for six people?", { ...inferredDate, groupSize: 6 }), false);
  assert.equal(hasExplicitPlanChange("Set the plan to Friday night; does that rule apply?", inferredDate), true);
  assert.equal(hasExplicitPlanChange("نبيها ليلة الجمعة، وهل ينطبق الحكم؟", { date: "2026-12-10" }), true);
  assert.equal(hasExplicitPlanChange("Friday night, six of us. What is the firewood fine?", { ...inferredDate, groupSize: 6, experience: "kashta" }), true);
  assert.equal(hasExplicitPlanChange("Friday night, six of us", { ...inferredDate, groupSize: 6 }), true);
});

test("a rules topic does not choose the trip activity without an explicit activity request", () => {
  assert.equal(hasExplicitActivityChoice("Friday night, six of us. What is the firewood fine?"), false);
  assert.equal(hasExplicitActivityChoice("Can I rent my camp out to other people?"), false);
  assert.equal(hasExplicitActivityChoice("Let's go camping Friday night. What is the fine for firewood?"), true);
  assert.equal(hasExplicitActivityChoice("نبيها كشتة ليلة الجمعة، وكم غرامة الحطب؟"), true);
  assert.equal(hasExplicitActivityChoice("نبي نكشت ليلة الجمعة، وكم غرامة الحطب؟"), true);
});

test("the wording, rather than an Arabic place name or the selected UI language, sets reply language", () => {
  assert.equal(messageLocale("Can I camp in وادي الدواسر tonight?", "ar"), "en");
  assert.equal(messageLocale("متى أقدر camp هالليلة؟", "en"), "ar");
  assert.equal(messageLocale("Why this place?", "ar"), "en");
  assert.equal(messageLocale("ليش هالمكان؟", "en"), "ar");
  assert.equal(messageLocale("12345", "en"), "en");
  assert.equal(messageLocale("12345", "ar"), "ar");
});

test("the start city comes only from where the user says they set out", () => {
  assert.equal(extractCity("طالعين من جدة الخميس وحنا خمسة"), "jeddah");
  assert.equal(extractCity("احنا في الدمام ونبي كشتة"), "dammam");
  assert.equal(extractCity("We're leaving from Abha on Friday"), "abha");
  assert.equal(extractCity("من بريدة"), "buraydah");
  assert.equal(extractCity("نبي كشتة هالأسبوع"), null);
  // A city named without "من/في/from" is not taken as the start.
  assert.equal(extractCity("كشتة قريبة جدة؟"), null);
});

// Sunday 27 December 2026 to Saturday 2 January 2027.
const NIGHTS = ["2026-12-27", "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"];
const THURSDAY = "2026-12-31", FRIDAY = "2027-01-01", SATURDAY = "2027-01-02";

test("«ليلة الجمعة» is the Thursday evening, also beside a rules question and in common spellings", () => {
  for (const text of [
    "خلها ليلة الجمعة واحنا ستة", "كم غرامة الحطب؟ وخلها ليلة الجمعة واحنا ستة", "وخلها ليله الجمعه", "ليلة جمعة",
    "لَيْلة الجُمعة", "ليلة يوم الجمعة", "نبي نطلع بليلة الجمعة",
  ]) assert.equal(settleNight(text, FRIDAY, NIGHTS), THURSDAY, text);
  assert.equal(settleNight("ليلة الجمعة", null, NIGHTS), THURSDAY);
  for (const [text, night] of [["ليلة الاحد", SATURDAY], ["ليلة الإثنين", "2026-12-27"], ["ليلة الأثنين", "2026-12-27"], ["ليلة الثلاثا", "2026-12-28"], ["ليله الاربعا", "2026-12-29"], ["ليلة الأربعاء", "2026-12-29"], ["ليلة الخميس", "2026-12-30"], ["ليلة السبت", FRIDAY]])
    assert.equal(settleNight(text, null, NIGHTS), night, text);
});

test("a day's own evening, a flexible week and dates we cannot forecast are kept apart", () => {
  assert.equal(settleNight("يوم الجمعة", FRIDAY, NIGHTS), FRIDAY);
  assert.equal(settleNight("Friday night, six of us", FRIDAY, NIGHTS), FRIDAY);
  assert.equal(settleNight("هالأسبوع", "flexible", NIGHTS), "flexible");
  assert.equal(settleNight("Friday", "2027-01-08", NIGHTS), null);
});

test("the planner's own examples pick their activity", () => {
  for (const [text, experience] of [["نبي نار وقهوة وسواليف لين آخر الليل", "kashta"], ["أبي أشوف النجوم ودرب التبانة", "stars"], ["I want to see the stars and the Milky Way", "stars"], ["A fire, coffee and a long chat into the night", "kashta"]])
    assert.equal(applyInterpretationGuards(text, {}).prefs.experience, experience, text);
  assert.equal(applyInterpretationGuards("نبي مكان فيه منارة", { experience: "stars" }).prefs.experience, null);
  for (const text of ["I want to see the stars and the Milky Way", "أبي أشوف النجوم ودرب التبانة"]) assert.equal(hasExplicitActivityChoice(text), true, text);
  assert.equal(hasExplicitActivityChoice("هل النار مسموحة؟"), false);
});

test("a day's name in place of a date is read as that night, and an unreadable one is left out", () => {
  for (const date of ["السبت", "يوم السبت", "Saturday", "saturday night"])
    assert.deepEqual(readModelDate({ date, experience: "stars" }, NIGHTS), { date: SATURDAY, experience: "stars" }, date);
  assert.deepEqual(readModelDate({ date: "الأربعاء" }, NIGHTS), { date: "2026-12-30" });
  assert.deepEqual(readModelDate({ date: "soon", groupSize: 4 }, NIGHTS), { date: null, groupSize: 4 });
  for (const reply of [{ date: "flexible" }, { date: FRIDAY }, { groupSize: 4 }, null])
    assert.deepEqual(readModelDate(reply, NIGHTS), reply);
  // The model names the day itself for «ليلة السبت»; the evening before it is still what was asked for.
  assert.equal(settleNight("ليلة السبت", SATURDAY, NIGHTS), FRIDAY);
});

test("with two nights named, the one the user moves to wins", () => {
  assert.equal(settleNight("غيرها من ليلة السبت إلى ليلة الجمعة", FRIDAY, NIGHTS), THURSDAY);
  assert.equal(settleNight("غيرها من ليلة الجمعة لليلة السبت", SATURDAY, NIGHTS), FRIDAY);
  assert.equal(settleNight("مو ليلة الجمعة، خلها ليلة السبت", FRIDAY, NIGHTS), FRIDAY);
  assert.equal(settleNight("مو ليلة الجمعة، خلها يوم السبت", SATURDAY, NIGHTS), SATURDAY);
});

test("common spellings of a day keep the date, and a change beside a rules question is applied", () => {
  for (const text of ["خلها ليلة الجمعه", "نطلع الإثنين", "نطلع الاربعا", "نطلع بكرا", "ليلة جمعة"])
    assert.equal(applyInterpretationGuards(text, { date: THURSDAY }).prefs.date, THURSDAY, text);
  for (const text of ["كم غرامة الحطب؟ وخلها ليلة الجمعة", "كم غرامة الحطب؟ وغير الموعد ليوم السبت", "خلينا نطلع الخميس، وكم غرامة الحطب؟"])
    assert.equal(hasExplicitPlanChange(text, { date: THURSDAY }), true, text);
  for (const text of ["هل الحطب غير مسموح ليلة الجمعة؟", "وين أحط الحطب ليلة الجمعة؟", "كم غرامة الحطب ليلة الجمعة؟"])
    assert.equal(hasExplicitPlanChange(text, { date: THURSDAY }), false, text);
});

test("a question about the plan changes it only when a change is asked for", () => {
  for (const text of ["ليش هالمكان؟ وخلها ليلة السبت", "Why this place? And make it Friday"])
    assert.equal(asksForChangeToo(text, { date: FRIDAY }), true, text);
  for (const text of ["ليش اخترت ليلة السبت؟", "Why did you pick Friday?", "كيف الجو ليلة الجمعة؟"])
    assert.equal(asksForChangeToo(text, { date: FRIDAY }), false, text);
});

test("a planning sentence or a headcount beside a question is applied, from that sentence only", () => {
  for (const text of ["Why was this place recommended? We should go stargazing Friday, six of us.", "حنا ستة، متى نطلع؟", "ليش هالمكان؟ نبي نطلع الجمعة"])
    assert.equal(asksForChangeToo(text, { date: FRIDAY, groupSize: 6 }), true, text);
  assert.equal(statedPart("Why was this place recommended? We should go stargazing Friday, six of us."), "We should go stargazing Friday, six of us.");
  assert.equal(statedPart("Why Friday? Six of us."), "Six of us.");
  for (const text of ["Why did you choose Friday?", "ليش اخترت الجمعة؟", "How far is it for six people?"])
    assert.equal(asksForChangeToo(text, { date: FRIDAY, groupSize: 6 }), false, text);
});
