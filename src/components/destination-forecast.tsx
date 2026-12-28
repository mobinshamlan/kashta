"use client";

import { RotateCcw } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ForecastResponse } from "@/lib/api-types";
import { callApi, type ClientErrorCode } from "@/lib/client-api";
import { formatNight } from "@/lib/i18n";
import { loadPrefs } from "@/lib/prefs-storage";
import { loadForecast, rememberForecast } from "@/lib/forecast-storage";
import { rating, scoreNight } from "@/lib/score";
import type { Experience, PlanPrefs } from "@/lib/types";
import { ChecklistPanel } from "./checklist-panel";
import { ReasonList } from "./recommendation-card";
import { nightReasons, type NightPick } from "@/lib/reasons";
import { useI18n } from "./locale-provider";
import { NightChart } from "./night-chart";
import { NightSkyTimeline } from "./night-sky-timeline";
import { ModeSwitch } from "./mode-switch";
import { RatingMeter, SevenNights, SevenNightsLoading } from "./seven-nights";
import { CoverageNotice, ErrorState, FactorBars, MoonGlyph, RATING_COLOR, Skeleton } from "./ui";

export function DestinationForecast({
  slug,
  lat,
  lon,
  initialNight,
  initialExperience,
  initialTune,
}: {
  slug: string;
  lat: number;
  lon: number;
  initialNight?: string;
  initialExperience?: Experience;
  /** Preferences carried from the homepage plan, so this page scores the same way. */
  initialTune?: Partial<PlanPrefs>;
}) {
  const { locale, dict } = useI18n();
  const [state, setState] = useState<
    { s: "loading" } | { s: "error"; code: ClientErrorCode } | { s: "ok"; data: ForecastResponse }
  >({ s: "loading" });
  const [prefs, setPrefs] = useState<PlanPrefs | null>(null);
  const [night, setNight] = useState<string | null>(initialNight ?? null);
  const [aiPacking, setAiPacking] = useState<string[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<ClientErrorCode | null>(null);
  const [showNightSky, setShowNightSky] = useState(false);

  const load = useCallback(async () => {
    setRefreshing(true);
    setRefreshError(null);
    const res = await callApi<ForecastResponse>(`/api/forecast?slug=${encodeURIComponent(slug)}`);
    if (res.ok) {
      const saved = loadForecast(slug);
      rememberForecast(res.data, saved?.prefs ?? loadPrefs());
      setState({ s: "ok", data: res.data });
    } else {
      setRefreshError(res.code);
      setState(previous => previous.s === "ok" ? previous : { s: "error", code: res.code });
    }
    setRefreshing(false);
  }, [slug]);

  useEffect(() => {
    const saved = loadForecast(slug);
    const p = initialNight && saved ? saved.prefs : loadPrefs();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPrefs({ ...p, ...initialTune, ...(initialExperience ? { experience: initialExperience } : {}) });
    if (saved) setState({ s: "ok", data: saved.data });
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, initialExperience, initialNight, slug, JSON.stringify(initialTune)]);

  const scores = useMemo(() => {
    if (state.s !== "ok" || !prefs) return [];
    return state.data.metrics.map((m) => ({
      kashta: scoreNight(slug, m, { ...prefs, experience: "kashta" }),
      stars: scoreNight(slug, m, { ...prefs, experience: "stars" }),
    }));
  }, [state, prefs, slug]);


  if (state.s === "loading" || !prefs) {
    return (
      <div aria-busy="true">
        <span className="sr-only">{dict.common.loading}</span>
        <div className="frame fc-head"><Skeleton className="h-4 w-40" /><Skeleton className="h-10 w-48 !rounded-full" /></div>
        <div className="sky-host fc-sky"><SevenNightsLoading mode={initialExperience ?? "kashta"} /></div>
        <div className="frame fc-result"><Skeleton className="h-6 w-32" /><Skeleton className="mt-3 h-4 w-64 max-w-full" /></div>
      </div>
    );
  }
  if (state.s === "error") return <div className="frame"><ErrorState code={state.code} onRetry={refreshing ? undefined : load} /></div>;

  const { data } = state;
  const valid = night && data.nights.includes(night) ? night : null;
  const bestIdx = scores.reduce(
    (best, s, i) => ((s[prefs.experience].score ?? -1) > (scores[best]?.[prefs.experience].score ?? -1) ? i : best),
    0,
  );
  const idx = valid ? data.nights.indexOf(valid) : bestIdx;
  const sel = scores[idx];
  const m = data.metrics[idx];
  const main = sel[prefs.experience];
  const stars = sel.stars;
  const nightLabel = formatNight(m.date, locale);
  const r = rating(main.score);
  // The same seven-night sky as the homepage, drawn from this place's own forecast.
  const picks: NightPick[] = data.nights.map((n, i) => {
    const s = scores[i][prefs.experience];
    // An unscored night has no pick; the sky reads a missing `best` as "unrated" (as bestPerNight does).
    return { night: n, best: (s.score === null ? undefined : s) as NightPick["best"], missing: s.score === null ? s.missing : [] };
  });
  const bestScored = scores[bestIdx]?.[prefs.experience];
  const bestNight = bestScored && bestScored.score !== null && rating(bestScored.score) !== "poor" ? data.nights[bestIdx] : null;
  const reasons = nightReasons(main, main.metrics);
  const updated = new Intl.DateTimeFormat(locale === "ar" ? "ar-SA-u-nu-latn" : "en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Riyadh" }).format(new Date(data.fetchedAt));

  return (
    <div data-mode={prefs.experience}>
      <div className="frame fc-head">
        <p className="fc-updated small" aria-live="polite">
          {dict.common.updated} <time className="num" dateTime={data.fetchedAt}>{updated}</time>
          <button type="button" className="quiet-link" onClick={load} disabled={refreshing}>
            <RotateCcw aria-hidden size={14} className={refreshing ? "animate-spin" : undefined} />
            {refreshing ? dict.detail.refreshing : dict.detail.refresh}
          </button>
        </p>
        <ModeSwitch value={prefs.experience} onChange={(x) => { setPrefs({ ...prefs, experience: x }); setAiPacking([]); }} />
      </div>
      <div className="frame">
        {refreshError && <p role="status" className="notice small mt-3">{dict.detail.refreshFailed} <span className="muted">{dict.errors[refreshError]}</span></p>}
        {initialNight && !valid && <p className="notice small mt-3">{dict.detail.nightExpired}</p>}
      </div>

      <div className="sky-host fc-sky">
        <SevenNights
          mode={prefs.experience}
          nights={picks}
          metricsFor={(n) => data.metrics[data.nights.indexOf(n)]}
          moonFor={(n) => { const x = data.metrics[data.nights.indexOf(n)]; return x ? { illumination: x.moonIllumination, waxing: x.moonWaxing } : undefined; }}
          selected={data.nights[idx]}
          bestNight={bestNight}
          onSelect={(n) => { setNight(n); setAiPacking([]); }}
          selectAll
        />
      </div>

      <div className="frame">
        {/* Why some nights have no score: one line under the sky, opened on request. */}
        <CoverageNotice nights={data.nights.filter((_, index) => scores[index][prefs.experience].assessment === "incomplete")} />
        {/* The chosen night's answer first; the numbers behind it on request. */}
        <article className="fc-result" aria-labelledby="score-heading" aria-live="polite">
          <div className="min-w-0">
            <p className="answer-kicker">
              <span id="score-heading">{prefs.experience === "stars" ? dict.detail.starsScore : dict.detail.kashtaScore}</span>
              <span>{nightLabel}</span>
            </p>
            <p className="fc-rating" data-r={r}>
              <RatingMeter value={r} />
              <span>{dict.rating[r]}</span>
              {main.score !== null && <span className="fc-score num">{main.score}<span>/100</span></span>}
            </p>
            {main.assessment === "incomplete" && (
              <p className="notice small mt-3">{dict.plan.incompleteNote} {main.missing.map((f) => dict.factor[f]).join(locale === "ar" ? "، " : ", ")}</p>
            )}
            {main.dealbreakers.length > 0 && <p className="small mt-3 text-caution">{dict.plan.dealbreakerNote}</p>}
          </div>
          {reasons.length > 0 && (
            <div className="min-w-0">
              <p className="small muted mb-2">{dict.reasons.title}</p>
              <ReasonList className="answer-reasons" reasons={reasons} />
            </div>
          )}
        </article>

        {/* Technical detail for people who want it: factor scores, hourly chart, sky times. */}
        <details className="disclosure">
          <summary>{dict.detail.forecastMore}</summary>
          <div className="disclosure-body grid gap-10 lg:grid-cols-2 lg:gap-14">
            <div className="min-w-0">
              <FactorBars factors={main.factors} dealbreakers={main.dealbreakers} />
            </div>
            <section aria-labelledby="hourly-heading" className="min-w-0">
              <h3 id="hourly-heading" className="fc-sub">{dict.detail.hourly}</h3>
              <NightChart hours={m.hours} dark />
            </section>
            <section className="fc-panel min-w-0" aria-labelledby="stars-panel-heading">
              <div className="flex items-center justify-between gap-4">
                <h3 id="stars-panel-heading" className="fc-sub !mb-0">{dict.detail.starsScore}</h3>
                <span className="small" style={{ color: RATING_COLOR[rating(stars.score)] }}>{dict.rating[rating(stars.score)]}</span>
              </div>
              <div className="mt-4 flex items-center gap-4">
                <MoonGlyph illumination={m.moonIllumination} waxing={m.moonWaxing} size={40} />
                <div>
                  <p>{dict.detail.moonLit(Math.round(m.moonIllumination * 100))}</p>
                  <p className="small muted">{dict.detail.darkHours(m.moonFreeDarkHours, m.darkHours)}</p>
                </div>
              </div>
              <dl className="small num mt-5 grid grid-cols-3 gap-3">
                <div><dt className="muted">{dict.detail.sunset}</dt><dd dir="ltr" className="text-start">{m.sunset ?? "—"}</dd></div>
                <div><dt className="muted">{dict.detail.dusk}</dt><dd dir="ltr" className="text-start">{m.duskAstro ?? "—"}</dd></div>
                <div><dt className="muted">{dict.detail.dawn}</dt><dd dir="ltr" className="text-start">{m.dawnAstro ?? "—"}</dd></div>
              </dl>
              <p className="small muted mt-4">{dict.stars.noLight}</p>
            </section>
            <section aria-labelledby="night-sky-heading" className="min-w-0">
              <h3 id="night-sky-heading" className="sr-only">{dict.detail.seeNight}</h3>
              <button
                type="button"
                className="btn-quiet"
                aria-expanded={showNightSky}
                aria-controls="night-sky-content"
                onClick={() => setShowNightSky((open) => !open)}
              >
                {showNightSky ? dict.detail.hideNight : dict.detail.seeNight}
              </button>
              {showNightSky && (
                <div id="night-sky-content">
                  <NightSkyTimeline metrics={m} lat={lat} lon={lon} />
                </div>
              )}
            </section>
          </div>
        </details>

        <section aria-labelledby="checklist-heading" className="fc-checklist">
          <h2 id="checklist-heading" className="sec-title">{dict.detail.checklist}</h2>
          <div className="mt-5">
            <ChecklistPanel
              slug={slug}
              date={m.date}
              nightLabel={nightLabel}
              experience={prefs.experience}
              groupSize={prefs.groupSize}
              metrics={m}
              aiItems={aiPacking}
            />
          </div>
        </section>
      </div>
    </div>
  );
}
