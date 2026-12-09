import "server-only";

/**
 * Llama client. Two providers are supported, both serving Meta's Llama 4 Scout:
 *
 *  - Cloudflare Workers AI (default): free daily allocation.
 *      CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN, optional LLAMA_MODEL
 *      (default @cf/meta/llama-4-scout-17b-16e-instruct)
 *  - OpenRouter: LLAMA_PROVIDER=openrouter, OPENROUTER_API_KEY, optional LLAMA_MODEL
 *      (default meta-llama/llama-4-scout)
 *
 * Otherwise the chat goes to the first of these that is set, and moves to the next when one is
 * over its limit:
 *  1. Groq (GROQ_API_KEY, optional GROQ_MODEL): free daily limit, Llama 4 Scout. Used first so
 *     Cloudflare's allocation stays free for the rules search embeddings.
 *  2. Cloudflare (above).
 *  3. OpenRouter (OPENROUTER_API_KEY, optional OPENROUTER_MODEL): paid backup.
 *
 * Keys stay on the server. When nothing is configured the AI routes answer
 * `ai_not_configured` and the UI says so; there is no mock response.
 */

export type LlamaProvider = "groq" | "cloudflare" | "openrouter";

export class LlamaError extends Error {
  constructor(
    public code: "ai_not_configured" | "ai_failed" | "timeout" | "rate_limited",
    message: string,
  ) {
    super(message);
  }
}

interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

const TIMEOUT_MS = 30_000;

const OPENROUTER_DEFAULT_MODEL = "meta-llama/llama-4-scout";

/** The providers to try, in order, with the model each one serves. */
function providerChain(): { provider: LlamaProvider; model: string }[] {
  if (process.env.LLAMA_PROVIDER === "openrouter") {
    return process.env.OPENROUTER_API_KEY ? [{ provider: "openrouter", model: process.env.LLAMA_MODEL || OPENROUTER_DEFAULT_MODEL }] : [];
  }
  const chain: { provider: LlamaProvider; model: string }[] = [];
  if (process.env.GROQ_API_KEY) chain.push({ provider: "groq", model: process.env.GROQ_MODEL || "meta-llama/llama-4-scout-17b-16e-instruct" });
  if (process.env.CLOUDFLARE_ACCOUNT_ID && process.env.CLOUDFLARE_API_TOKEN) {
    chain.push({ provider: "cloudflare", model: process.env.LLAMA_MODEL || "@cf/meta/llama-4-scout-17b-16e-instruct" });
  }
  if (process.env.OPENROUTER_API_KEY) chain.push({ provider: "openrouter", model: process.env.OPENROUTER_MODEL || OPENROUTER_DEFAULT_MODEL });
  return chain;
}

export function llamaConfig() {
  const chain = providerChain();
  return { configured: chain.length > 0, provider: chain[0]?.provider ?? null, model: chain[0]?.model ?? null };
}

async function post(url: string, headers: Record<string, string>, body: unknown): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (err) {
    const name = err instanceof Error ? err.name : "";
    if (name === "TimeoutError" || name === "AbortError") throw new LlamaError("timeout", "Llama timed out");
    throw new LlamaError("ai_failed", "Could not reach the Llama provider");
  }
  if (res.status === 429) throw new LlamaError("rate_limited", "Llama provider rate limit reached");
  if (res.status === 402) throw new LlamaError("rate_limited", "Llama provider credit used up");
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    console.error(`Llama provider answered ${res.status}: ${text.slice(0, 500)}`);
    throw new LlamaError("ai_failed", `Llama provider answered ${res.status}`);
  }
  try {
    return await res.json();
  } catch {
    throw new LlamaError("ai_failed", "Llama provider returned invalid JSON");
  }
}

/** Sends a chat to Llama and returns the raw text (or object, for JSON-mode providers) it produced. */
export async function chatLlama(
  messages: ChatMessage[],
  opts: { maxTokens?: number; temperature?: number } = {},
): Promise<{ content: string; model: string; provider: LlamaProvider }> {
  const chain = providerChain();
  if (!chain.length) throw new LlamaError("ai_not_configured", "No Llama provider is configured");
  const maxTokens = opts.maxTokens ?? 900;
  const temperature = opts.temperature ?? 0.2;

  let lastError: unknown;
  for (const { provider, model } of chain) {
    try {
      if (provider === "cloudflare") return await chatCloudflare(model, messages, maxTokens, temperature);
      return await chatOpenAiCompatible(provider, model, messages, maxTokens, temperature);
    } catch (err) {
      // Over its limit or too slow: the next provider keeps the assistant answering.
      if (err instanceof LlamaError && (err.code === "rate_limited" || err.code === "timeout")) {
        lastError = err;
        continue;
      }
      throw err;
    }
  }
  throw lastError;
}

async function chatOpenAiCompatible(provider: "groq" | "openrouter", model: string, messages: ChatMessage[], maxTokens: number, temperature: number) {
  const url =
    provider === "groq"
      ? "https://api.groq.com/openai/v1/chat/completions"
      : // Any OpenAI-compatible host serving Llama works (LLAMA_BASE_URL); defaults to OpenRouter.
        `${process.env.LLAMA_BASE_URL || "https://openrouter.ai/api/v1"}/chat/completions`;
  const key = provider === "groq" ? process.env.GROQ_API_KEY : process.env.OPENROUTER_API_KEY;
  const data = (await post(url, { Authorization: `Bearer ${key}`, ...(provider === "openrouter" ? { "X-Title": "KASHTA" } : {}) }, { model, messages, max_tokens: maxTokens, temperature })) as {
    choices?: { message?: { content?: string } }[];
  };
  const content = data.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim()) throw new LlamaError("ai_failed", "Empty Llama response");
  return { content, model, provider };
}

async function chatCloudflare(model: string, messages: ChatMessage[], maxTokens: number, temperature: number) {
  const url = `https://api.cloudflare.com/client/v4/accounts/${process.env.CLOUDFLARE_ACCOUNT_ID}/ai/run/${model}`;
  const data = (await post(
    url,
    { Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}` },
    { messages, max_tokens: maxTokens, temperature },
  )) as { success?: boolean; result?: { response?: unknown } };
  const response = data.result?.response;
  if (data.success === false || response === undefined || response === null) {
    throw new LlamaError("ai_failed", "Empty Llama response");
  }
  const content = typeof response === "string" ? response : JSON.stringify(response);
  return { content, model, provider: "cloudflare" as const };
}
