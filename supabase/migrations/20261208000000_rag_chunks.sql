-- Official camping documents, split into chunks, with one embedding per chunk.
-- The assistant searches these to answer questions about camping rules, permits, fires and safety.

create extension if not exists vector with schema extensions;

create table public.rag_chunks (
  id text primary key,                 -- "<source_id>:p<page>:c<n>", stable across re-imports
  source_id text not null,             -- e.g. "ncvc-camping-guide-2025-ar"
  source_title text not null,
  source_url text not null,
  page integer,                        -- 1-based page in the PDF; null for a web page
  language text not null check (language in ('ar', 'en')),
  content text not null,
  embedding extensions.vector(1024) not null,   -- @cf/baai/bge-m3 returns 1024 numbers
  created_at timestamptz not null default now()
);

-- No policies: only the server (service role / secret key) can read or write these rows.
alter table public.rag_chunks enable row level security;

-- With a few hundred rows an exact scan takes a few milliseconds, so there is no vector index.
-- Past ~100k rows, add one: create index on rag_chunks using hnsw (embedding vector_cosine_ops);

-- Returns the chunks closest to the question, best first.
-- `<=>` is cosine distance (0 = same direction), so similarity = 1 - distance.
create function public.match_rag_chunks(query_embedding extensions.vector(1024), match_count integer default 6)
returns table (
  id text,
  source_id text,
  source_title text,
  source_url text,
  page integer,
  language text,
  content text,
  similarity double precision
)
language sql
stable
set search_path = public, extensions
as $$
  select c.id, c.source_id, c.source_title, c.source_url, c.page, c.language, c.content,
         1 - (c.embedding <=> query_embedding) as similarity
  from rag_chunks c
  order by c.embedding <=> query_embedding
  limit least(match_count, 20);
$$;

revoke execute on function public.match_rag_chunks from public, anon, authenticated;
grant execute on function public.match_rag_chunks to service_role;
