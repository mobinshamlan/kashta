"""Step 3: save the chunks and their vectors in Supabase (Postgres + pgvector).

    uv run python store.py                      # local Supabase (supabase start)
    DATABASE_URL=postgresql://... uv run python store.py

The table and search function come from supabase/migrations/*_rag_chunks.sql.
Re-running replaces the whole index, so a removed or renamed chunk never lingers.
"""

import json
import os
from pathlib import Path

import psycopg

HERE = Path(__file__).parent
LOCAL_DB = "postgresql://postgres:postgres@127.0.0.1:54322/postgres"


def main() -> None:
    rows = [json.loads(line) for line in open(HERE / "out" / "embedded.jsonl")]
    with psycopg.connect(os.environ.get("DATABASE_URL", LOCAL_DB)) as conn:
        with conn.cursor() as cur:
            # One transaction: the app sees the old index or the new one, never half of each.
            cur.execute("delete from rag_chunks")
            cur.executemany(
                """insert into rag_chunks (id, source_id, source_title, source_url, page, language, content, embedding)
                   values (%s, %s, %s, %s, %s, %s, %s, %s::extensions.vector)""",
                [
                    (r["id"], r["source_id"], r["source_title"], r["source_url"], r["page"], r["language"], r["content"],
                     str(r["embedding"]))  # pgvector reads the text form "[0.1, 0.2, ...]"
                    for r in rows
                ],
            )
            cur.execute("select count(*), count(distinct source_id) from rag_chunks")
            chunks, sources = cur.fetchone()
    print(f"stored {chunks} chunks from {sources} sources")


if __name__ == "__main__":
    main()
