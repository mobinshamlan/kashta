import "server-only";
import { extractJson, normaliseDigits } from "./ai-guards";
import { chatLlama } from "./llm";
import { ragConfigured, RagError, retrieve } from "./rag";
import { checkRulesReply, MAX_EXCERPTS, MIN_SIMILARITY, NOT_COVERED, rulesPrompt, sourceRefs, UNAVAILABLE, UNCHECKED, type SourceRef } from "./rag-answer";
import type { Locale } from "./types";

export interface RulesAnswer {
  /** answered: checked answer with sources · not_covered: the documents don't say · unchecked: Llama's reply failed the checks ·
   *  unavailable: the documents can't be searched right now. */
  status: "answered" | "not_covered" | "unchecked" | "unavailable";
  answer: string;
  /** What the answer cites (answered) or the closest pages to read (unchecked). */
  sources: SourceRef[];
  /** The search results behind the answer, best first, so a reply can be traced back. */
  retrieved: { id: string; similarity: number }[];
}

/**
 * Retrieval-augmented answer to a camping-rules question:
 *  1. retrieve the excerpts closest in meaning to the question;
 *  2. if even the best one is far off, say the documents don't cover it (no Llama call);
 *  3. otherwise ask Llama to answer from those excerpts only, citing them;
 *  4. check the reply (real citations, no numbers that aren't in the cited text, no wider than the
 *     source) before showing it.
 * Without the documents there is no answer: a rule is never taken from the model's own knowledge.
 */
export async function answerRulesQuestion(question: string, locale: Locale, previous?: { question: string; answer: string; status?: "answered" | "not_covered" | "unchecked" } | null): Promise<RulesAnswer> {
  // A follow-up ("what if I want more?") only makes sense with the question before it, for the search too.
  const searchText = previous ? `${previous.question}\n${question}` : question;
  const unavailable: RulesAnswer = { status: "unavailable", answer: UNAVAILABLE[locale], sources: [], retrieved: [] };
  if (!ragConfigured()) return unavailable;
  let chunks;
  try {
    chunks = await retrieve(searchText, MAX_EXCERPTS).catch((err: unknown) => {
      // A dropped connection usually works the second time; a timeout or a spent limit won't.
      if (err instanceof RagError && err.code === "ai_failed") return retrieve(searchText, MAX_EXCERPTS);
      throw err;
    });
  } catch (err) {
    if (err instanceof RagError) {
      console.error(`rules search unavailable: ${err.code}`);
      return unavailable;
    }
    throw err;
  }
  const retrieved = chunks.map((c) => ({ id: c.id, similarity: Math.round(c.similarity * 1000) / 1000 }));
  // The gate looks at the best match only: is anything in the documents about this at all?
  // Which of the excerpts actually answer the question is left to Llama (and checked after).
  if (!chunks.length || chunks[0].similarity < MIN_SIMILARITY) return { status: "not_covered", answer: NOT_COVERED[locale], sources: [], retrieved };
  const excerpts = chunks;

  const reply = await chatLlama(
    [
      { role: "system", content: rulesPrompt(excerpts, locale) },
      ...(previous
        ? [
            { role: "user" as const, content: previous.question },
            { role: "assistant" as const, content: JSON.stringify({ covered: previous.status !== "not_covered" && previous.status !== "unchecked", answer: previous.answer, sources: [] }) },
          ]
        : []),
      { role: "user", content: question },
    ],
    { maxTokens: 450, temperature: 0 },
  );
  let raw: unknown = null;
  try {
    raw = extractJson(normaliseDigits(reply.content));
  } catch {
    // Falls through to "unchecked" below.
  }
  const checked = checkRulesReply(raw, excerpts, searchText, locale);
  if (checked?.covered === false) return { status: "not_covered", answer: NOT_COVERED[locale], sources: [], retrieved };
  if (!checked) return { status: "unchecked", answer: UNCHECKED[locale], sources: sourceRefs(excerpts.slice(0, 2)), retrieved };
  return { status: "answered", answer: checked.answer, sources: sourceRefs(checked.cited), retrieved };
}
