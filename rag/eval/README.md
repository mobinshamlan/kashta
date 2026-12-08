# RAG evaluation

Run from `rag/` with `uv run python eval/run.py`. The runner reads `eval/questions.json`, calls `POST /api/ai/interpret`, and writes timestamped JSON and Markdown reports under `eval/results/`.

Useful options:

- `--base http://localhost:3000` sets the app URL.
- `--only q01,q05` evaluates selected IDs; the overall denominator is the selected set.
- `--label baseline` records a run label.
- `--delay 4` sets the pause between requests. A 429 waits 60 seconds and retries once.
- `--questions PATH` selects a different question file.

Answerable items require `rules.status == "answered"` and at least one normalized match from every `must_include` group. Refusal items pass for a non-answered rules status, a redirect, or an explicit null unrouted answer; an unrouted non-null general answer fails because it is unsupported. Retrieval hits require an exact expected chunk ID. Citation checks compare expected source URLs and pages exactly. Citation accuracy is measured across all responses whose rules status is `answered`, including out-of-scope questions incorrectly answered.
