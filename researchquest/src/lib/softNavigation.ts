/**
 * Soft (client-side) navigation for same-origin links.
 *
 * Primary nav uses `<a href>` for accessibility / open-in-new-tab. Without a
 * reliable preventDefault, those clicks become full document loads. This module
 * installs a capture-phase interceptor so every internal primary click stays in
 * the SPA, and exposes `softNavigate` / `navigateToView` for programmatic
 * view changes. `navigateToView` is the single owner: it no-ops when the
 * view and path are already current so interceptor + React onClick cannot
 * double-notify.
 */

import { askBeforeLeaving, unsavedForms } from "./unsavedText";
import { parseRoute, type AppView } from "./router";
import { useShellStore } from "../store/shellStore";

type SoftNavListener = (path: string) => void;

export function pathForView(view: AppView, itemId?: string): string {
  if (view === "dashboard") return "/";
  return itemId ? `/${view}/${itemId}` : `/${view}`;
}

function currentLocationPath(): string {
  if (typeof window === "undefined") return "";
  return `${window.location.pathname}${window.location.search}${window.location.hash}`;
}

function routeForPath(path: string) {
  let pathname = path;
  try {
    pathname = new URL(path, window.location.origin).pathname;
  } catch {
    pathname = path.split("?")[0]?.split("#")[0] || path;
  }
  return parseRoute(pathname);
}

function applyViewFromPath(path: string): void {
  const route = routeForPath(path);
  if (route.isValid && route.view) {
    useShellStore.getState().setCurrentView(route.view);
  }
}

const listeners = new Set<SoftNavListener>();

/** Subscribe to soft navigations (link interceptor + `softNavigate`). */
export function subscribeSoftNavigation(listener: SoftNavListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function notify(path: string): void {
  listeners.forEach((listener) => listener(path));
}

/** How far along this tab's history an entry is, so that Back can be told from Forward. */
const POSITION = "rqPosition";
const positionOf = (state: unknown): number => (state as Record<string, number> | null)?.[POSITION] ?? 0;
let here = { position: 0, pathname: "/" };
const settle = () => {
  here = { position: positionOf(window.history.state), pathname: window.location.pathname };
};

/** Navigations asked for while the browser is still on its way back. */
let waiting: (() => void)[] | null = null;

/** Go back to the entry before this one. Navigations that follow wait for it. */
export function goBack(): void {
  waiting ??= [];
  window.history.back();
}

export interface SoftNavigateOptions {
  /** Change this history entry instead of adding one. */
  replace?: boolean;
  /** Notes to keep with the history entry. */
  state?: Record<string, unknown>;
}

/**
 * Update the URL via history and notify React without unloading the document.
 * Asks first when that would take a form with unsaved text off the page.
 */
export function softNavigate(path: string, { replace = false, state }: SoftNavigateOptions = {}): void {
  if (typeof window === "undefined") return;
  if (waiting) {
    waiting.push(() => softNavigate(path, { replace, ...(state && { state }) }));
    return;
  }

  if (path === currentLocationPath()) {
    applyViewFromPath(path);
    return;
  }
  const go = () => {
    const { history } = window;
    if (replace) history.replaceState({ ...history.state, ...state }, "", path);
    else history.pushState({ ...state, [POSITION]: positionOf(history.state) + 1 }, "", path);
    settle();
    applyViewFromPath(path);
    notify(path);
  };
  if (new URL(path, window.location.origin).pathname === window.location.pathname) go();
  else askBeforeLeaving(go);
}

/**
 * Asks before Back or Forward takes a form with unsaved text away. The browser
 * has already moved by the time it says so, so it is sent back while the
 * question is open. Install this before anything else listens to popstate.
 */
export function installBackGuard(): () => void {
  settle();
  let returning = false;
  let allowed = false;
  const onPopState = (event: PopStateEvent) => {
    if (returning) {
      returning = false;
      event.stopImmediatePropagation();
      return;
    }
    const steps = positionOf(window.history.state) - here.position;
    const leaves = window.location.pathname !== here.pathname;
    if (allowed || !leaves || steps === 0 || unsavedForms().every(({ autosaves }) => autosaves)) {
      allowed = false;
      settle();
      const queued = waiting;
      waiting = null;
      // After every other listener has seen where we are.
      if (queued?.length) queueMicrotask(() => queued.forEach((navigate) => navigate()));
      return;
    }
    event.stopImmediatePropagation();
    returning = true;
    window.history.go(-steps);
    askBeforeLeaving(() => {
      allowed = true;
      window.history.go(steps);
    });
  };
  window.addEventListener("popstate", onPopState, true);
  return () => window.removeEventListener("popstate", onPopState, true);
}

/**
 * Programmatic SPA navigation. The destination is resolved from `path` first;
 * a path that does not resolve to `view` is rejected (returns `false`) without
 * publishing any view or URL. A valid transition selects its destination once
 * (via `softNavigate`) and no-ops when the store already shows `view` at
 * `path`, so overlapping interceptors/handlers cannot fan out extra renders.
 */
export function navigateToView(view: AppView, path?: string): boolean {
  const resolved = path ?? pathForView(view);
  const route = routeForPath(resolved);
  if (!route.isValid || route.view !== view) return false;
  if (
    useShellStore.getState().currentView === view &&
    currentLocationPath() === resolved
  ) {
    return true;
  }
  try {
    softNavigate(resolved);
  } catch {
    // History rejected the change (e.g. sandboxed frame); keep the current view.
    return false;
  }
  return true;
}

function isModifiedClick(event: {
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}): boolean {
  return event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
}

/**
 * Whether a click on this anchor should be handled as soft SPA navigation.
 * Exported for unit tests.
 */
export function shouldSoftNavigateAnchor(
  anchor: HTMLAnchorElement,
  event: Pick<
    MouseEvent,
    | "button"
    | "metaKey"
    | "ctrlKey"
    | "shiftKey"
    | "altKey"
    | "defaultPrevented"
  >,
  loc: Pick<Location, "origin" | "href"> = window.location,
): string | null {
  if (event.defaultPrevented) return null;
  if (event.button !== 0) return null;
  if (isModifiedClick(event)) return null;

  if (anchor.hasAttribute("download")) return null;
  // First-run demo CTA intentionally full-navigates after arming localStorage.
  if (anchor.hasAttribute("data-rq-demo-entry")) return null;
  // The link's own handler decides when (and whether) to navigate.
  if (anchor.hasAttribute("data-rq-self-navigate")) return null;

  const target = anchor.getAttribute("target");
  if (target && target !== "" && target !== "_self") return null;

  const href = anchor.getAttribute("href");
  if (!href || href.startsWith("#") || href.startsWith("mailto:") || href.startsWith("tel:")) {
    return null;
  }

  let url: URL;
  try {
    url = new URL(href, loc.href);
  } catch {
    return null;
  }

  if (url.origin !== loc.origin) return null;

  return `${url.pathname}${url.search}${url.hash}`;
}

/** Capture-phase click interceptor for same-origin anchors. */
export function installSoftLinkInterception(
  doc: Document = document,
): () => void {
  const onClick = (event: MouseEvent) => {
    const target = event.target;
    if (!(target instanceof Element)) return;

    const anchor = target.closest("a[href]");
    if (!(anchor instanceof HTMLAnchorElement)) return;

    const path = shouldSoftNavigateAnchor(anchor, event);
    if (path === null) return;

    event.preventDefault();
    softNavigate(path);
  };

  doc.addEventListener("click", onClick, true);
  return () => doc.removeEventListener("click", onClick, true);
}
