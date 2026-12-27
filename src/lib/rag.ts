import "server-only";
import { neon, NeonDbError } from "@neondatabase/serverless";
import { matchDocumentSpelling } from "./rag-spelling";

/**
 * Retrieval over official camping documents (NCVC, Civil Defense, …).
 *
 *  1. embedQuestion: turn the question into 1024 numbers with bge-m3 (Cloudflare Workers AI),
 *     the same model that embedded the document chunks, so both live in the same space.
 *  2. searchChunks: ask Neon (Postgres with pgvector) for the chunks whose vectors point the same way.
 *
 * Env: CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN (shared with Llama) and DATABASE_URL
 * (the Neon connection string). OPENROUTER_API_KEY is a backup that serves the same bge-m3 model
 * when Cloudflare's daily allocation runs out. All stay on the server.
 */

export const EMBEDDING_MODEL = "@cf/baai/bge-m3";
const TIMEOUT_MS = 15_000;

export interface Chunk {
  id: string;
  sourceId: string;
  sourceTitle: string;
  sourceUrl: string;
  page: number;
  language: "ar" | "en";
  content: string;
  /** Cosine similarity to the question: 1 = same meaning, around 0.3 = unrelated. */
  similarity: number;
}

export class RagError extends Error {
  constructor(
    public code: "ai_not_configured" | "ai_failed" | "timeout" | "ai_busy",
    message: string,
  ) {
    super(message);
  }
}

const cloudflareReady = () => Boolean(process.env.CLOUDFLARE_ACCOUNT_ID && process.env.CLOUDFLARE_API_TOKEN);

export function ragConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL && (cloudflareReady() || process.env.OPENROUTER_API_KEY));
}

async function postJson(url: string, headers: Record<string, string>, body: unknown, what: string): Promise<unknown> {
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
    if (name === "TimeoutError" || name === "AbortError") throw new RagError("timeout", `${what} timed out`);
    throw new RagError("ai_failed", `Could not reach ${what}`);
  }
  if (res.status === 429 || res.status === 402) throw new RagError("ai_busy", `${what} is over its limit`);
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    console.error(`${what} answered ${res.status}: ${text.slice(0, 300)}`);
    throw new RagError("ai_failed", `${what} answered ${res.status}`);
  }
  return res.json();
}

/** The question as a vector, from the same model that embedded the documents. */
export async function embedQuestion(text: string): Promise<number[]> {
  if (!cloudflareReady()) return embedWithOpenRouter(text);
  try {
    return await embedWithCloudflare(text);
  } catch (err) {
    if (err instanceof RagError && err.code === "ai_busy" && process.env.OPENROUTER_API_KEY) return embedWithOpenRouter(text);
    throw err;
  }
}

async function embedWithCloudflare(text: string): Promise<number[]> {
  const url = `https://api.cloudflare.com/client/v4/accounts/${process.env.CLOUDFLARE_ACCOUNT_ID}/ai/run/${EMBEDDING_MODEL}`;
  const data = (await postJson(url, { Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}` }, { text: [text] }, "the embedding model")) as {
    result?: { data?: number[][] };
  };
  return checkVector(data.result?.data?.[0]);
}

/** The same bge-m3 model through OpenRouter, so the vectors match the stored document vectors. */
async function embedWithOpenRouter(text: string): Promise<number[]> {
  const data = (await postJson(
    "https://openrouter.ai/api/v1/embeddings",
    { Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`, "X-Title": "KASHTA" },
    { model: "baai/bge-m3", input: [text] },
    "the backup embedding model",
  )) as { data?: { embedding?: number[] }[] };
  return checkVector(data.data?.[0]?.embedding);
}

function checkVector(vector: number[] | undefined): number[] {
  if (!vector || vector.length !== 1024) throw new RagError("ai_failed", "The embedding model returned no vector");
  return vector;
}

interface ChunkRow {
  id: string;
  source_id: string;
  source_title: string;
  source_url: string;
  page: number;
  language: "ar" | "en";
  content: string;
  similarity: number;
}

/** The `count` chunks closest in meaning to the question, best first (Postgres function match_rag_chunks). */
export async function searchChunks(embedding: number[], count = 6): Promise<Chunk[]> {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  let rows: ChunkRow[];
  try {
    const sql = neon(process.env.DATABASE_URL!, { fetchOptions: { cache: "no-store", signal } });
    rows = (await sql`select * from match_rag_chunks(${JSON.stringify(embedding)}::vector, ${count}::integer)`) as ChunkRow[];
  } catch (err) {
    if (signal.aborted) throw new RagError("timeout", "the document search timed out");
    // Only the database's error code is logged: a connection error's message can include the link.
    console.error(`the document search failed: ${err instanceof NeonDbError ? (err.code ?? "no code") : "bad connection string"}`);
    throw new RagError("ai_failed", "The document search failed");
  }
  return rows.map((r) => ({
    id: r.id,
    sourceId: r.source_id,
    sourceTitle: r.source_title,
    sourceUrl: r.source_url,
    page: r.page,
    language: r.language,
    content: r.content,
    similarity: r.similarity,
  }));
}

export async function retrieve(question: string, count = 6): Promise<Chunk[]> {
  if (!ragConfigured()) throw new RagError("ai_not_configured", "Document search is not configured");
  return searchChunks(await embedQuestion(matchDocumentSpelling(question)), count);
}
