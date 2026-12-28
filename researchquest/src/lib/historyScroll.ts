import { HEADING_ID_PREFIX } from "../utils/headingAnchors";
import { subscribeSoftNavigation } from "./softNavigation";

const entryKey = "rqScrollEntry";
let nextEntry = Date.now();

function currentEntry(): number {
  const state = window.history.state;
  if (typeof state?.[entryKey] === "number") return state[entryKey];
  const entry = ++nextEntry;
  window.history.replaceState({ ...state, [entryKey]: entry }, "");
  return entry;
}

/** The element whose offset belongs to a history entry: the list a view scrolls itself, or <main>. */
function scroller(main: HTMLElement): HTMLElement {
  for (const pane of main.querySelectorAll<HTMLElement>("[data-scroll-pane]:not([data-inspector])")) {
    if (!pane.closest("[hidden]")) return pane;
  }
  return main;
}

/** Restores the scroll position of this session's history entries. */
export function installHistoryScroll(main: HTMLElement): () => void {
  const history = window.history;
  const previousMode = history.scrollRestoration;
  history.scrollRestoration = "manual";
  const positions = new Map<number, number>();
  let entry = currentEntry();
  let frame = 0;
  // Set while the layout still shows the offset of the entry just left.
  let borrowed = false;
  // Someone scrolled the view being left while the next one was still loading.
  let interrupted = false;
  const stop = () => {
    window.cancelAnimationFrame(frame);
    frame = 0;
  };
  const isBusy = () => main.getAttribute("aria-busy") === "true";
  const onGesture = () => {
    if (frame && isBusy()) interrupted = true;
    else stop();
  };

  const restoreEntry = (position: number | undefined, fresh: boolean, left?: HTMLElement) => {
    borrowed = left !== undefined;
    interrupted = false;
    const hash = window.location.hash.slice(1);
    let anchorId = hash;
    try { anchorId = decodeURIComponent(hash); } catch { /* malformed fragment */ }
    let deadline = performance.now() + 2500;

    const restore = () => {
      const loading = isBusy() || main.querySelector("[data-route-loading]");
      // A linked section can only be looked for once its lazy route has mounted.
      if (loading && anchorId) deadline = performance.now() + 2500;
      // Note section headings carry a prefix that their links leave out.
      const anchor = position === undefined && anchorId
        ? document.getElementById(anchorId) ?? document.getElementById(`${HEADING_ID_PREFIX}${anchorId}`)
        : null;
      const target = scroller(main);
      // A list that stays on screen while a record opens and closes keeps its own place.
      const kept = target !== main && target === left;
      const pending = loading ||
        (!kept && position !== undefined && target.scrollHeight - target.clientHeight + 1 < position) ||
        (position === undefined && anchorId && !anchor);
      if (pending && performance.now() < deadline) {
        frame = window.requestAnimationFrame(restore);
        return;
      }
      frame = 0;
      if (interrupted) {
        // No jump, but that offset belonged to the view that is gone.
        if (left && !kept) target.scrollTop = 0;
      } else if (anchor && (anchor === main || main.contains(anchor))) {
        anchor.scrollIntoView({ behavior: "instant" });
        // A followed link to a heading moves reading and keyboard position there.
        if (fresh && /^H[1-6]$/.test(anchor.tagName)) {
          if (!anchor.hasAttribute("tabindex")) anchor.tabIndex = -1;
          anchor.focus({ preventScroll: true });
        }
      } else if (left && !kept) {
        target.scrollTop = position ?? 0;
      }
    };
    // The first frame can still be the exiting view's layout.
    frame = window.requestAnimationFrame(() => {
      frame = window.requestAnimationFrame(restore);
    });
  };

  const transition = (fresh: boolean) => {
    const next = currentEntry();
    if (next === entry) return;
    // During pending restoration the old offset is not yet this entry's own.
    const left = scroller(main);
    if (!frame || !borrowed) positions.set(entry, left.scrollTop);
    stop();
    entry = next;
    restoreEntry(positions.get(entry), fresh, left);
  };
  const onHistory = () => transition(false);
  const onSoftNavigation = () => transition(true);
  // A cold load of a section link; an unknown fragment leaves the route alone.
  if (window.location.hash) restoreEntry(undefined, true);

  const onScrollKey = (event: KeyboardEvent) => {
    if (["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "].includes(event.key)) onGesture();
  };
  const unsubscribe = subscribeSoftNavigation(onSoftNavigation);
  window.addEventListener("popstate", onHistory);
  window.addEventListener("wheel", onGesture, { passive: true });
  window.addEventListener("touchstart", onGesture, { passive: true });
  main.addEventListener("pointerdown", onGesture);
  window.addEventListener("keydown", onScrollKey);
  return () => {
    stop();
    unsubscribe();
    history.scrollRestoration = previousMode;
    window.removeEventListener("popstate", onHistory);
    window.removeEventListener("wheel", onGesture);
    window.removeEventListener("touchstart", onGesture);
    main.removeEventListener("pointerdown", onGesture);
    window.removeEventListener("keydown", onScrollKey);
  };
}
