"""Step 1: turn the official documents into small, citable chunks.

    uv run python chunk.py

Reads sources.json. PDFs are downloaded into raw/ and read page by page; web pages come from the
hand-checked text snapshots in pages/. Every chunk keeps its source and page so an answer can
cite it. Output: out/chunks.jsonl (one JSON object per line).
"""

import json
import re
import unicodedata
import urllib.request
from pathlib import Path

from pypdf import PdfReader

HERE = Path(__file__).parent
MAX_CHARS = 900  # about 150 Arabic words: one rule or a short list of rules
OVERLAP_CHARS = 200  # the last line(s) of a chunk are repeated at the start of the next one
MIN_WORDS = 12  # shorter pieces are map labels, page numbers or headings with no rule in them


def clean(text: str) -> str:
    """Normalise Arabic letter shapes and spacing so the same word is always written the same way."""
    text = unicodedata.normalize("NFKC", text)  # presentation forms (ﻻ, ﺍ) -> normal letters (لا, ا)
    text = text.replace("ـ", "")  # tatweel: "التصريــــح" -> "التصريح"
    text = re.sub(r"[​-‏‪-‮]", "", text)  # invisible direction marks
    lines = [re.sub(r"[ \t]+", " ", line).strip() for line in text.splitlines()]
    return "\n".join(line for line in lines if line and not line.isdigit())


def split_long_line(line: str) -> list[str]:
    """A line longer than MAX_CHARS is cut at sentence ends, or at spaces as a last resort."""
    if len(line) <= MAX_CHARS:
        return [line]
    parts, current = [], ""
    for piece in re.split(r"(?<=[.!؟?؛:])\s+|\s+", line):
        if current and len(current) + len(piece) + 1 > MAX_CHARS:
            parts.append(current)
            current = piece
        else:
            current = f"{current} {piece}".strip()
    return parts + ([current] if current else [])


def split_into_chunks(text: str) -> list[str]:
    """Packs whole lines into chunks of up to MAX_CHARS, repeating about OVERLAP_CHARS of the end
    of each chunk at the start of the next, so a rule cut in two still appears whole somewhere."""
    lines = [part for line in text.splitlines() for part in split_long_line(line)]
    chunks: list[str] = []
    current: list[str] = []
    for line in lines:
        if current and len("\n".join(current + [line])) > MAX_CHARS:
            chunks.append("\n".join(current))
            overlap: list[str] = []
            for previous in reversed(current):
                if len("\n".join([previous] + overlap)) > OVERLAP_CHARS:
                    break
                overlap.insert(0, previous)
            current = overlap
        current.append(line)
    if current:
        chunks.append("\n".join(current))
    return [c for c in chunks if len(c.split()) >= MIN_WORDS]


def download(url: str, path: Path) -> None:
    if path.exists():
        return
    path.parent.mkdir(exist_ok=True)
    request = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (KASHTA document indexer)"})
    with urllib.request.urlopen(request, timeout=120) as response:
        path.write_bytes(response.read())
    print(f"downloaded {path.name}")


def pages_of(source: dict) -> list[tuple[int | None, str]]:
    """(page number, text) for each page of a PDF, or one (None, text) for a web page snapshot."""
    if source["type"] == "page":
        return [(None, (HERE / "pages" / f"{source['id']}.txt").read_text())]
    pdf = HERE / "raw" / f"{source['id']}.pdf"
    download(source["url"], pdf)
    return [(number, page.extract_text() or "") for number, page in enumerate(PdfReader(pdf).pages, start=1)]


def main() -> None:
    sources = json.loads((HERE / "sources.json").read_text())
    (HERE / "out").mkdir(exist_ok=True)
    total = 0
    with open(HERE / "out" / "chunks.jsonl", "w") as out:
        for source in sources:
            count = 0
            for page, text in pages_of(source):
                # Chunks never cross a page, so "page 12" in a citation is always exact.
                for n, content in enumerate(split_into_chunks(clean(text)), start=1):
                    chunk_id = f"{source['id']}:p{page}:c{n}" if page else f"{source['id']}:c{n}"
                    row = {
                        "id": chunk_id,
                        "source_id": source["id"],
                        "source_title": source["title"],
                        "source_url": source["url"],
                        "page": page,
                        "language": source["language"],
                        "content": content,
                    }
                    out.write(json.dumps(row, ensure_ascii=False) + "\n")
                    count += 1
            print(f"{source['id']}: {count} chunks")
            total += count
    print(f"total: {total} chunks -> out/chunks.jsonl")


if __name__ == "__main__":
    main()
