import assert from "node:assert/strict";
import { test } from "node:test";
import { nextExchange } from "../src/lib/chat-context";

test("not-covered and unchecked rules replies keep the question for a follow-up", () => {
  for (const status of ["not_covered", "unchecked"] as const) {
    const exchange = nextExchange(null, "متى يبدأ الموسم؟", { answer: "ما لقيت جواب.", rules: { status, followUp: false } });
    assert.deepEqual(exchange, { kind: "rules", question: "متى يبدأ الموسم؟", answer: "ما لقيت جواب.", status });
  }
});

test("a rules follow-up extends the current exchange, while a redirect clears it", () => {
  const current = { kind: "rules" as const, question: "كم مدة التصريح؟", answer: "ثلاثة أشهر.", status: "answered" as const };
  assert.deepEqual(
    nextExchange(current, "والمرة الثانية؟", { answer: "ما لقيت جواب.", rules: { status: "not_covered", followUp: true } }),
    { kind: "rules", question: "كم مدة التصريح؟ / والمرة الثانية؟", answer: "ما لقيت جواب.", status: "not_covered" },
  );
  assert.equal(nextExchange(current, "Tell me a joke", { redirect: "Ask me about a trip." }), null);
});

test("a plan answer is remembered as a plan answer, also when the page wrote it", () => {
  assert.deepEqual(nextExchange(null, "متى نطلع؟", { answer: "قبل 3:45 العصر." }), { kind: "plan", question: "متى نطلع؟", answer: "قبل 3:45 العصر." });
  assert.deepEqual(nextExchange(null, "ليش هالمكان؟", { answer: null }, "اخترته لأن الجو مريح."), { kind: "plan", question: "ليش هالمكان؟", answer: "اخترته لأن الجو مريح." });
});

test("emergency guidance and an unavailable rules search leave nothing to follow up on", () => {
  assert.equal(nextExchange(null, "دايخ داخل الخيمة", { answer: "اطلع من الخيمة.", urgent: true }), null);
  assert.equal(nextExchange(null, "كم الغرامة؟", { answer: "ما أقدر أوصل للوثائق.", rules: { status: "unavailable" } }), null);
});

test("a bare follow-up keeps the subject it was about", () => {
  const current = { kind: "plan" as const, question: "كم تبعد؟", answer: "179 كم." };
  assert.equal(nextExchange(current, "ليش؟", { answer: "تقدير.", followUp: true })?.question, "كم تبعد؟");
});
