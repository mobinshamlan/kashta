import assert from "node:assert/strict";
import { test } from "node:test";
import { checkRulesReply, isRulesQuestion, numbersInRulesText, sourceLink, type Excerpt } from "../src/lib/rag-answer";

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

test("missing or made-up citations are rejected", () => {
  assert.equal(checkRulesReply({ covered: true, answer: "Keep it small.", sources: [] }, [guide], "fire?"), null);
  assert.equal(checkRulesReply({ covered: true, answer: "Keep it small.", sources: [3] }, [guide], "fire?"), null);
  assert.equal(checkRulesReply("not json", [guide], "fire?"), null);
});

test("covered: false is passed on as not covered", () => {
  assert.deepEqual(checkRulesReply({ covered: false, answer: "", sources: [] }, [guide], "dogs?"), { covered: false });
});

test("rules questions are recognised in Arabic and English", () => {
  assert.ok(isRulesQuestion("كم غرامة التخييم بدون تصريح؟"));
  assert.ok(isRulesQuestion("Can I use local firewood?"));
  assert.ok(!isRulesQuestion("ليش اخترت هذا المكان؟"));
});

test("PDF sources link to the cited page", () => {
  assert.equal(sourceLink("https://x/guide.pdf", 12), "https://x/guide.pdf#page=12");
  assert.equal(sourceLink("https://x/page", null), "https://x/page");
});
