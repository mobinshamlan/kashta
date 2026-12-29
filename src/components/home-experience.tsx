"use client";

import { ChevronLeft, ChevronRight, LoaderCircle, MapPin } from "lucide-react";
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
import { HOME_GO, HOME_VIEW, type HomeView } from "@/lib/home-nav";
import { HomeMap } from "./home-map";
import { HomePlaces } from "./home-places";
import { HomePlan } from "./home-plan";
import { SaduBand } from "./sadu-band";
import { useI18n } from "./locale-provider";
import { CityPicker } from "./city-picker";
import { ActivityCards, ModeSwitch } from "./mode-switch";
import { HomeRules } from "./home-rules";
import { NightScene } from "./night-scene";
import { PlanRail, nightBrief, type RailStep } from "./plan-rail";
import { NightAnswer } from "./recommendation-card";
import { SevenNights, SevenNightsLoading, WeekLegend } from "./seven-nights";
import { SavedTrips } from "./saved-trips";
import { TripChat } from "./trip-chat";
import { ErrorState, Skeleton } from "./ui";

type Load = { s: "loading" } | { s: "error"; code: ClientErrorCode } | { s: "ok"; data: PlanResponse };
type Step = 1 | 2 | 3 | 4;
/** 0 is the landing; 1–4 are the plan's steps. */
type View = HomeView;
const isStep = (n: number): n is Step => n === 1 || n === 2 || n === 3 || n === 4;

/**
 * The homepage: first a landing that says what KASHTA does (one question under a wide sky, the four
 * steps in a line, then the seven-night sky and the best night's answer, with the activity and city
 * to play with), then, on "Plan your trip", four steps one at a time: the
 * activity and start city, the night, the place (map and list), then the plan. `view` is what is on
 * screen (0 = landing); `reached` is the furthest step opened, so every step before it is
 * finished. Exploring the landing finishes nothing: its choices only become the steps' defaults.
 * A step is finished only by its Next button (or a link or the assistant that decides it);
 * changing an earlier choice sends the later steps back to "to do". One night and one place drive
 * everything, so nothing can disagree. The rules assistant and the trip chat sit below, apart.
 */
export function HomeExperience({ initialMode }: { initialMode?: Experience }) {
  const { locale, dict } = useI18n();
  const t = dict.home;
  const [mode, setMode] = useState<Experience>(initialMode ?? "kashta");
  const [loads, setLoads] = useState<Record<string, Load>>({});
  const [tune, setTune] = useState<Tune>(DEFAULT_TUNE);
  const [picked, setPicked] = useState<string | null>(null);
  const [place, setPlace] = useState<string | null>(null);
  const [view, setView] = useState<View>(0);
  const [reached, setReached] = useState<Step>(1);
  const [groupSize, setGroupSize] = useState(DEFAULT_PREFS.groupSize);
  // The address is read once on arrival; until then the page must not write its defaults over it.
  const [ready, setReady] = useState(false);
  // Bumped when a step is opened by the visitor: its heading comes into view and takes focus.
  const [focusTick, setFocusTick] = useState(0);
  const started = useRef(new Set<string>());
  const asked = useRef<{ night: string | null; place: string | null } | null>(null);
  const [linkNote, setLinkNote] = useState(false);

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
    const g = Number(sp.get("group"));
    const night = n && /^\d{4}-\d{2}-\d{2}$/.test(n) ? n : null;
    const slug = pl && /^[a-z0-9-]+$/.test(pl) ? pl : null;
    // The step on screen. Older links have no step: a place or a #places link opens the places, a
    // night opens the night, anything else starts at the first step.
    const st = Number(sp.get("step"));
    const hash = window.location.hash.slice(1);
    const view: View = isStep(st) ? st : slug || hash === "places" ? 3 : night || hash === "week" ? 2 : 0;
    setPicked(night);
    // Remember what a link asked for, to say so if the forecast can no longer honour it.
    asked.current = view === 4 && (n || pl) ? { night: n, place: pl } : null;
    setPlace(slug);
    setView(view);
    // The address omits the default size, so "no group" means the fallback, not "keep the current".
    setGroupSize(Number.isInteger(g) && g >= 1 && g <= 40 ? g : fallbackGroup);
    // Without ?city= the visitor's own saved start applies, not Riyadh. Their saved location (never
    // in an address) also applies when the address names the city it is nearest to.
    const fromUrl = tuneFromParams(sp);
    const city = sp.get("city") ? fromUrl.city : saved.city;
    const tuned = { ...fromUrl, city, origin: saved.origin && city === saved.city ? saved.origin : null };
    setTune(tuned);
    return { view, tuned };
  }, []);

  useEffect(() => {
    // A ?mode= link wins for this visit; it isn't saved, so a shared link never replaces the
    // visitor's own preferences. Only their own choices are saved.
    const saved = loadPrefs();
    const start = initialMode ?? saved.experience;
    /* eslint-disable react-hooks/set-state-in-effect */
    setMode(start);
    const first = readUrl(saved.groupSize, saved);
    // A link that opens on a later step has finished the steps before it.
    setReached(first.view === 0 ? 1 : first.view);
    setReady(true);
    /* eslint-enable react-hooks/set-state-in-effect */
    // The forecast loads now, whatever the step, so the night step opens at once.
    void load(start, first.tuned);
    const onPop = () => {
      const m = new URLSearchParams(window.location.search).get("mode");
      const back = readUrl(loadPrefs().groupSize, loadPrefs());
      const nextMode = m === "kashta" || m === "stars" ? m : null;
      if (nextMode) setMode(nextMode);
      // Back keeps what was finished; an entry further on (Forward) brings its steps back.
      setReached((r) => (back.view > r ? (back.view as Step) : r));
      setFocusTick((n) => n + 1);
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
  // One place for the answer, map, list and plan: the visitor's pick if it's ranked tonight, else the night's pick.
  const chosen = ranked.find((r) => r.slug === place) ?? ranked[0];
  const chosenDest = chosen ? getDestination(chosen.slug) : undefined;
  const prefs = { ...DEFAULT_PREFS, ...tune, experience: mode, groupSize, date: "flexible" as const };
  // Settings a place page needs to score like this page, and to link back to the same plan.
  const carry = new URLSearchParams(Object.entries({
    city: tune.city !== DEFAULT_TUNE.city ? tune.city : "",
    group: groupSize !== DEFAULT_PREFS.groupSize ? String(groupSize) : "",
    drive: tune.maxDriveHours !== DEFAULT_TUNE.maxDriveHours ? String(tune.maxDriveHours) : "",
    temp: tune.tempPref !== DEFAULT_TUNE.tempPref ? tune.tempPref : "",
    wind: tune.windTolerance !== DEFAULT_TUNE.windTolerance ? tune.windTolerance : "",
    pri: tune.priorities.join(","),
    step: view === 4 ? "4" : "",
  }).filter(([, v]) => v)).toString();
  const [explainSignal, setExplainSignal] = useState(0);
  const [openSignal, setOpenSignal] = useState(0);
  const reduce = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  // Keep the address in step with the plan. Decisions and steps that move on add a history entry,
  // so Back steps back through the plan; everything else replaces the current entry.
  const push = useRef(false);
  useEffect(() => {
    if (!ready) return;
    const url = new URL(window.location.href);
    const set = (k: string, v: string | null) => (v ? url.searchParams.set(k, v) : url.searchParams.delete(k));
    // The landing has no step; the plan's steps always say which one is open.
    set("step", view > 0 ? String(view) : null);
    if (!data) {
      // While the new forecast loads, the address already shows the step, activity and city;
      // nothing else is removed, so a shared plan arriving on first load stays intact.
      url.searchParams.set("mode", mode);
      url.searchParams.set("city", tune.city);
    } else {
      set("mode", mode);
      // A used plan pins its night and place, so a bookmark or reload can't drift with the forecast.
      const used = view === 4 && !!chosen;
      // The night and place join the address once their step is open: the landing and the first
      // step only explore, so a reload there never jumps ahead.
      const later = view >= 2;
      set("night", later && (used || (picked && night === picked)) ? night : null);
      set("place", !later ? null : used ? chosen!.slug : place && chosen?.slug === place ? place : null);
      // The city is always spelled out, so Back and reload restore it; a used plan also pins the group.
      set("city", tune.city);
      set("group", used || groupSize !== DEFAULT_PREFS.groupSize ? String(groupSize) : null);
      set("drive", tune.maxDriveHours !== DEFAULT_TUNE.maxDriveHours ? String(tune.maxDriveHours) : null);
      set("temp", tune.tempPref !== DEFAULT_TUNE.tempPref ? tune.tempPref : null);
      set("wind", tune.windTolerance !== DEFAULT_TUNE.windTolerance ? tune.windTolerance : null);
      set("pri", tune.priorities.length ? tune.priorities.join(",") : null);
    }
    url.hash = "";
    const add = push.current;
    push.current = false;
    if (url.href === window.location.href) return;
    if (add) window.history.pushState(null, "", url);
    else window.history.replaceState(window.history.state, "", url);
  }, [ready, data, mode, picked, night, place, chosen, view, groupSize, tune]);

  // A step opened by the visitor: the step comes into view under the rail and its heading takes focus.
  const flowRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!focusTick) return;
    const raf = requestAnimationFrame(() => {
      const flow = flowRef.current;
      if (!flow) return;
      if (flow.getBoundingClientRect().top < 0) flow.scrollIntoView({ behavior: reduce() ? "auto" : "smooth", block: "start" });
      flow.querySelector<HTMLElement>("[data-step-focus]")?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(raf);
  }, [focusTick]);

  // A linked plan whose night has passed or isn't scored (or whose place isn't ranked that night):
  // show the current pick, and say so instead of swapping silently.
  useEffect(() => {
    if (!data || !asked.current) return;
    const a = asked.current;
    asked.current = null;
    setLinkNote(Boolean((a.night && a.night !== night) || (a.place && chosen?.slug !== a.place)));
  }, [data, night, chosen]);

  /** Open a step. Going forward finishes the steps before it; each move is a history entry. */
  const goTo = (to: Step, focus = true) => {
    push.current = true;
    setView(to);
    setReached((r) => (to > r ? to : r));
    if (focus) setFocusTick((n) => n + 1);
  };
  /** "Plan your trip" (or the header's Plan link): the steps start, nothing finished yet. What was
   *  explored on the landing (activity, city, night) stays as each step's default. */
  const startPlan = () => {
    setReached(1);
    goTo(1);
  };
  /** A saved trip opens as its own link would, in place: the plan, with a fresh forecast. */
  const openTrip = (query: string) => {
    window.history.pushState(null, "", `/?${query}`);
    const saved = loadPrefs();
    const { view: to, tuned } = readUrl(saved.groupSize, saved);
    const m = new URLSearchParams(query).get("mode") === "stars" ? "stars" : "kashta";
    setMode(m);
    if (to > 0) setReached(to as Step);
    setFocusTick((n) => n + 1);
    void load(m, tuned);
  };
  /** Back to the landing; the choices stay, the steps start again next time. */
  const toLanding = () => {
    push.current = true;
    setView(0);
    setReached(1);
    setFocusTick((n) => n + 1);
  };
  // The header and footer links ("Nights", "Plan", the logo) switch views in place on this page.
  const navRef = useRef({ startPlan, toLanding });
  useEffect(() => { navRef.current = { startPlan, toLanding }; });
  useEffect(() => {
    const onGo = (e: Event) => ((e as CustomEvent<HomeView>).detail === 0 ? navRef.current.toLanding() : navRef.current.startPlan());
    window.addEventListener(HOME_GO, onGo);
    return () => window.removeEventListener(HOME_GO, onGo);
  }, []);
  // Tell the header which view is open, so "Nights" or "Plan" is marked.
  useEffect(() => {
    window.dispatchEvent(new CustomEvent<HomeView>(HOME_VIEW, { detail: view }));
  }, [view]);
  useEffect(() => () => { window.dispatchEvent(new CustomEvent<HomeView>(HOME_VIEW, { detail: 0 })); }, []);

  /** Next on the night step: the night on screen becomes the visitor's night, pinned in the address. */
  const nightDone = () => {
    if (night) setPicked(night);
    goTo(3);
  };
  /** Next on the place step: the place on screen becomes the plan's place. */
  const placeDone = () => {
    if (chosen) setPlace(chosen.slug);
    goTo(4);
  };

  /* Decisions. Each one sends the steps after it back to "to do". */
  const chooseMode = (next: Experience) => {
    push.current = true;
    setMode(next);
    setPicked(null);
    setPlace(null);
    setReached(1);
    savePrefs({ ...loadPrefs(), experience: next });
    void load(next, tune);
  };
  /** A new night re-ranks the places. */
  const chooseNight = (n: string) => {
    if (n === night) return;
    push.current = true;
    setPicked(n);
    setPlace(null);
    setReached((r) => (r > 2 ? 2 : r));
  };
  const choosePlace = (slug: string) => {
    setPlace(slug);
    setReached((r) => (r > 3 ? 3 : r));
  };
  /** A new start city changes every drive time, so the night and place are chosen again. */
  const chooseCity = ({ city: next, origin }: { city: CityId; origin: LatLon | null }) => {
    if (next === tune.city && sameOrigin(origin, tune.origin)) return;
    push.current = true;
    const t = { ...tune, city: next, origin };
    setTune(t);
    setPicked(null);
    setPlace(null);
    setReached(1);
    savePrefs({ ...loadPrefs(), city: next, origin });
    void load(mode, t);
  };
  const changeGroup = (n: number) => {
    setGroupSize(n);
    savePrefs({ ...loadPrefs(), groupSize: n });
  };
  /** The assistant's changes, applied through the same inputs a visitor can set; the app's planner
   *  then re-ranks. What the visitor asked for counts as decided: naming the activity or the city
   *  finishes the first step (the night step opens), naming a night finishes the first two (the
   *  places open). Other preferences only re-rank, so a step after the night goes back to the
   *  night. Focus stays in the chat. */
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
    const startSet = !!c.experience || (!!c.tune && ("city" in c.tune || "origin" in c.tune));
    // On the landing the visitor is still exploring: the chat's changes show there, and no step opens.
    let to: View = view;
    if (view > 0) {
      if (nightGiven && c.night) to = 3;
      else if (nightGiven || startSet) to = 2;
      else if (retune) to = view > 2 ? 2 : view;
    }
    if (view > 0 && to > 0 && (nightGiven || retune)) {
      setView(to);
      setReached(to as Step);
    }
    void load(m, t);
  };
  /** "Start over": back to the first step, with the night, place, group size and tuned preferences
   *  at their defaults. The activity and start city stay; checklist ticks, the chat and the fetched
   *  forecasts are kept. */
  const startOver = () => {
    setPicked(null);
    setPlace(null);
    // The start city is where the visitor lives, not a trip setting, so it stays.
    const reset = { ...DEFAULT_TUNE, city: tune.city, origin: tune.origin };
    setTune(reset);
    void load(mode, reset);
    changeGroup(DEFAULT_PREFS.groupSize);
    setReached(1);
    goTo(1);
  };

  // The header's logo light takes the activity's colour while the homepage is open.
  useEffect(() => {
    document.documentElement.dataset.mode = mode;
    return () => { delete document.documentElement.dataset.mode; };
  }, [mode]);

  const Forward = locale === "ar" ? ChevronLeft : ChevronRight;
  const Backward = locale === "ar" ? ChevronRight : ChevronLeft;
  const railSteps: RailStep[] = [
    { n: 1, label: dict.plan.steps.activity, value: `${dict.experience[mode]} · ${tune.origin ? dict.plan.myLocation : dict.common.cities[tune.city]}`, brief: dict.experience[mode], reachable: true },
    { n: 2, label: dict.plan.steps.night, value: night ? formatNight(night, locale, { short: true }) : undefined, brief: night ? nightBrief(night, locale) : undefined, reachable: reached >= 2 },
    { n: 3, label: dict.plan.steps.place, value: chosenDest?.name[locale], reachable: reached >= 3 },
    { n: 4, label: dict.plan.steps.plan, reachable: reached >= 4 },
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
  const back = (to: Step) => (
    <button type="button" className="step-back" onClick={() => goTo(to)}>
      <Backward aria-hidden size={16} />{t.stepBack}
    </button>
  );
  /** Nothing to plan from this start (or no complete forecast): say why, and offer the one fix. */
  const noPlaces = data && !chosen ? (data.considered.length === 0 ? (() => {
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
          {view > 0 && back(1)}
        </div>
      </div>
    );
  })() : (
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
  )) : null;
  /** Steps 3 and 4 while the forecast loads or fails. */
  const pending = (
    <div className="plan-pending mt-5" role="status" aria-busy={state.s === "loading"}>
      {state.s === "loading" ? (
        <p className="small flex items-center gap-2"><LoaderCircle aria-hidden size={16} className="animate-spin" />{dict.common.loading}</p>
      ) : state.s === "error" ? (
        <ErrorState code={state.code} onRetry={() => load(mode, tune, true)} className="answer-error" />
      ) : <p>{t.planUnavailable}</p>}
    </div>
  );

  return (
    <div className="home-journey" data-mode={mode} data-view={view}>
      {/* Where the visitor is in the four steps, once planning starts. Finished steps open again with a tap. */}
      {view > 0 && <PlanRail variant="night" steps={railSteps} step={view as Step} reached={reached} onStep={(n) => goTo(n)} label={t.journey} navigate />}

      {/* The landing, or one step at a time. */}
      <div className="home-body">
        <div className="home-main">
          <div ref={flowRef} id="flow" className="flow">
            {view === 1 && (
              <section key="step-1" id="activity" className="step-one flow-in on-dark" aria-labelledby="hero-title">
                <div className="frame">
                  <div className="step-one-col">
                    <h1 id="hero-title" className="step-one-q" tabIndex={-1} data-step-focus>{t.question}</h1>
                    <ActivityCards value={mode} onChange={chooseMode} labelledBy="hero-title" />
                    <CityPicker value={tune.city} origin={tune.origin} onChange={chooseCity} experience={mode} maxDriveHours={tune.maxDriveHours} className="flow-city" />
                    <div className="flow-act">
                      <button type="button" className="btn-main" onClick={() => goTo(2)}>
                        {t.toNight}
                        <Forward aria-hidden size={18} />
                      </button>
                    </div>
                  </div>
                </div>
              </section>
            )}

            {view === 0 && (
              <>
                {/* The idea first: one question under a wide sky, and one way in. */}
                <section key="lead" className="lead on-dark" aria-labelledby="hero-title">
                  <NightScene mode="stars" className="lead-scene" />
                  <div className="frame lead-copy">
                    <h1 id="hero-title" className="lead-q" tabIndex={-1} data-step-focus>{t.intro[mode].q}</h1>
                    <p className="lead-sub">{t.intro[mode].sub}</p>
                    <div className="lead-act">
                      <button type="button" className="btn-main" onClick={startPlan}>
                        {t.planTrip}
                        <Forward aria-hidden size={18} />
                      </button>
                      <button type="button" className="quiet-link" onClick={() => document.getElementById("night")?.scrollIntoView({ behavior: reduce() ? "auto" : "smooth", block: "start" })}>
                        {t.seeWeek}
                      </button>
                    </div>
                    <SavedTrips onOpen={openTrip} />
                  </div>
                </section>

                {/* The same four steps the plan walks through, in one line. */}
                <section className="lead-steps" aria-labelledby="steps-title">
                  <div className="frame">
                    <h2 id="steps-title" className="lead-h2">{t.fourSteps}</h2>
                    <ol className="lead-steps-list">
                      {(["activity", "night", "place", "plan"] as const).map((k, i) => (
                        <li key={k}>
                          <span className="num" aria-hidden>{i + 1}</span>
                          <span className="lead-step-name">{dict.plan.steps[k]}</span>
                        </li>
                      ))}
                    </ol>
                  </div>
                </section>

                {/* Every place on the land at night; the dots carry this week's scores. */}
                <section className="lead-map on-dark" aria-labelledby="map-title">
                  <div className="frame">
                    <h2 id="map-title" className="lead-h2">{t.landMap.title}</h2>
                    <HomeMap mode={mode} data={data} pick={ranked[0]?.slug} city={tune.city} origin={tune.origin} maxDriveHours={tune.maxDriveHours} carry={carry} />
                  </div>
                </section>
              </>
            )}

            {(view === 0 || view === 2) && (
              <section id="night" className="sky-hero on-dark" data-view={view} aria-labelledby="week-title">
                {view === 0 ? (
                  <div key="head-0" className="frame sky-top">
                    <h2 id="week-title" className="lead-h2">{t.weekTitle}</h2>
                    <div className="sky-controls">
                      <ModeSwitch value={mode} onChange={chooseMode} />
                      <CityPicker value={tune.city} origin={tune.origin} onChange={chooseCity} experience={mode} maxDriveHours={tune.maxDriveHours} />
                    </div>
                  </div>
                ) : (
                  <div key="head-2" className="frame sky-head flow-in">
                    <h2 id="week-title" className="home-h2 min-w-0" tabIndex={-1} data-step-focus>{t.nightStep}</h2>
                    <p className="sky-head-meta">
                      <span className="sky-legend">{t.sky.legend[mode]}</span>
                      {updatedAt && data?.forecastFetchedAt && (
                        <span>{dict.common.updated} <time className="num" dateTime={data.forecastFetchedAt}>{updatedAt}</time></span>
                      )}
                    </p>
                  </div>
                )}

                {/* The week as one sky of seven nights. On the night step it lights up as it opens. */}
                <div id="week" className={`sky-section ${view === 2 ? "sky-wake" : ""}`}>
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
                  {data && view === 2 && <div className="frame"><WeekLegend className="sky-missing" nights={nights} /></div>}
                </div>

                {/* The answer for the selected night, on the ground under the sky. */}
                <div key={`foot-${view}`} className="ground flow-in">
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
                      {state.s === "error" && (
                        <>
                          <ErrorState code={state.code} onRetry={() => load(mode, tune, true)} className="answer-error" />
                          {view === 2 && <div className="flow-act">{back(1)}</div>}
                        </>
                      )}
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
                          action={view === 0 ? (
                            <button type="button" className="btn-main" onClick={startPlan}>
                              {t.planTrip}
                              <Forward aria-hidden size={18} />
                            </button>
                          ) : canGoBest ? (
                            <button type="button" className="btn-main" onClick={() => chooseNight(bestTag!)}>
                              {t.sky.goBest}
                              <Forward aria-hidden size={18} />
                            </button>
                          ) : (
                            <button type="button" className="btn-main" onClick={nightDone}>
                              <MapPin aria-hidden size={17} />
                              {t.toPlaces}
                            </button>
                          )}
                          extra={view === 2 && <>
                            {canGoBest && <button type="button" className="quiet-link" onClick={nightDone}>{t.toPlaces}</button>}
                            {back(1)}
                          </>}
                        />
                      )}
                      {noPlaces}
                    </div>
                  </div>
                </div>
              </section>
            )}

            {view === 3 && (
              <section key="step-3" id="places" className="home-v4-places flow-step flow-in on-night on-dark" aria-labelledby="places-title">
                <div className="frame">
                  {data && night && chosen ? (
                    <HomePlaces carry={carry} city={tune.city} origin={tune.origin} mode={mode} data={data} night={night} ranked={ranked} selected={chosen.slug} onSelect={choosePlace} onPlan={placeDone} />
                  ) : (
                    <>
                      <h2 id="places-title" className="home-h2" tabIndex={-1} data-step-focus>{t.placesHeading}</h2>
                      {noPlaces ?? pending}
                    </>
                  )}
                  <div className="flow-act flow-act--end">{back(2)}</div>
                </div>
              </section>
            )}

            {view === 4 && (
              <section key="step-4" id="plan" className="home-v4-plan flow-step flow-in on-night on-dark" aria-labelledby="plan-title">
                <div className="frame">
                  <h2 id="plan-title" className="home-h2" tabIndex={-1} data-step-focus>{t.summaryTitle}</h2>
                  {linkNote && <p role="status" className="plan-note small mt-3">{t.linkChanged}</p>}
                  <div className="mt-5">
                    {data && chosen ? (
                      <HomePlan carry={carry} city={tune.city} origin={tune.origin} key={`${chosen.slug}-${chosen.date}`} mode={mode} row={chosen} data={data} groupSize={groupSize} onGroupSize={changeGroup} onStartOver={startOver} onExplain={() => setExplainSignal((n) => n + 1)} />
                    ) : (noPlaces ?? pending)}
                  </div>
                  <div className="flow-act flow-act--end">{back(3)}</div>
                </div>
              </section>
            )}
          </div>

          {/* Apart from the steps: camping rules, the same on every step. */}
          <section id="help" className="home-help" aria-label={t.helpTitle}>
            <SaduBand className="home-trail-sadu" />
            <HomeRules onAskMore={() => setOpenSignal((n) => n + 1)} />
          </section>
        </div>

        {/* The trip assistant: one button away on every step, and beside the plan once open. */}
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
          onUse={placeDone}
          onPick={(slug, date) => {
            push.current = true;
            setPicked(date);
            setPlace(slug);
            // On the landing it just shows that night and place; inside the steps the places open.
            if (view > 0) { setView(3); setReached(3); }
          }}
        />
      </div>
    </div>
  );
}
