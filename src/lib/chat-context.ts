export interface PreviousExchange {
  /** What was answered: a camping rule, or something about the plan on screen. */
  kind: "rules" | "plan";
  question: string;
  answer: string;
  status?: "answered" | "not_covered" | "unchecked";
}

/**
 * The exchange sent along with the next message, so "why?" or "are you sure?" has something to be
 * about. `shown` is what the page wrote itself when the reply carried no text.
 */
export function nextExchange(
  current: PreviousExchange | null,
  question: string,
  response: {
    answer?: string | null;
    redirect?: string;
    urgent?: boolean;
    /** The reply was about the exchange before it ("why?"), so its question stays the subject. */
    followUp?: boolean;
    rules?: { status?: "answered" | "not_covered" | "unchecked" | "unavailable"; followUp?: boolean };
  },
  shown?: string,
): PreviousExchange | null {
  const answer = (response.answer || shown || "").slice(0, 1500);
  if (!answer || response.redirect || response.urgent) return null;
  if (!response.rules) return { kind: "plan", question: response.followUp && current?.kind === "plan" ? current.question : question.slice(0, 600), answer };
  // Nothing was found out about the rule, so there is nothing to follow up on.
  if (response.rules.status === "unavailable") return null;
  return {
    kind: "rules",
    question: response.rules.followUp && current?.kind === "rules" ? `${current.question} / ${question}`.slice(0, 600) : question,
    answer,
    status: response.rules.status ?? "answered",
  };
}
