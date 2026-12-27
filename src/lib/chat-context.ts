export interface PreviousRulesExchange {
  question: string;
  answer: string;
  status: "answered" | "not_covered" | "unchecked";
}

/** Keep checked and non-covered rules replies available to the next follow-up. */
export function nextRulesExchange(
  current: PreviousRulesExchange | null,
  question: string,
  response: {
    answer?: string | null;
    why?: boolean;
    redirect?: string;
    rules?: { status?: "answered" | "not_covered" | "unchecked"; followUp?: boolean };
  },
): PreviousRulesExchange | null {
  if (!response.rules || !response.answer) return null;
  const previousQuestion = response.rules.followUp && current
    ? `${current.question} / ${question}`.slice(0, 600)
    : question;
  return {
    question: previousQuestion,
    answer: response.answer.slice(0, 1500),
    status: response.rules.status ?? "answered",
  };
}
