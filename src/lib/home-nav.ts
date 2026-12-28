import type { MouseEvent } from "react";

/** Asks the open homepage to show the landing (0) or a step of its plan (1–4). */
export const HOME_GO = "kashta:home-go";
/** The homepage says which view it shows, so the header can mark "Nights" or "Plan". */
export const HOME_VIEW = "kashta:home-view";

export type HomeView = 0 | 1 | 2 | 3 | 4;

/**
 * A link to the landing ("/") or to the start of the plan ("/?step=1"). On the homepage it switches
 * in place (the page keeps its forecast and choices); anywhere else it is an ordinary link.
 */
export function homeLinkClick(e: MouseEvent<HTMLAnchorElement>, view: 0 | 1) {
  if (window.location.pathname !== "/" || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
  e.preventDefault();
  window.dispatchEvent(new CustomEvent<HomeView>(HOME_GO, { detail: view }));
}
