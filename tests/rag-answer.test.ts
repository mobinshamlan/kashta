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
