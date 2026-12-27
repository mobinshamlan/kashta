import assert from "node:assert/strict";
import { test } from "node:test";
import { nextRulesExchange } from "../src/lib/chat-context";

test("not-covered and unchecked rules replies keep the question for a follow-up", () => {
  for (const status of ["not_covered", "unchecked"] as const) {
    const exchange = nextRulesExchange(null, "متى يبدأ الموسم؟", {
      answer: "ما لقيت جواب.",
      rules: { status, followUp: false },
    });
    assert.deepEqual(exchange, { question: "متى يبدأ الموسم؟", answer: "ما لقيت جواب.", status });
  }
});

test("a rules follow-up extends the current exchange, while a plan answer or redirect clears it", () => {
  const current = { question: "كم مدة التصريح؟", answer: "ثلاثة أشهر.", status: "answered" as const };
  assert.deepEqual(
    nextRulesExchange(current, "والمرة الثانية؟", { answer: "ما لقيت جواب.", rules: { status: "not_covered", followUp: true } }),
    { question: "كم مدة التصريح؟ / والمرة الثانية؟", answer: "ما لقيت جواب.", status: "not_covered" },
  );
  assert.equal(nextRulesExchange(current, "ليش هالمكان؟", { answer: "", why: true }), null);
  assert.equal(nextRulesExchange(current, "Tell me a joke", { redirect: "Ask me about a trip." }), null);
});
