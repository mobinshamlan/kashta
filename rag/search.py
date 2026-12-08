"""Step 4 (inspection): show which chunks the search finds for a question, and how similar they are.

    uv run python search.py "كم غرامة التخييم بدون تصريح؟"
    uv run python search.py --k 10 "Can I use local firewood?"

Runs the same search as the app: embed the question with bge-m3, then match_rag_chunks in Postgres.
"""

import argparse
import os

import psycopg

from embed import embed, load_env
from store import LOCAL_DB


def search(question: str, k: int) -> list[tuple]:
    vector = embed([question])[0]
    with psycopg.connect(os.environ.get("DATABASE_URL", LOCAL_DB)) as conn:
        return conn.execute(
            "select id, similarity, content from match_rag_chunks(%s::extensions.vector, %s)", (str(vector), k)
        ).fetchall()


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("question")
    parser.add_argument("--k", type=int, default=6)
    args = parser.parse_args()
    load_env()
    for rank, (chunk_id, similarity, content) in enumerate(search(args.question, args.k), start=1):
        print(f"{rank}. {similarity:.3f}  {chunk_id}\n   {content[:160].replace(chr(10), ' / ')}\n")


if __name__ == "__main__":
    main()
