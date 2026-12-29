import assert from "node:assert/strict";
import { test } from "node:test";
import type { NightSummary, ScoreRow } from "../src/lib/api-types";
import { DESTINATIONS, estimateDrive } from "../src/lib/destinations";
import { isGroundedByUnit, quantitiesIn } from "../src/lib/ai-guards";
import { leaveBy, planSummary, planText, spokenTime } from "../src/lib/plan-answer";
import { asksForChange, otherCity, readQuestion, urgentReply, withoutRefusedChange } from "../src/lib/question";
import type { PlanPrefs } from "../src/lib/types";

const place = DESTINATIONS.find((d) => d.name.ar.includes("خليص"))!;
const prefs = { experience: "stars", city: "jeddah", origin: null, date: "2027-01-01", groupSize: 5, maxDriveHours: 3, tempPref: "mild", windTolerance: "medium", priorities: [] } as unknown as PlanPrefs;
const metrics = {
  date: "2027-01-01", eveningTemp: 24.2, minTemp: 17, minFeels: 16.4, maxWind: 14, maxGust: 22, maxPrecipProb: 0, totalPrecip: 0, meanCloud: 4, maxDust: 40, meanDust: 20, maxPm10: null,
  sunset: "17:50", duskAstro: "19:05", dawnAstro: "05:40", moonIllumination: 0.4, moonWaxing: false, moonFreeDarkHours: 6, darkHours: 10,
} as NightSummary;
const row = { slug: place.slug, date: "2027-01-01", score: 85, assessment: "complete", missing: [], dealbreakers: [], factors: [] } as unknown as ScoreRow;
const drive = estimateDrive(place, "jeddah");
const ar = planSummary(row, metrics, prefs, "ar")!;
const en = planSummary(row, metrics, prefs, "en")!;

test("the time to leave is sunset minus the drive the plan shows, down to a quarter hour", () => {
  assert.equal(leaveBy("17:50", 2), "15:45");
  assert.equal(leaveBy("17:50", 0.1), "17:15");
  assert.equal(leaveBy(null, 2), null);
  assert.equal(leaveBy("05:00", 12), null);
  assert.equal(spokenTime("15:45", "ar"), "3:45 العصر");
  assert.equal(spokenTime("15:45", "en"), "3:45 pm");
});

test("explaining the plan covers the trip itself: who, where, how far, when to leave, permit and packing", () => {
  const text = planText(ar, ["explain"], "ar");
  for (const part of [place.name.ar, "جدة", "1 يناير", "5 أشخاص", `${drive.roadKm} كم`, spokenTime(ar.leave!, "ar"), "نباتي", "جهّز"]) assert.ok(text.includes(part), part);
  const english = planText(en, ["explain"], "en");
  for (const part of [place.name.en, "Jeddah", "1 January", "5 people", `${drive.roadKm} km`, spokenTime(en.leave!, "en"), "Nabati", "Pack"]) assert.ok(english.includes(part), part);
  assert.ok(!/null|undefined|NaN/.test(text + english));
});

test("a night the scores call unsuitable is said to be so in the explanation", () => {
  const poor = planSummary({ ...row, score: 20 }, metrics, prefs, "ar")!;
  assert.match(planText(poor, ["explain"], "ar"), /غير مناسبة/);
});

test("the follow-up that asked for a real explanation is read as one", () => {
  const asked = readQuestion("بس هاذي مب شرح للخطة توقعت شرح الخطة يكون تفصيل عن الرحله وكم تبعد ولا كيف؟");
  assert.ok(asked.topics.includes("explain"));
  assert.equal(asked.other, false);
  assert.equal(asked.rules, null);
  const english = readQuestion("But that isn't an explanation of the plan. I expected details about the trip, how far it is and so on?");
  assert.ok(english.topics.includes("explain") && english.topics.includes("distance"));
});

test("trip questions are read from the words people use", () => {
  const cases: [string, string[]][] = [
    ["اشرح لي الخطة", ["explain"]],
    ["كم تبعد؟", ["distance"]],
    ["And how far is that?", ["distance"]],
    ["كم ياخذ المشوار؟", ["duration"]],
    ["How long is the drive?", ["duration"]],
    ["متى نطلع؟", ["leave"]],
    ["And when should we leave?", ["leave"]],
    ["ليش لازم أطلع بدري؟", ["leave"]],
    ["وش أحتاج آخذ معي؟", ["pack"]],
    ["What should we bring?", ["pack"]],
    ["هل نحتاج تصريح هنا؟", ["permit"]],
    ["How far is the drive and do I need a permit?", ["distance", "permit"]],
    ["كيف أخلي المكان أقرب بدون ما أغير الخطة؟", ["closer"]],
  ];
  for (const [text, topics] of cases) {
    const asked = readQuestion(withoutRefusedChange(text).text);
    assert.deepEqual(asked.topics, topics, text);
    assert.equal(asked.rules, null, text);
    assert.equal(asked.other, false, text);
  }
});

test("rules stay with the documents, also beside a trip question", () => {
  for (const text of ["كم مدة التصريح؟", "كم غرامة التخييم بدون تصريح؟", "متى أطلع تصريح التخييم؟", "How far does my camp need to be from the highway and the high-voltage power lines?", "Do I need a permit to collect firewood?", "What do I need for a camping permit?"]) {
    const asked = readQuestion(text);
    assert.deepEqual(asked.topics, [], text);
    assert.ok(asked.rules, text);
  }
  const mixed = readQuestion("كم يبعد المكان وكم غرامة نقل الحطب المحلي؟");
  assert.deepEqual(mixed.topics, ["distance"]);
  assert.match(mixed.rules!, /غرامة نقل الحطب المحلي/);
  assert.ok(!/يبعد/.test(mixed.rules!));
  assert.match(readQuestion("When should we leave, and what's the fine for local firewood?").rules!, /firewood/);
});

test("a part nobody planned for is left for the model instead of being dropped", () => {
  assert.equal(readQuestion("How far is it? Is there a supermarket on the way?").other, true);
  assert.equal(readQuestion("هلا، متى نطلع؟").other, false);
});

test("a refused change is removed, and a real one beside it is kept", () => {
  for (const text of ["Do not change the trip to Friday.", "don’t change it to Friday", "لا تغير الخطة ليوم الجمعة", "ما أبي أغير الموعد"]) {
    const { text: rest, refused } = withoutRefusedChange(text);
    assert.equal(refused, true, text);
    assert.equal(rest, "", text);
  }
  const both = withoutRefusedChange("Don't change the place, but make it Friday");
  assert.ok(both.refused && asksForChange(both.text) && /Friday/.test(both.text));
  assert.ok(asksForChange(withoutRefusedChange("لا تغير المكان وخلها ليلة السبت").text));
  assert.deepEqual(withoutRefusedChange("نبيها ليلة الجمعة، وحنا ستة").refused, false);
  assert.equal(asksForChange(withoutRefusedChange("How do I get closer without changing the plan?").text), false);
});

test("someone in trouble gets help first; ordinary safety questions do not trigger it", () => {
  for (const text of ["I feel dizzy inside the tent. What should I do?", "أحس بدوخة داخل الخيمة", "عندي صداع والدفاية شغالة في الخيمة"]) assert.match(urgentReply(text, /[a-z]/i.test(text) ? "en" : "ar")!, /997/, text);
  assert.match(urgentReply("لدغتني عقرب", "ar")!, /997/);
  assert.match(urgentReply("The tent caught fire", "en")!, /998/);
  assert.match(urgentReply("السيل جاي علينا", "ar")!, /998/);
  assert.match(urgentReply("What's the civil defense phone number?", "en")!, /998/);
  for (const text of ["وين أقدر أشب النار؟", "Can I use a heater in the tent?", "الشواية أحطها داخل الخيمة ولا برا؟", "كيف أتجنب السيول؟", "ليش هالمكان؟", "My car got stuck in the sand", "كيف نشوف درب التبانة؟", "ما وضعنا شي في الخطة"]) assert.equal(urgentReply(text, "ar"), null, text);
});

test("a number only counts as the thing it measures", () => {
  const facts = quantitiesIn({ estimatedDriveFromStart: { hours: 2, roadKm: 179, leaveStartBefore: "15:45" }, otherForecastDetails: { maxGustKmh: 22, eveningTempC: 24, moonFreeDarkHours: 6 } });
  assert.ok(isGroundedByUnit("المكان يبعد 179 كم، وأقوى هبة 22 كم/س.", facts));
  assert.ok(!isGroundedByUnit("المكان يبعد 22 كم.", facts));
  assert.ok(!isGroundedByUnit("It is 22 km away.", facts));
  assert.ok(isGroundedByUnit("اطلع قبل 3:45 العصر.", facts));
  assert.ok(!isGroundedByUnit("اطلع قبل 4:30 العصر.", facts));
  assert.ok(isGroundedByUnit("The drive takes 2 hours, with 6 hours without the moon.".split(",")[0] + ".", facts));
  assert.ok(!isGroundedByUnit("The drive takes 6 hours.", facts));
  assert.ok(!isGroundedByUnit("It will be 30°.", facts));
});

test("a drive from another city is not answered with this plan's distance", () => {
  assert.equal(otherCity("كم تبعد من الرياض؟", "jeddah"), true);
  assert.equal(otherCity("كم تبعد من جدة؟", "jeddah"), false);
});

test("«متأكد؟» and \"are you sure?\" are about the answer before them", () => {
  for (const [text, bare] of [["Are you sure?", "sure"], ["متأكد؟", "sure"], ["ليش؟", "why"], ["Why?", "why"]] as const) {
    const asked = readQuestion(text);
    assert.equal(asked.bare, bare, text);
    assert.equal(asked.other, false, text);
  }
});

test("a denied, prevented or past emergency is not one, and a what-if says so", () => {
  for (const text of ["I'm not bleeding; what should I pack for the trip?", "حنا مو تايهين، بس كيف نرجع للطريق؟", "How do we avoid snake bites?", "كيف نتجنب لدغة عقرب؟", "A scorpion stung me last year, where is safer?", "ما فيه نزيف الحمد لله"]) assert.equal(urgentReply(text, "en"), null, text);
  assert.match(urgentReply("What should we do if someone gets bitten by a snake?", "en")!, /^If that happens:.*997/);
  assert.match(urgentReply("وش نسوي لو لدغت أحد عقرب؟", "ar")!, /^إذا صار هالشي:.*997/);
  for (const text of ["He is not breathing", "My friend is bleeding and we have no signal", "No signal and we are lost", "ما يتنفس", "مو عارف وش أسوي، ضعنا", "I'm not sure what's wrong but I feel dizzy"]) assert.match(urgentReply(text, "en")!, /^(?!If that).*99[78]/, text);
});

test("a distance the visitor suggests is answered with the plan's own", () => {
  for (const text of ["The drive is 999 km, is that right?", "المشوار 999 كم صح؟"]) assert.deepEqual(readQuestion(text).topics, ["distance"], text);
  assert.ok(!isGroundedByUnit("Yes, the drive is 999 km.", quantitiesIn({ estimatedDriveFromStart: { roadKm: 179 } })));
});
