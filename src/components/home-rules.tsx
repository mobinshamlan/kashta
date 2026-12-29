"use client";

import { ExternalLink, MessageCircle, RotateCcw } from "lucide-react";
import { useRef, useState } from "react";
import { callApi, type ClientErrorCode } from "@/lib/client-api";
import { sourceLink, type SourceRef } from "@/lib/rag-answer";
import { useAiStatus } from "./explain-panel";
import { useI18n } from "./locale-provider";

/** The same reply the trip chat reads from /api/ai/interpret. */
type InterpretReply = {
  answer?: string | null;
  redirect?: string;
  rules?: { sources: SourceRef[]; status?: "answered" | "not_covered" | "unchecked" };
};
type Answer =
  | { s: "loading" }
  | { s: "error"; code: ClientErrorCode }
  | { s: "ok"; text: string | null; sources: SourceRef[]; status?: "answered" | "not_covered" | "unchecked" };

/**
 * Three ready camping-rules questions in one sideways row. A tap sends the question through the
 * trip chat's own path (/api/ai/interpret: official documents, checked citations), with no plan
 * context, and shows the real answer with its sources and the "not official advice" note.
 * The answer's box appears with the first question. Answers are kept for the visit, so asking
 * again costs nothing.
 */
export function HomeRules({ onAskMore }: { onAskMore: () => void }) {
  const { locale, dict } = useI18n();
  const t = dict.home.rules;
  const ai = useAiStatus();
  const [picked, setPicked] = useState<number | null>(null);
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const latest = useRef<string | null>(null);

  const ask = async (i: number, force = false) => {
    const q = t.questions[i];
    const key = `${locale}|${q}`;
    setPicked(i);
    latest.current = key;
    if (!force && answers[key] && answers[key].s !== "error") return;
    setAnswers((a) => ({ ...a, [key]: { s: "loading" } }));
    const res = await callApi<InterpretReply>("/api/ai/interpret", {
      method: "POST",
      body: JSON.stringify({ text: q, locale, context: null, previous: null }),
    });
    const next: Answer = !res.ok
      ? { s: "error", code: res.code }
      : { s: "ok", text: res.data.answer ?? res.data.redirect ?? null, sources: res.data.rules?.sources ?? [], status: res.data.rules?.status };
    setAnswers((a) => ({ ...a, [key]: next }));
  };

  const key = picked === null ? null : `${locale}|${t.questions[picked]}`;
  const current = key ? answers[key] : undefined;
  const busy = current?.s === "loading";
  const offline = ai === false;

  return (
    <section id="rules" className="rules frame" aria-labelledby="rules-title">
      <div className="rules-grid">
        <div className="min-w-0">
          <h2 id="rules-title" className="sec-title">{t.title}</h2>
          <p className="sec-sub">{t.sub}</p>
        </div>

        <div className="min-w-0">
          <div className="chips" role="group" aria-label={t.label}>
            {t.questions.map((q, i) => (
              <button
                key={q}
                type="button"
                className="chip"
                aria-pressed={picked === i}
                disabled={offline || (busy && picked !== i)}
                onClick={() => ask(i)}
              >
                {q}
              </button>
            ))}
          </div>

          <div aria-live="polite" aria-busy={busy}>
            {offline ? (
              <div className="rules-answer"><p className="rules-empty">{dict.errors.ai_not_configured}</p></div>
            ) : picked !== null && current ? (
              <div className="rules-answer">
                <div className="rules-body" key={`${key}-${current.s}`}>
                  <p className="rules-q">{t.questions[picked]}</p>
                  {current.s === "loading" && (
                    <div className="rules-loading">
                      <p className="small">{t.loading}</p>
                      <span className="rules-line" />
                      <span className="rules-line rules-line--short" />
                    </div>
                  )}
                  {current.s === "error" && (
                    <div role="alert" className="rules-error" data-code={current.code}>
                      <p>{dict.errors[current.code] ?? dict.errors.internal}</p>
                      {current.code !== "ai_busy" && current.code !== "ai_not_configured" && (
                        <button type="button" className="quiet-link" onClick={() => ask(picked, true)}>
                          <RotateCcw aria-hidden size={15} />{dict.common.retry}
                        </button>
                      )}
                    </div>
                  )}
                  {current.s === "ok" && (
                    <>
                      <p className="rules-lead" dir="auto">{current.text ?? t.fallback}</p>
                      {current.sources.length > 0 && (
                        <div className="rules-src">
                          <p className="rules-src-label">{dict.home.chat.sources}</p>
                          <ul>
                            {current.sources.map((s) => (
                              <li key={`${s.url}|${s.page}`}>
                                <a href={sourceLink(s.url, s.page)} target="_blank" rel="noopener" dir="auto">
                                  <ExternalLink aria-hidden size={13} />
                                  <span>{s.title}{s.page ? ` · ${dict.home.chat.page(s.page)}` : ""}</span>
                                </a>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                      <p className="rules-note">{dict.home.chat.rulesNote}</p>
                    </>
                  )}
                </div>
                <button type="button" className="quiet-link rules-more" onClick={onAskMore}>
                  <MessageCircle aria-hidden size={15} />{t.askOwn}
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}
