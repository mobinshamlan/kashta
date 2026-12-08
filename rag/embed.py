"""Step 2: turn every chunk into a vector (a list of 1024 numbers) that captures its meaning.

    uv run python embed.py

Uses bge-m3 on Cloudflare Workers AI, the same model the app uses for questions. bge-m3 is
multilingual, so an Arabic question and an English chunk about the same rule land close together.
Reads out/chunks.jsonl, writes out/embedded.jsonl (each chunk plus its "embedding").
Needs CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN (read from the app's .env.local if not set).
"""

import json
import os
import urllib.request
from pathlib import Path

HERE = Path(__file__).parent
MODEL = "@cf/baai/bge-m3"
BATCH = 50  # chunks per request


def load_env() -> None:
    """Reads KEY=value lines from ../.env.local into the environment, without printing them."""
    env_file = HERE.parent / ".env.local"
    if not env_file.exists():
        return
    for line in env_file.read_text().splitlines():
        if "=" in line and not line.lstrip().startswith("#"):
            key, value = line.split("=", 1)
            os.environ.setdefault(key.strip(), value.strip().strip('"'))


def embed(texts: list[str]) -> list[list[float]]:
    url = f"https://api.cloudflare.com/client/v4/accounts/{os.environ['CLOUDFLARE_ACCOUNT_ID']}/ai/run/{MODEL}"
    request = urllib.request.Request(
        url,
        data=json.dumps({"text": texts}).encode(),
        headers={"Authorization": f"Bearer {os.environ['CLOUDFLARE_API_TOKEN']}", "Content-Type": "application/json"},
    )
    with urllib.request.urlopen(request, timeout=120) as response:
        vectors = json.load(response)["result"]["data"]
    assert len(vectors) == len(texts) and all(len(v) == 1024 for v in vectors)
    return vectors


def text_to_embed(chunk: dict) -> str:
    # The title tells the model what kind of text this is ("fines table", "safe camping"),
    # which a chunk of bare amounts like "500 ر.س" would not say on its own.
    return f"{chunk['source_title']}\n{chunk['content']}"


def main() -> None:
    load_env()
    chunks = [json.loads(line) for line in open(HERE / "out" / "chunks.jsonl")]
    with open(HERE / "out" / "embedded.jsonl", "w") as out:
        for start in range(0, len(chunks), BATCH):
            batch = chunks[start : start + BATCH]
            for chunk, vector in zip(batch, embed([text_to_embed(c) for c in batch])):
                out.write(json.dumps({**chunk, "embedding": vector}, ensure_ascii=False) + "\n")
            print(f"embedded {start + len(batch)}/{len(chunks)}")


if __name__ == "__main__":
    main()
