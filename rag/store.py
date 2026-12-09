"""Step 3: save the chunks and their vectors in Neon (Postgres + pgvector).

    uv run python store.py

Reads DATABASE_URL from the environment or ../.env.local. Creates the table and search function
from schema.sql if they are missing.
Re-running replaces the whole index, so a removed or renamed chunk never lingers.
"""

import json
import os
from pathlib import Path

import psycopg

from embed import load_env

HERE = Path(__file__).parent


def connect() -> psycopg.Connection:
    load_env()
    url = os.environ.get("DATABASE_URL")
    if not url:
        raise SystemExit("Set DATABASE_URL (the Neon connection string) in .env.local first.")
    # Neon's pooled address shares connections between clients, so skip named prepared statements.
    return psycopg.connect(url, prepare_threshold=None)


def main() -> None:
    rows = [json.loads(line) for line in open(HERE / "out" / "embedded.jsonl")]
    with connect() as conn:
        with conn.cursor() as cur:
            cur.execute((HERE / "schema.sql").read_text())
            # One transaction: the app sees the old index or the new one, never half of each.
            cur.execute("delete from rag_chunks")
            cur.executemany(
                """insert into rag_chunks (id, source_id, source_title, source_url, page, language, content, embedding)
                   values (%s, %s, %s, %s, %s, %s, %s, %s::vector)""",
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
