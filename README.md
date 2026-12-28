# KASHTA | كشتة

**Pick the best night this week, and the right place, for a Saudi desert trip.**

**Live:** https://kashtah.vercel.app

<p align="center">
  <img src="docs/screenshots/home-ar.png" alt="KASHTA home in Arabic: the next seven nights drawn as one sky over the dunes with each night's rating and temperatures, the best night's place below and a Plan your trip button" width="49%">
  <img src="docs/screenshots/home-en.png" alt="KASHTA in English, stargazing: the seven-night sky with the clearest night marked, each night's temperatures, and its place below" width="49%">
</p>

## Try it in 30 seconds

1. Open the [live site](https://kashtah.vercel.app). It starts in Arabic; tap **E** for English.
2. Look around: the seven-night sky shows each night's rating and temperatures, with the best night's place below. Tap a night, switch **Kashta** (campfire night) / **Stargazing**, or change your starting city.
3. Tap **Plan your trip**. Step 1 asks what kind of night and where you start from; tap **Next: choose the night**.
4. Keep the suggested night or tap another, then **Next: choose the place**. Pick a place on the map or in the list and tap **Next: see your plan**.
5. Your plan opens; tap **Copy trip link** to share it. Tap a finished step at the top to go back.
6. Optional: below, ask the **trip assistant**, or tap a ready camping-rules question to see its answer and source.

## What it does

- Compares the next 7 nights using real forecasts (temperature, wind, rain, cloud, dust, moonlight) and rates every night with complete data.
- Covers 62 camping sites in 9 regions from the official NCVC *Camping and Caravan Guide 2025*.
- Starts from one of 7 cities and estimates drive time (straight line × 1.3, labelled as an estimate).
- Place pages: 7-night forecast, hourly chart, permit status with its source, and a packing checklist saved on your device.
- Two activities, scored differently: a kashta favours comfort and calm wind; stargazing favours clear, dark skies.
- An optional Llama 4 Scout assistant turns a sentence into settings and explains the result. It never sets the scores.

What it does **not** do: it doesn't issue permits (it links to [Nabati](https://nabati.ncvc.gov.sa)), it doesn't measure light pollution, and the photos show the region's terrain, not the exact sites.

<p align="center">
  <img src="docs/screenshots/place-phone-ar.png" alt="A place page on a phone, in Arabic: drive time, permit status and the button to request a permit on Nabati" width="32%">
  <img src="docs/screenshots/plan-phone-en.png" alt="The planner on a phone: four steps, starting with the kind of night (kashta or stargazing) and the starting city" width="32%">
  <img src="docs/screenshots/home-phone-en.png" alt="The home screen on a phone: the seven-night sky with temperatures, the best night for stargazing and its place" width="32%">
</p>

## Camping-rules assistant (live)

The trip assistant can also answer questions about camping rules, permits, fines, fires and firewood, and safety. It answers **only from official documents** and shows the source page. When the documents don't cover a question, it says so. Every answer carries a note: it is not official advice, the December 2025 camping regulation is not included, and you should check the official source.

It is live at [kashtah.vercel.app](https://kashtah.vercel.app): the home page has three ready rules questions that show the answer and its source, and the trip assistant takes your own. Try "What's the fine for camping without a permit?" or «كم غرامة التخييم بدون تصريح؟».

<p align="center">
  <img src="docs/screenshots/rules-chat-ar.png" alt="The trip assistant answering, in Arabic, the fine for camping without a permit in forests or national parks, with a link to the NCVC fines page and a note that this is not official advice" width="80%">
</p>

**How it works (retrieval-augmented generation, no frameworks):**

1. **Documents:** 15 official sources (NCVC guides and pages, Umm Al-Qura gazette regulations, Ministry of Health) are split into 410 page-exact chunks. Code: `rag/chunk.py`.
2. **Embeddings:** each chunk becomes a 1,024-number vector with the multilingual model `bge-m3` on Cloudflare Workers AI, so Arabic questions find English text and the other way round. Code: `rag/embed.py`.
3. **Storage and search:** vectors are stored in Neon Postgres (free plan) with pgvector. One SQL function returns the closest chunks by cosine similarity (`rag/schema.sql`, `rag/store.py`, `src/lib/rag.ts`).
4. **Answering:** if even the best match is weak, the assistant says it doesn't know without calling the model. Otherwise Llama answers from the top 8 chunks only. Code: `src/lib/rules-assistant.ts`.
5. **Checks in code:** every citation must exist, and every number must appear in the cited text. A reply that fails is not shown as an answer. Code: `src/lib/rag-answer.ts`, unit-tested.

**Test results** (`rag/eval/`; questions, expected answers and source chunks were written before tuning):

| Test set | Score |
|---|---|
| 30 questions, before any tuning | 17/30 |
| Same 30, after general fixes (optimistic: fixes were found on this set) | 28/30 |
| Same 30, rerun on Neon before going live, no tuning | 28/30 |
| 10 held-out questions, written without seeing results, run once, never tuned on | **8/10** |

## How it works

- **Scores are plain code** (`src/lib/score.ts`): each forecast value maps to 0–100, weighted by activity. A dangerous condition caps the score. Missing data shows "incomplete" instead of a guess.
- **Weather:** [Open-Meteo](https://open-meteo.com) forecast and air quality (CC BY 4.0), cached for 30 minutes. **Moon and twilight:** [SunCalc](https://github.com/mourner/suncalc).
- **AI is checked before it is shown:** replies must pass a Zod schema, numbers not in the forecast are removed, and suggested places must be real candidates (`src/lib/ai-guards.ts`).

Stack: Next.js 16 · React 19 · TypeScript · Tailwind CSS 4 · Zod · Llama 4 Scout and bge-m3 (Cloudflare Workers AI) · Neon pgvector (rules index) · Python with uv (document pipeline).

## Known limits

- **Forecasts:** dust forecasts are shorter than weather forecasts, so the last nights often show as "incomplete". Drive times are straight-line estimates.
- **Permits:** permits are seasonal. Site and permit data were checked on 2026-11-02 against the 2025 guide; confirm on Nabati before you go.
- **AI quota:** the assistant runs on Cloudflare's free daily allowance. When it runs out, the assistant is unavailable until 03:00 Riyadh time (00:00 UTC); the rest of the app keeps working.
- **Rules assistant:**
  - Its checks catch invented numbers and citations, but not every invented detail in wording.
  - Similar-looking rows of a fines table can rank close together.
  - The December 2025 camping regulation and Civil Defense guidance are not in its documents.
  - Questions are routed by simple rules, so some rules questions still go to the plan assistant (one of the 10 held-out questions did).

## Run locally

```bash
npm install
cp .env.example .env.local   # optional: add CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN for the assistant
npm run dev                  # http://localhost:3000
```

Without AI keys, everything works except the assistant, which says it is not set up.

To turn on the rules assistant, add `DATABASE_URL` (a free [Neon](https://neon.com) connection string) to `.env.local`; without it the assistant still handles trips. To build the index (needs uv):

```bash
cd rag && uv run python chunk.py && uv run python spelling.py && uv run python embed.py && uv run python store.py
uv run python eval/run.py           # with the app running: scores the 30 test questions
```

Checks: `npm run lint` · `npm run typecheck` · `npm test` · `npm run build`

## Credits

Site list: NCVC Camping Guide 2025. Rules sources: NCVC, Umm Al-Qura gazette, Ministry of Health (listed in `rag/sources.json`). Weather: Open-Meteo. Photos: Wikimedia Commons, listed on [/about](https://kashtah.vercel.app/about#credits).

Built for Project 4 (Meta × Startupbootcamp × Tuwaiq Academy).
