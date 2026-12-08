#!/usr/bin/env python3
"""Run the KASHTA rules question set against the local chat API."""

import argparse
from datetime import datetime
import json
from pathlib import Path
import time
import unicodedata
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent


def normalize(text):
    """Normalize Arabic and number formatting for forgiving answer checks."""
    text = unicodedata.normalize("NFKC", str(text)).lower()
    arabic_digits = str.maketrans("٠١٢٣٤٥٦٧٨٩", "0123456789")
    text = text.translate(arabic_digits).replace("٬", "").replace(",", "")
    text = text.replace("ـ", "")
    return text.translate(str.maketrans({"أ": "ا", "إ": "ا", "آ": "ا", "ة": "ه", "ى": "ي"}))


def read_json(path):
    with path.open(encoding="utf-8") as file:
        return json.load(file)


def request_answer(base, question, language):
    """POST one question; retry a rate limit once after the route's 60s window."""
    url = base.rstrip("/") + "/api/ai/interpret"
    body = json.dumps({"text": question, "locale": language}).encode("utf-8")
    request = Request(url, data=body, headers={"Content-Type": "application/json"}, method="POST")
    for attempt in range(2):
        try:
            with urlopen(request, timeout=60) as response:
                raw = response.read().decode("utf-8", errors="replace")
                try:
                    payload = json.loads(raw)
                except json.JSONDecodeError:
                    payload = {"raw": raw}
                return response.status, payload
        except HTTPError as error:
            raw = error.read().decode("utf-8", errors="replace")
            try:
                payload = json.loads(raw)
            except json.JSONDecodeError:
                payload = {"raw": raw}
            if error.code == 429 and attempt == 0:
                print("Rate limited; waiting 60 seconds before one retry...", flush=True)
                time.sleep(60)
                continue
            return error.code, payload
        except (URLError, TimeoutError) as error:
            return None, {"error": {"message": str(error)}}
    return None, {"error": {"message": "rate limit retry exhausted"}}


def expected_chunk_ids(item):
    return {source.get("chunk_id") for source in item.get("sources", []) if source.get("chunk_id")}


def retrieval_info(item, response):
    rules = response.get("rules") if isinstance(response, dict) else None
    retrieved = rules.get("retrieved", []) if isinstance(rules, dict) else []
    ids = [chunk.get("id") for chunk in retrieved if isinstance(chunk, dict)]
    expected = expected_chunk_ids(item)
    rank = next((index for index, chunk_id in enumerate(ids, 1) if chunk_id in expected), None)
    return rank, retrieved


def citation_matches(item, response, source_urls):
    """Compare cited URL/page pairs with expected source_id/page pairs exactly."""
    rules = response.get("rules") if isinstance(response, dict) else None
    citations = rules.get("sources", []) if isinstance(rules, dict) else []
    expected = set()
    for source in item.get("sources", []):
        url = source_urls.get(source.get("source_id"))
        if url:
            expected.add((url, source.get("page")))
    return any((citation.get("url"), citation.get("page")) in expected
               for citation in citations if isinstance(citation, dict))


def score_one(item, status_code, response, source_urls):
    has_rules = isinstance(response, dict) and "rules" in response
    rules = response.get("rules") if has_rules else None
    rules = rules if isinstance(rules, dict) else None
    rules_status = rules.get("status") if rules else None
    answer = response.get("answer") if isinstance(response, dict) else None
    rank, retrieved = retrieval_info(item, response)
    should_answer = item["should_answer"]

    if should_answer:
        groups = item.get("must_include", [])
        clean_answer = normalize(answer or "")
        includes_all = all(any(normalize(option) in clean_answer for option in group)
                           for group in groups)
        correct = status_code == 200 and rules_status == "answered" and includes_all
    elif status_code != 200:
        correct = False
    elif has_rules:
        correct = rules_status != "answered"
    elif isinstance(response, dict) and "redirect" in response:
        correct = True
    else:
        # An unrouted reply is a refusal only when answer is explicitly null.
        # A non-null general-chat answer is unsupported, so it fails this case.
        correct = isinstance(response, dict) and "answer" in response and answer is None

    cited_ok = None
    if rules_status == "answered":
        cited_ok = citation_matches(item, response, source_urls)
    return {
        "id": item.get("id"), "language": item.get("language"),
        "should_answer": should_answer, "expected_answer": item.get("expected_answer"),
        "question": item.get("question"), "correct": bool(correct),
        "routed": has_rules, "status_code": status_code,
        "rules_status": rules_status, "retrieval_rank": rank,
        "retrieval_hit": rank is not None if should_answer else None,
        "cited_ok": cited_ok, "answer": answer,
        "cited_sources": rules.get("sources", []) if rules else [],
        "retrieved": retrieved, "response": response,
    }


def pct(numerator, denominator):
    return f"{numerator}/{denominator} ({numerator / denominator:.0%})" if denominator else "n/a (0)"


def status_label(result):
    if result["status_code"] != 200:
        return f"http_{result['status_code'] or 'error'}"
    if result["rules_status"]:
        return result["rules_status"]
    response = result["response"]
    if isinstance(response, dict) and "rules" in response:
        return "unknown"
    return "redirect" if isinstance(response, dict) and "redirect" in response else "unrouted"


def write_markdown(path, label, results):
    total = len(results)
    correct = sum(row["correct"] for row in results)
    answerable = [row for row in results if row["should_answer"]]
    refusals = [row for row in results if not row["should_answer"]]
    retrieval = [row for row in answerable if row["retrieval_hit"] is not None]
    answered = [row for row in results if row["rules_status"] == "answered"]
    lines = [f"# RAG evaluation: {label}", "", f"Evaluated: {total}", "",
             "| Metric | Score |", "|---|---:|",
             f"| Overall | {pct(correct, total)} |",
             f"| Answerable accuracy | {pct(sum(r['correct'] for r in answerable), len(answerable))} |",
             f"| Refusal accuracy | {pct(sum(r['correct'] for r in refusals), len(refusals))} |",
             f"| Retrieval hit rate (answerable) | {pct(sum(r['retrieval_hit'] for r in retrieval), len(retrieval))} |",
             f"| Citation accuracy (answered) | {pct(sum(r['cited_ok'] is True for r in answered), len(answered))} |",
             f"| Routed rate | {pct(sum(r['routed'] for r in results), total)} |", "",
             "## By language", "", "| Language | Correct |", "|---|---:|"]
    for language in ("ar", "en"):
        group = [r for r in results if r["language"] == language]
        lines.append(f"| {language} | {pct(sum(r['correct'] for r in group), len(group))} |")
    failures = [row for row in results if not row["correct"]]
    lines.extend(["", "## Failing questions", ""])
    if not failures:
        lines.append("No failures.")
    for row in failures:
        lines.extend([f"### {row['id']} ({row['language']})", "",
                      f"**Question:** {row['question']}", "",
                      f"**Expected:** {row['expected_answer']}", "",
                      f"**Actual:** {row['answer']}", "",
                      f"**Status:** {status_label(row)}", "",
                      "**Cited sources:**"])
        if row["cited_sources"]:
            lines.extend(f"- {source.get('title', source.get('url', ''))}: {source.get('url', '')} (page {source.get('page')})"
                         for source in row["cited_sources"])
        else:
            lines.append("- None")
        lines.extend(["", "**Top retrieved chunks:**"])
        top = row["retrieved"][:3]
        lines.extend(f"- `{chunk.get('id')}` — {chunk.get('similarity')}" for chunk in top)
        if not top:
            lines.append("- None")
        lines.append("")
    path.write_text("\n".join(lines), encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", default="http://localhost:3000", help="app base URL")
    parser.add_argument("--questions", type=Path, default=HERE / "questions.json")
    parser.add_argument("--only", help="comma-separated question ids, e.g. q01,q05")
    parser.add_argument("--label", default="run", help="label saved with this evaluation")
    parser.add_argument("--delay", type=float, default=4, help="seconds between requests")
    args = parser.parse_args()

    questions = read_json(args.questions)
    if args.only:
        wanted = {part.strip() for part in args.only.split(",") if part.strip()}
        questions = [item for item in questions if item.get("id") in wanted]
        missing = wanted - {item.get("id") for item in questions}
        if missing:
            parser.error("unknown question id(s): " + ", ".join(sorted(missing)))
    if not questions:
        parser.error("no questions selected")
    source_urls = {source["id"]: source["url"] for source in read_json(ROOT / "sources.json")}
    results = []
    for index, item in enumerate(questions):
        if index:
            time.sleep(max(0, args.delay))
        status_code, response = request_answer(args.base, item["question"], item["language"])
        result = score_one(item, status_code, response, source_urls)
        results.append(result)
        top = result["retrieved"][0].get("similarity") if result["retrieved"] else None
        expected = "yes" if item["should_answer"] else "no"
        print(f"{item['id']:<5} {item['language']:<4} {expected:<8} {status_label(result):<14} "
              f"{str(result['correct']):<7} {str(result['retrieval_rank']):<5} {top}")

    out_dir = HERE / "results"
    out_dir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime("%Y-%m-%d_%H%M") + "_" + "".join(c if c.isalnum() else "-" for c in args.label)
    result_path = out_dir / f"{stamp}.json"
    result_path.write_text(json.dumps({"label": args.label, "base": args.base,
                                      "timestamp": stamp, "results": results},
                                     ensure_ascii=False, indent=2), encoding="utf-8")
    write_markdown(out_dir / f"{stamp}.md", args.label, results)

    answerable = [r for r in results if r["should_answer"]]
    refusal = [r for r in results if not r["should_answer"]]
    hit_rows = [r for r in answerable if r["retrieval_hit"] is not None]
    answered = [r for r in results if r["rules_status"] == "answered"]
    print("\nSummary")
    print(f"Overall: {pct(sum(r['correct'] for r in results), len(results))}")
    print(f"Answerable accuracy: {pct(sum(r['correct'] for r in answerable), len(answerable))}")
    print(f"Refusal accuracy: {pct(sum(r['correct'] for r in refusal), len(refusal))}")
    print(f"Retrieval hit rate: {pct(sum(r['retrieval_hit'] for r in hit_rows), len(hit_rows))}")
    print(f"Citation accuracy: {pct(sum(r['cited_ok'] is True for r in answered), len(answered))}")
    print(f"Routed rate: {pct(sum(r['routed'] for r in results), len(results))}")
    for language in ("ar", "en"):
        group = [r for r in results if r["language"] == language]
        print(f"{language}: {pct(sum(r['correct'] for r in group), len(group))}")
    print(f"Saved: {result_path} and {out_dir / (stamp + '.md')}")


if __name__ == "__main__":
    main()
