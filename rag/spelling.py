"""Lists how the official documents spell Arabic words, so a question typed with everyday spelling
(غرامه, اشعال) can be matched to theirs (غرامة, إشعال). Run after chunk.py:

    uv run python spelling.py

Writes ../src/lib/rag-spelling.json: {"غرامه": "غرامة", ...}. Keys have ة/ى/أإآ flattened to ه/ي/ا.
Words the documents themselves spell in more than one way are left out.
"""

import json
import re
from collections import defaultdict
from pathlib import Path

HERE = Path(__file__).parent
FLATTEN = str.maketrans({"أ": "ا", "إ": "ا", "آ": "ا", "ة": "ه", "ى": "ي"})


def main() -> None:
    spellings = defaultdict(set)
    for line in open(HERE / "out" / "chunks.jsonl"):
        chunk = json.loads(line)
        if chunk["language"] == "ar":
            for word in re.findall(r"[ء-ي]{4,}", re.sub(r"[ً-ٰٟ]", "", chunk["content"])):
                spellings[word.translate(FLATTEN)].add(word)
    out = {key: min(words) for key, words in sorted(spellings.items()) if len(words) == 1 and key not in words}
    (HERE.parent / "src" / "lib" / "rag-spelling.json").write_text(json.dumps(out, ensure_ascii=False, indent=0) + "\n")
    print(f"{len(out)} spellings")


if __name__ == "__main__":
    main()
