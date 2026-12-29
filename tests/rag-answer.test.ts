import assert from "node:assert/strict";
import { test } from "node:test";
import { checkRulesReply, isRulesFollowUp, isRulesQuestion, numbersInRulesText, numberWordsIn, rulesPrompt, sourceLink, type Excerpt } from "../src/lib/rag-answer";
import { matchDocumentSpelling } from "../src/lib/rag-spelling";

const fines: Excerpt = {
  sourceTitle: "المخالفات والعقوبات",
  sourceUrl: "https://ncvc.gov.sa/fines",
  page: null,
  content: "التخييم في الغابات أو المتنزهات الوطنية دون ترخيص\nالعقوبة الأولى:\n500 ر.س\nالعقوبة الثالثة:\n3,000 ر.س",
};
const guide: Excerpt = { sourceTitle: "Guide", sourceUrl: "https://ncvc.gov.sa/guide.pdf", page: 12, content: "Keep the fire small." };

test("numbers match however they are written", () => {
  assert.deepEqual(numbersInRulesText("٣٬٠٠٠ ريال"), [3000]);
  assert.deepEqual(numbersInRulesText("3,000 و 4.000 و 1.5"), [3000, 4000, 1.5]);
});

test("a reply citing real excerpts with their numbers passes", () => {
  const out = checkRulesReply({ covered: true, answer: "الغرامة 500 ريال أول مرة و٣٠٠٠ ثالث مرة.", sources: [1] }, [fines, guide], "كم الغرامة؟");
  assert.ok(out && out.covered);
  assert.deepEqual(out.cited, [fines]);
});

test("a number that is not in the cited excerpt is rejected", () => {
  assert.equal(checkRulesReply({ covered: true, answer: "الغرامة 700 ريال.", sources: [1] }, [fines], "كم الغرامة؟"), null);
  // The number is in an excerpt, but not the one the answer cites.
  assert.equal(checkRulesReply({ covered: true, answer: "The fine is 500 SAR.", sources: [2] }, [fines, guide], "fine?"), null);
});

test("numbers written as words count as the same number", () => {
  assert.deepEqual(numberWordsIn("السجن عشر سنوات وغرامة ثلاثين مليون ريال"), [10, 30, 30_000_000]);
  const law: Excerpt = { ...fines, content: "السجن مدة لا تزيد عن عشر سنوات\nغرامة لا تزيد عن ثلاثين مليون ريال" };
  assert.ok(checkRulesReply({ covered: true, answer: "Up to 10 years or 30,000,000 SAR.", sources: [1] }, [law], "jail?"));
});

test("an answer that cites nothing counts as not covered", () => {
  assert.deepEqual(checkRulesReply({ covered: true, answer: "The excerpts don't say.", sources: [] }, [guide], "fine?"), { covered: false });
});

test("made-up citations are rejected", () => {
  assert.equal(checkRulesReply({ covered: true, answer: "Keep it small.", sources: [3] }, [guide], "fire?"), null);
  assert.equal(checkRulesReply("not json", [guide], "fire?"), null);
});

test("covered: false is passed on as not covered", () => {
  assert.deepEqual(checkRulesReply({ covered: false, answer: "", sources: [] }, [guide], "dogs?"), { covered: false });
});

test("rules questions are recognised in Arabic and English", () => {
  assert.ok(isRulesQuestion("كم غرامة التخييم بدون تصريح؟"));
  assert.ok(isRulesQuestion("Can I use local firewood?"));
  assert.ok(isRulesQuestion("How many cars should we take for a desert trip?"));
  assert.ok(isRulesQuestion("متى يبدأ موسم التخييم هالسنة؟"));
  assert.ok(!isRulesQuestion("ليش اخترت هذا المكان؟"));
  assert.ok(!isRulesQuestion("What does 0% cloud mean for tonight?"));
  assert.ok(!isRulesQuestion("فيه غيم ليلة الجمعة؟"));
  assert.ok(!isRulesQuestion("موقعه كم يبعد؟"));
  assert.ok(!isRulesQuestion("وكم يبعد؟"));
  assert.ok(!isRulesQuestion("وايش آخذ معي؟"));
  assert.ok(!isRulesQuestion("وايش أجيب معي؟"));
  assert.ok(!isRulesQuestion("متأكد؟"));
  assert.ok(!isRulesQuestion("And if I want longer?"));
});

test("PDF sources link to the cited page", () => {
  assert.equal(sourceLink("https://x/guide.pdf", 12), "https://x/guide.pdf#page=12");
  assert.equal(sourceLink("https://x/page", null), "https://x/page");
});

test("the prompt asks to keep where and to whom a rule applies", () => {
  const prompt = rulesPrompt([fines], "ar");
  assert.match(prompt, /Keep every condition/);
  assert.match(prompt, /Never state a rule more broadly than the excerpt does/);
  assert.match(prompt, /For a safety question.*start with/);
});

test("a why follow-up needs a stated reason rather than a repeated rule", () => {
  const prompt = rulesPrompt([guide], "en");
  assert.match(prompt, /follow-up asking why or asking for a reason/);
  assert.match(prompt, /does not explain why/);
  assert.match(prompt, /If it also asks something the excerpts answer, answer that part and say the documents do not explain why/);
  assert.match(prompt, /Never present the earlier rule as if it were the reason/);
});

test("everyday Arabic spelling is matched to the documents' spelling", () => {
  assert.equal(matchDocumentSpelling("كم غرامه التخييم بدون تصريح"), "كم غرامة التخييم بدون تصريح");
  assert.equal(matchDocumentSpelling("كم الغرامه على اشعال النار"), "كم الغرامة على إشعال النار");
  assert.equal(matchDocumentSpelling("وين أقدر أشب النار؟"), "وين مسموح إشعال النار؟");
  assert.equal(matchDocumentSpelling("كيف نشب نار بأمان"), "كيف إشعال النار بأمان");
  for (const same of ["شباب عند النار", "كم غرامة التخييم بدون تصريح؟", "أهلي معي في خيمته", "camping permit"]) assert.equal(matchDocumentSpelling(same), same);
});

test("after a rules answer, a why or what-if follow-up stays on the rule", () => {
  assert.ok(isRulesFollowUp("ليش 3 شهور بس؟ واذا ابي اكثر؟"));
  assert.ok(isRulesFollowUp("Why only 3 months? What if I want longer?"));
  assert.ok(isRulesFollowUp("واذا ابي اكثر؟"));
  assert.ok(isRulesFollowUp("And if I want longer?"));
  assert.ok(isRulesFollowUp("هل ينطبق هالشي الليلة؟"));
  assert.ok(isRulesFollowUp("Does that apply tonight?"));
  assert.ok(isRulesFollowUp("What if I want longer tonight?"));
  assert.ok(isRulesFollowUp("ليش الليلة؟", "كم أقصى مدة للتخييم بتصريح؟"));
  assert.ok(isRulesFollowUp("Why only 3 months tonight?", "How long does the permit last?"));
  assert.ok(!isRulesFollowUp("ليش الليلة؟"));
  assert.ok(isRulesFollowUp("طيب والثانية؟"));
  assert.ok(isRulesFollowUp("والمرة الثانية؟"));
  assert.ok(isRulesFollowUp("and the second time?"));
  assert.ok(isRulesFollowUp("and for the second time?"));
  assert.ok(isRulesFollowUp("what about the second time?"));
  assert.ok(isRulesFollowUp("متأكد؟"));
  assert.ok(!isRulesFollowUp("ليش اخترت هالمكان؟"));
  assert.ok(!isRulesFollowUp("Why is the wind so strong tonight?"));
  assert.ok(!isRulesFollowUp("ليش اخترت ليلة الجمعة؟"));
  assert.ok(!isRulesFollowUp("Friday night, six of us"));
  assert.ok(!isRulesFollowUp("Thanks, that's helpful."));
});

const forests: Excerpt = { ...fines, content: "إشعال النار في غير الأماكن المخصصة لها في الغابات أو المتنزهات\nالوطنية\nالعقوبة الأولى:\n1,000 ر.س\nالعقوبة الثانية:\n2,000 ر.س\nالتخييم في الغابات أو المتنزهات الوطنية دون ترخيص\nالعقوبة الأولى:\n500 ر.س\nالعقوبة الثانية:\n1,000 ر.س\nالعقوبة الثالثة:\n3,000 ر.س\nلكل مخيم / يلزم المخالف بإزالة" };
const wood: Excerpt = { ...fines, content: "نقل حطب محلي\nجسيمة\n5.000\n10.000\n16.000\nلكل متر مكعب(2)\nبيع حطب محلي\nجسيمة\n5.000\n10.000\n16.000\nلكل متر مكعب(2)" };

test("a fine quoted without its condition gets the document's condition back", () => {
  const out = checkRulesReply({ covered: true, answer: "The fine is 500 SAR the first time, 1,000 SAR the second and 3,000 SAR the third.", sources: [1] }, [forests], "What's the fine for camping without a permit?", "en");
  assert.ok(out && out.covered);
  assert.match(out.answer, /forests or national parks/);
  assert.match(out.answer, /per camp/);
  const transport = checkRulesReply({ covered: true, answer: "غرامة نقل الحطب 5000 ريال أول مرة.", sources: [1] }, [wood], "كم غرامة نقل الحطب؟");
  assert.ok(transport && transport.covered);
  assert.match(transport.answer, /الحطب المحلي/);
  assert.match(transport.answer, /متر مكعب/);
});

test("a complete answer is left as it is, and a condition is never borrowed from another rule", () => {
  const full = "الغرامة 5000 ريال لكل متر مكعب من الحطب المحلي.";
  assert.deepEqual(checkRulesReply({ covered: true, answer: full, sources: [1] }, [wood], "كم الغرامة؟"), { covered: true, answer: full, cited: [wood] });
  const camping = checkRulesReply({ covered: true, answer: "غرامة التخييم بدون ترخيص في المتنزهات 1000 ريال ثاني مرة لكل مخيم.", sources: [1] }, [forests], "كم الغرامة؟");
  assert.ok(camping && camping.covered && !/المخصصة/.test(camping.answer));
});

test("an answer wider than its source is rejected", () => {
  assert.equal(checkRulesReply({ covered: true, answer: "The fine is 5,000 SAR for any type of wood.", sources: [1] }, [wood], "wood fine?", "en"), null);
  assert.equal(checkRulesReply({ covered: true, answer: "Yes, you may light a fire anywhere.", sources: [1] }, [forests], "fire?", "en"), null);
  assert.ok(checkRulesReply({ covered: true, answer: "No, you can't light a fire anywhere you like, only in designated places.", sources: [1] }, [forests], "fire?", "en"));
});

test("distances a camp must keep from roads and power lines are a rule", () => {
  assert.ok(isRulesQuestion("How far does my camp need to be from the highway and the high-voltage power lines?"));
  assert.ok(isRulesQuestion("كم لازم يبعد المخيم عن الطريق السريع وخطوط الكهرباء؟"));
});

test("text above a fines table is not read as a condition of its first row", () => {
  const page: Excerpt = { ...fines, content: "ارتكاب أي فعل دون ترخيص، وفقًا لأحكام اللائحة التنفيذية\nلنظام البيئة.\nمخالفات الحطب والفحم المحلي:\n" + wood.content };
  const table: Excerpt = { ...fines, content: "المخالفة غير الجسيمة: أي فعل دون ترخيص\nالمخالفة\nتصنيف المخالفة\nملاحظات\nمخالفات الحطب والفحم المحلي\n1\n" + wood.content };
  const answer = "غرامة نقل الحطب المحلي 5,000 ريال لكل متر مكعب.";
  for (const e of [page, table]) assert.deepEqual(checkRulesReply({ covered: true, answer, sources: [1] }, [e], "كم غرامة نقل الحطب المحلي؟"), { covered: true, answer, cited: [e] });
});

test("a permission dressed as a negation is rejected, a real refusal is not", () => {
  const rules: Excerpt = { ...guide, content: "Camping requires a permit.\npermit holders must conduct camping activities within the designated site." };
  const check = (answer: string) => checkRulesReply({ covered: true, answer, sources: [1] }, [rules], "camp?", "en");
  for (const bad of ["Camping is not prohibited anywhere.", "It isn’t illegal to camp outside a park.", "There is no ban on camping there.", "If you don't have a tent you can camp anywhere.", "التخييم غير ممنوع في أي مكان.", "التخييم مو ممنوع برا المتنزهات."]) assert.equal(check(bad), null, bad);
  for (const good of ["You can't camp anywhere you like; you need a permit.", "Camping is not allowed anywhere without a permit.", "ما تقدر تخيم في أي مكان، لازم تصريح."]) assert.ok(check(good), good);
});
