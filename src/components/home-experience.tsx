"use client";

import { ChevronLeft, ChevronRight, LoaderCircle, MapPin, Sparkles } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import type { PlanResponse } from "@/lib/api-types";
import { callApi, type ClientErrorCode } from "@/lib/client-api";
import { DRIVE_MAX_HOURS, RECOMMENDABLE, estimateDrive, getDestination } from "@/lib/destinations";
import { rating } from "@/lib/score";
import Link from "next/link";
import { formatNight, startName } from "@/lib/i18n";
import { DEFAULT_PREFS, loadPrefs, savePrefs } from "@/lib/prefs-storage";
import { bestPerNight, rankNight } from "@/lib/reasons";
import type { CityId, Experience, LatLon } from "@/lib/types";
import { sameOrigin, startOf } from "@/lib/origin";
import { DEFAULT_TUNE, tuneFromParams, tuneKey, type Tune } from "@/lib/tune";
import { HomePlaces } from "./home-places";
import { HomePlan, PlanSuggestion } from "./home-plan";
import { SaduBand } from "./sadu-band";
import { useI18n } from "./locale-provider";
import { CityPicker } from "./city-picker";
import { ModeSwitch } from "./mode-switch";
import { HomeRules } from "./home-rules";
import { PlanRail, StepKicker, nightBrief, type RailStep } from "./plan-rail";
import { NightAnswer } from "./recommendation-card";
import { SevenNights, SevenNightsLoading, WeekLegend } from "./seven-nights";
import { TripChat } from "./trip-chat";
import { ErrorState, Skeleton } from "./ui";

type Load = { s: "loading" } | { s: "error"; code: ClientErrorCode } | { s: "ok"; data: PlanResponse };
type Step = 1 | 2 | 3 | 4;
const SECTION: Record<Step, string> = { 1: "night", 2: "week", 3: "places", 4: "plan" };
/**
 * The whole MVP on one night: pick the activity and night (hero + week), the place (map + list),
 * then the plan. The rail is both progress and section navigation. `reached` is the step the
 * visitor is on: earlier steps are decided; changing one sends the later ones back to "to do".
 * One night and one place drive everything below them, so nothing can disagree.
 */
export function HomeExperience({ initialMode }: { initialMode?: Experience }) {
  const { locale, dict } = useI18n();
  const t = dict.home;
  const [mode, setMode] = useState<Experience>(initialMode ?? "kashta");
  const [loads, setLoads] = useState<Record<string, Load>>({});
  const [tune, setTune] = useState<Tune>(DEFAULT_TUNE);
  const [picked, setPicked] = useState<string | null>(null);
  const [place, setPlace] = useState<string | null>(null);
  // Activity and night are decided in the hero (defaults: the current mode and the best night), so
  // the trail starts at the place; 4 means the plan has been used.
  const [reached, setReached] = useState<Step>(3);
  const [groupSize, setGroupSize] = useState(DEFAULT_PREFS.groupSize);
  const started = useRef(new Set<string>());
  const restoring = useRef(false);
  const jumpTo = useRef<string | null>(null);
  const asked = useRef<{ night: string | null; place: string | null } | null>(null);
  const [linkNote, setLinkNote] = useState(false);
  const heroRef = useRef<HTMLElement>(null);

  // Scored by the app's own planner with these preferences; the assistant can only change inputs.
  const load = useCallback(async (experience: Experience, tuned: Tune, force = false) => {
    const key = tuneKey(experience, tuned);
    if (started.current.has(key) && !force) return;
    started.current.add(key);
    setLoads((l) => ({ ...l, [key]: { s: "loading" } }));
    const res = await callApi<PlanResponse>("/api/plan", {
      method: "POST",
      body: JSON.stringify({ ...DEFAULT_PREFS, ...tuned, experience, date: "flexible" }),
    });
    setLoads((l) => ({ ...l, [key]: res.ok ? { s: "ok", data: res.data } : { s: "error", code: res.code } }));
  }, []);

  /** Read the plan from the address: first load, reload, Back from a place page, or history. */
  const readUrl = useCallback((fallbackGroup: number, saved: { city: CityId; origin?: LatLon | null }) => {
    const sp = new URLSearchParams(window.location.search);
    const n = sp.get("night");
    const pl = sp.get("place");
    const st = Number(sp.get("step"));
    const g = Number(sp.get("group"));
    setPicked(n && /^\d{4}-\d{2}-\d{2}$/.test(n) ? n : null);
    // Remember what a link asked for, to say so if the forecast can no longer honour it.
    asked.current = st === 4 && (n || pl) ? { night: n, place: pl } : null;
    setPlace(pl && /^[a-z0-9-]+$/.test(pl) ? pl : null);
    setReached(st === 4 ? 4 : 3);
    // The address omits the default size, so "no group" means the fallback, not "keep the current".
    setGroupSize(Number.isInteger(g) && g >= 1 && g <= 40 ? g : fallbackGroup);
    // Without ?city= the visitor's own saved start applies, not Riyadh. Their saved location (never
    // in an address) also applies when the address names the city it is nearest to.
    const fromUrl = tuneFromParams(sp);
    const city = sp.get("city") ? fromUrl.city : saved.city;
    const tuned = { ...fromUrl, city, origin: saved.origin && city === saved.city ? saved.origin : null };
    setTune(tuned);
    return { restore: st === 4, tuned };
  }, []);

  useEffect(() => {
    // A ?mode= link wins for this visit; it isn't saved, so a shared link never replaces the
    // visitor's own preferences. Only their own choices are saved.
    const saved = loadPrefs();
    const start = initialMode ?? saved.experience;
    /* eslint-disable react-hooks/set-state-in-effect */
    setMode(start);
    const first = readUrl(saved.groupSize, saved);
    restoring.current = first.restore;
    // A link to a section (e.g. /destinations → /#places): go there once the forecast is in.
    const hash = window.location.hash.slice(1);
    jumpTo.current = hash === "places" || hash === "plan" || hash === "week" ? hash : null;
    /* eslint-enable react-hooks/set-state-in-effect */
    void load(start, first.tuned);
    const onPop = () => {
      const m = new URLSearchParams(window.location.search).get("mode");
      const back = readUrl(loadPrefs().groupSize, loadPrefs());
      const nextMode = m === "kashta" || m === "stars" ? m : null;
      if (nextMode) setMode(nextMode);
      void load(nextMode ?? start, back.tuned);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [initialMode, load, readUrl]);

  const state = loads[tuneKey(mode, tune)] ?? { s: "loading" };
  const data = state.s === "ok" ? state.data : null;
  const nights = data ? bestPerNight(data, startOf(tune)) : [];
  const bestNight = nights.reduce<string | null>((top, n) => {
    if (!n.best) return top;
    const current = nights.find((x) => x.night === top)?.best?.score ?? -1;
    return (n.best.score ?? -1) > current ? n.night : top;
  }, null);
  // No "Best" tag on the week when even the top night is unsuitable.
  const bestTag = bestNight && rating(nights.find((n) => n.night === bestNight)?.best?.score ?? null) !== "poor" ? bestNight : null;
  // Only a night the forecast scores counts (an old address or the helper may name another).
  const night = picked && nights.some((n) => n.night === picked && n.best) ? picked : bestNight;
  const ranked = data && night ? rankNight(data, night, startOf(tune)) : [];
  // One place for the hero, map, list and plan: the visitor's pick if it's ranked tonight, else the night's pick.
  const chosen = ranked.find((r) => r.slug === place) ?? ranked[0];
  const chosenDest = chosen ? getDestination(chosen.slug) : undefined;
  const step: Step = data && chosen ? reached : 3;
  const prefs = { ...DEFAULT_PREFS, ...tune, experience: mode, groupSize, date: "flexible" as const };
  // Settings a place page needs to score like this page, and to link back to the same plan.
  const carry = new URLSearchParams(Object.entries({
    city: tune.city !== DEFAULT_TUNE.city ? tune.city : "",
    group: groupSize !== DEFAULT_PREFS.groupSize ? String(groupSize) : "",
    drive: tune.maxDriveHours !== DEFAULT_TUNE.maxDriveHours ? String(tune.maxDriveHours) : "",
    temp: tune.tempPref !== DEFAULT_TUNE.tempPref ? tune.tempPref : "",
    wind: tune.windTolerance !== DEFAULT_TUNE.windTolerance ? tune.windTolerance : "",
    pri: tune.priorities.join(","),
    step: reached === 4 ? "4" : "",
  }).filter(([, v]) => v)).toString();
  const [explainSignal, setExplainSignal] = useState(0);
  const [openSignal, setOpenSignal] = useState(0);
  // "Ask the assistant" from the hero: wide screens bring the trail (and its chat column) into view.
  const askAssistant = () => {
    if (window.matchMedia("(min-width: 1200px)").matches) scrollTo(3);
    setOpenSignal((n) => n + 1);
  };

  // Keep the address in step with the plan. Decisions that move forward add a history entry, so
  // Back steps back through the plan; everything else replaces the current entry.
  const push = useRef(false);
  useEffect(() => {
    const url = new URL(window.location.href);
    const set = (k: string, v: string | null) => (v ? url.searchParams.set(k, v) : url.searchParams.delete(k));
    if (!data) {
      // While the new forecast loads, the address already shows the chosen activity and city;
      // nothing is removed, so a shared plan arriving on first load stays intact.
      url.searchParams.set("mode", mode);
      url.searchParams.set("city", tune.city);
      if (url.href === window.location.href) return;
      // A decision (new activity or city) gets its own history entry now, so Back still works.
      if (push.current) { push.current = false; window.history.pushState(null, "", url); }
      else window.history.replaceState(window.history.state, "", url);
      return;
    }
    set("mode", mode);
    // A used plan pins its night and place, so a bookmark or reload can't drift with the forecast.
    const used = reached === 4 && !!chosen;
    set("night", used || (picked && night === picked) ? night : null);
    set("place", used ? chosen!.slug : place && chosen?.slug === place ? place : null);
    set("step", reached === 4 ? "4" : null);
    // The city is always spelled out, so Back and reload restore it; a used plan also pins the group.
    set("city", tune.city);
    set("group", used || groupSize !== DEFAULT_PREFS.groupSize ? String(groupSize) : null);
    set("drive", tune.maxDriveHours !== DEFAULT_TUNE.maxDriveHours ? String(tune.maxDriveHours) : null);
    set("temp", tune.tempPref !== DEFAULT_TUNE.tempPref ? tune.tempPref : null);
    set("wind", tune.windTolerance !== DEFAULT_TUNE.windTolerance ? tune.windTolerance : null);
    set("pri", tune.priorities.length ? tune.priorities.join(",") : null);
    url.hash = "";
    const add = push.current;
    push.current = false;
    if (url.href === window.location.href) return;
    if (add) window.history.pushState(null, "", url);
    else window.history.replaceState(window.history.state, "", url);
  }, [data, mode, picked, night, place, chosen, reached, groupSize, tune]);

  const reduce = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const scrollTo = (s: Step) =>
    requestAnimationFrame(() => {
      const el = document.getElementById(SECTION[s]);
      el?.scrollIntoView({ behavior: reduce() ? "auto" : "smooth", block: "start" });
      el?.querySelector<HTMLElement>("[data-step-focus]")?.focus({ preventScroll: true });
    });

  // A linked plan whose night has passed or isn't scored (or whose place isn't ranked that night):
  // show the current pick, and say so instead of swapping silently.
  useEffect(() => {
    if (!data || !asked.current) return;
    const a = asked.current;
    asked.current = null;
    setLinkNote(Boolean((a.night && a.night !== night) || (a.place && chosen?.slug !== a.place)));
  }, [data, night, chosen]);

  // Restored mid-plan: once the forecast is in, return to the step the visitor was on.
  useEffect(() => {
    if (data && jumpTo.current) {
      const id = jumpTo.current;
      jumpTo.current = null;
      if (!restoring.current) {
        requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: "start" }));
        return;
      }
    }
    if (!data || !restoring.current) return;
    restoring.current = false;
    requestAnimationFrame(() => document.getElementById(SECTION[reached])?.scrollIntoView({ block: "start" }));
  }, [data, reached]);

  /* Decisions. Each one invalidates only what depends on it. */
  const chooseMode = (next: Experience) => {
    push.current = true;
    setMode(next);
    setPicked(null);
    setPlace(null);
    setReached(3);
    savePrefs({ ...loadPrefs(), experience: next });
    void load(next, tune);
  };
  /** A new night re-ranks the places; `keepPlace` (from a place's "best night") keeps that place. */
  const chooseNight = (n: string, keepPlace = false) => {
    if (n === night) return;
    push.current = true;
    setPicked(n);
    if (!keepPlace) setPlace(null);
    setReached(3);
  };
  const choosePlace = (slug: string) => {
    setPlace(slug);
    if (reached > 3) setReached(3);
  };
  const advance = (to: Step) => {
    // Only a real step forward earns a history entry.
    if (to > reached) push.current = true;
    setReached((r) => (to > r ? to : r));
    scrollTo(to);
  };
  /** A new start city changes every drive time, so the places are re-ranked from the recommended night. */
  const chooseCity = ({ city: next, origin }: { city: CityId; origin: LatLon | null }) => {
    if (next === tune.city && sameOrigin(origin, tune.origin)) return;
    push.current = true;
    const t = { ...tune, city: next, origin };
    setTune(t);
    setPicked(null);
    setPlace(null);
    setReached(3);
    savePrefs({ ...loadPrefs(), city: next, origin });
    void load(mode, t);
  };
  const changeGroup = (n: number) => {
    setGroupSize(n);
    savePrefs({ ...loadPrefs(), groupSize: n });
  };
  /** The assistant's changes, applied through the same inputs a visitor can set; the app's planner
   *  then re-ranks. Changing the activity, night or preferences clears the place, as it would by hand. */
  const applyChanges = (c: { experience?: Experience; night?: string | null; groupSize?: number; tune?: Partial<Tune> }) => {
    push.current = true;
    const m = c.experience ?? mode;
    const t: Tune = { ...tune, ...c.tune };
    const retune = tuneKey(m, t) !== tuneKey(mode, tune);
    if (m !== mode) {
      setMode(m);
      savePrefs({ ...loadPrefs(), experience: m });
    }
    if (retune) setTune(t);
    if (t.city !== tune.city || !sameOrigin(t.origin, tune.origin)) savePrefs({ ...loadPrefs(), city: t.city, origin: t.origin });
    // "night" present (even null = any night) replaces the night; otherwise keep it unless the mode changed.
    const nightGiven = "night" in c;
    if (nightGiven || retune) setPicked(nightGiven ? (c.night ?? null) : m === mode ? picked : null);
    if (nightGiven || retune) setPlace(null);
    if (c.groupSize) changeGroup(c.groupSize);
    if (nightGiven || retune) setReached(3);
    void load(m, t);
  };
  /** "Start over": the night, place, group size and tuned preferences go back to the defaults (the
   *  recommended night and its pick, 5 people), at the place step. The activity stays as the page's
   *  mode; checklist ticks, the chat and the fetched forecasts are kept. */
  const startOver = () => {
    push.current = true;
    setPicked(null);
    setPlace(null);
    // The start city is where the visitor lives, not a trip setting, so it stays.
    const reset = { ...DEFAULT_TUNE, city: tune.city, origin: tune.origin };
    setTune(reset);
    void load(mode, reset);
    changeGroup(DEFAULT_PREFS.groupSize);
    setReached(3);
    scrollTo(1);
  };

  // The header's logo light takes the activity's colour while the homepage is open.
  useEffect(() => {
    document.documentElement.dataset.mode = mode;
    return () => { delete document.documentElement.dataset.mode; };
  }, [mode]);

  const Forward = locale === "ar" ? ChevronLeft : ChevronRight;
  const railSteps: RailStep[] = [
    { n: 1, label: dict.plan.steps.activity, value: `${dict.experience[mode]} · ${tune.origin ? dict.plan.myLocation : dict.common.cities[tune.city]}`, brief: dict.experience[mode], reachable: true },
    { n: 2, label: dict.plan.steps.night, value: night ? formatNight(night, locale, { short: true }) : undefined, brief: night ? nightBrief(night, locale) : undefined, reachable: !!data },
    { n: 3, label: dict.plan.steps.place, value: chosenDest?.name[locale], reachable: !!chosen },
    { n: 4, label: dict.plan.steps.plan, reachable: !!chosen },
  ];
  const updatedAt = data?.forecastFetchedAt ? new Intl.DateTimeFormat(locale === "ar" ? "ar-SA-u-nu-latn" : "en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Riyadh",
  }).format(new Date(data.forecastFetchedAt)) : null;

  const nightIndex = night ? nights.findIndex((n) => n.night === night) : -1;
  const moonFor = (n: string) => {
    if (!data) return undefined;
    const m = Object.entries(data.metrics).find(([k]) => k.endsWith(`|${n}`))?.[1];
    return m ? { illumination: m.moonIllumination, waxing: m.moonWaxing } : undefined;
  };
  const chosenPoor = chosen ? rating(chosen.score) === "poor" : false;
  const canGoBest = chosenPoor && !!bestTag && bestTag !== night;

  return (
    <div className="home-journey" data-mode={mode} data-step={step}>
      {/* Where the visitor is in the four steps, from the first screen to the plan. */}
      <PlanRail variant="night" steps={railSteps} step={step} onStep={(n) => scrollTo(n)} label={t.journey} navigate />

      {/* 1–2 · The night: the promise and the controls, then the week as one sky of seven nights. */}
      <section ref={heroRef} id="night" className="sky-hero on-dark" aria-labelledby="hero-title">
        <div className="frame sky-top">
          <h1 id="hero-title" className="sky-title" tabIndex={-1} data-step-focus>
            {(() => {
              const [first, ...rest] = t.heroByMode[mode].h1.split("\n");
              return <><b>{first}</b>{rest.length > 0 && <span>{rest.join(" ")}</span>}</>;
            })()}
          </h1>
          <div className="sky-controls">
            <ModeSwitch value={mode} onChange={chooseMode} />
            <CityPicker value={tune.city} origin={tune.origin} onChange={chooseCity} experience={mode} maxDriveHours={tune.maxDriveHours} />
          </div>
        </div>

        <div id="week" className="sky-section" aria-labelledby="week-title">
          <div className="frame sky-head">
            <StepKicker id="week-title" n={2} label={dict.plan.steps.night} className="sky-head-title" tabIndex={-1} data-step-focus>
              <span className="sky-kicker-hint">{t.sky.tap}</span>
            </StepKicker>
            <p className="sky-head-meta">
              <span className="sky-legend">{t.sky.legend[mode]}</span>
              {updatedAt && data?.forecastFetchedAt && (
                <span>{dict.common.updated} <time className="num" dateTime={data.forecastFetchedAt}>{updatedAt}</time></span>
              )}
            </p>
          </div>
          {data ? (
            <SevenNights
              mode={mode}
              nights={nights}
              metricsFor={(n) => { const r = nights.find((x) => x.night === n)?.best; return r ? data.metrics[`${r.slug}|${n}`] : undefined; }}
              moonFor={moonFor}
              selected={night}
              bestNight={bestTag}
              onSelect={chooseNight}
            />
          ) : <SevenNightsLoading mode={mode} />}
          {data && <div className="frame"><WeekLegend className="sky-missing" nights={nights} /></div>}
        </div>
      </section>

      {/* The answer for the selected night, on the ground under the sky. */}
      <div className="ground">
        <div className="ground-answer" style={{ "--i": nightIndex } as CSSProperties} aria-live="polite" aria-busy={state.s === "loading"}>
          {nightIndex >= 0 && <span className="answer-notch" aria-hidden />}
          <div className="frame">
            {state.s === "loading" && (
              <div className="answer answer--loading" aria-hidden>
                <div className="answer-main"><Skeleton className="h-4 w-40" /><Skeleton className="mt-3 h-8 w-64 max-w-full" /><Skeleton className="mt-2 h-4 w-32" /></div>
                <div className="answer-why"><Skeleton className="h-5 w-28" /><Skeleton className="mt-3 h-4 w-56 max-w-full" /></div>
                <div className="answer-act"><Skeleton className="h-12 w-44 rounded-full" /></div>
                <p className="sr-only">{dict.common.loading}</p>
              </div>
            )}
            {state.s === "error" && <ErrorState code={state.code} onRetry={() => load(mode, tune, true)} className="answer-error" />}
            {data && chosen && night && (
              <NightAnswer
                key={`${mode}-${chosen.slug}-${chosen.date}`}
                city={tune.city}
                origin={tune.origin}
                row={chosen}
                metrics={data.metrics[`${chosen.slug}|${chosen.date}`]}
                experience={mode}
                isBest={night === bestTag}
                kicker={night === bestNight && chosen.slug === ranked[0]?.slug ? (chosenPoor ? t.noGood : t.best) : t.nightPick}
                action={canGoBest ? (
                  <button type="button" className="btn-main" onClick={() => chooseNight(bestTag!)}>
                    {t.sky.goBest}
                    <Forward aria-hidden size={18} />
                  </button>
                ) : (
                  <button type="button" className="btn-main" onClick={() => advance(3)}>
                    <MapPin aria-hidden size={17} />
                    {t.toPlaces}
                  </button>
                )}
                extra={
                  <button type="button" className="quiet-link" onClick={askAssistant}>
                    <Sparkles aria-hidden size={15} />{t.chat.ask}
                  </button>
                }
              />
            )}
            {data && !chosen && data.considered.length === 0 && (() => {
              // Nothing verified lies within the drive limit from this start (most places are around
              // Riyadh for now): offer the shortest limit that reaches one, instead of a dead end.
              const from = startOf(tune);
              const need = Math.min(DRIVE_MAX_HOURS, Math.ceil(Math.min(...RECOMMENDABLE.filter((d) => d.experiences.includes(mode)).map((d) => estimateDrive(d, from).hours)) * 2) / 2);
              return (
                <div className="answer answer--none" role="status">
                  <div className="answer-main">
                    <p className="answer-place">{t.noneNear(startName(dict, tune, { near: false }), tune.maxDriveHours)}</p>
                    <p className="answer-where">{t.noneNearBody}</p>
                  </div>
                  <div className="answer-act">
                    {need > tune.maxDriveHours && (
                      <button type="button" className="btn-main" onClick={() => applyChanges({ tune: { maxDriveHours: need } })}>{t.allowDrive(need)}</button>
                    )}
                  </div>
                </div>
              );
            })()}
            {data && !chosen && data.considered.length > 0 && (
              <div className="answer answer--none" role="status">
                <div className="answer-main">
                  <p className="answer-place">{t.noneTitle}</p>
                  <p className="answer-where">{t.noneBody}</p>
                </div>
                <div className="answer-act">
                  <button type="button" className="btn-main" onClick={() => load(mode, tune, true)}>{dict.common.retry}</button>
                  <Link href={`/plan?exp=${mode}`} className="quiet-link">{t.openPlanner}</Link>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 3–4 · The outing: a woven edge, then the trail from place to plan. The rail stays in view
          only while this part of the page is on screen. */}
      <div className="home-trail">
        <SaduBand className="home-trail-sadu" />
        <div className="home-trail-grid">
        <div className="home-trail-main min-w-0">
        <section id="places" className="home-v4-places on-night on-dark" aria-labelledby="places-title">
          <div className="frame pb-12 pt-8">
            {data && night && chosen ? (
              <HomePlaces carry={carry} city={tune.city} origin={tune.origin} mode={mode} data={data} night={night} ranked={ranked} selected={chosen.slug} onSelect={choosePlace} onPlan={() => advance(4)} />
            ) : (
              <>
                <StepKicker n={3} label={dict.plan.steps.place} />
                <h2 id="places-title" className="home-h2" tabIndex={-1} data-step-focus>{t.placesHeading}</h2>
              </>
            )}
          </div>
        </section>

        {/* 4 · The plan, at first light. Until a place is used, it shows the suggestion, clearly labelled. */}
        <section id="plan" className="home-v4-plan on-night on-dark" aria-labelledby="plan-title">
          <div className="frame pb-[clamp(2.5rem,5vw,4rem)]">
            <StepKicker n={4} label={dict.plan.steps.plan} />
            <h2 id="plan-title" className="home-h2" tabIndex={-1} data-step-focus>{t.summaryTitle}</h2>
            {linkNote && <p role="status" className="plan-note small mt-3">{t.linkChanged}</p>}
            <div className="mt-5">
              {data && chosen && step === 4 ? (
                <HomePlan carry={carry} city={tune.city} origin={tune.origin} key={`${chosen.slug}-${chosen.date}`} mode={mode} row={chosen} data={data} groupSize={groupSize} onGroupSize={changeGroup} onStartOver={startOver} onChangePlace={() => { push.current = true; setReached(3); scrollTo(3); }} onExplain={() => setExplainSignal((n) => n + 1)} />
              ) : data && chosen ? (
                <PlanSuggestion mode={mode} row={chosen} picked={!!place && place === chosen.slug && chosen.slug !== ranked[0]?.slug} onUse={() => advance(4)} onChange={() => scrollTo(3)} />
              ) : (
                <div className="plan-pending" role="status" aria-busy={state.s === "loading"}>
                  {state.s === "loading" ? (
                    <p className="small flex items-center gap-2"><LoaderCircle aria-hidden size={16} className="animate-spin" />{dict.common.loading}</p>
                  ) : <p>{state.s === "error" || data ? t.planUnavailable : t.planPending}</p>}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Camping rules, answered from the official documents through the same assistant. */}
        <HomeRules onAskMore={askAssistant} />
        </div>

        {/* The assistant stays beside every step (docked at the bottom on smaller screens). */}
        <TripChat
          mode={mode}
          prefs={prefs}
          data={data}
          dataKey={tuneKey(mode, tune)}
          perNight={nights}
          chosen={chosen}
          night={night}
          explainSignal={explainSignal}
          openSignal={openSignal}
          onApply={applyChanges}
          onUse={() => advance(4)}
          onPick={(slug, date) => { push.current = true; setPicked(date); setPlace(slug); setReached(3); }}
        />
        </div>
      </div>
    </div>
  );
}
