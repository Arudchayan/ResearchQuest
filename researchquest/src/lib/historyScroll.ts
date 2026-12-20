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

/** Restore the shell or document scroller for this session's history entries. */
export function installHistoryScroll(main: HTMLElement): () => void {
  const history = window.history;
  const previousMode = history.scrollRestoration;
  history.scrollRestoration = "manual";
  const outer = document.scrollingElement ?? document.documentElement;
  const positions = new Map<number, { top: number; outer: boolean }>();
  let entry = currentEntry();
  let frame = 0;
  const stop = () => {
    window.cancelAnimationFrame(frame);
    frame = 0;
  };

  const transition = () => {
    const next = currentEntry();
    if (next === entry) return;
    // During pending restoration the old offset is not yet this entry's own.
    if (!frame) positions.set(entry, { top: outer.scrollTop || main.scrollTop, outer: outer.scrollTop > 0 });
    stop();
    entry = next;
    const position = positions.get(entry);
    const target = position?.outer ? outer : main;
    const hash = window.location.hash.slice(1);
    let anchorId = hash;
    try { anchorId = decodeURIComponent(hash); } catch { /* malformed fragment */ }
    const deadline = performance.now() + 2500;

    const restore = () => {
      const anchor = !position && anchorId ? document.getElementById(anchorId) : null;
      const pending = main.querySelector("[data-route-loading]") ||
        (position && target.scrollHeight - target.clientHeight + 1 < position.top) ||
        (!position && anchorId && !anchor);
      if (pending && performance.now() < deadline) {
        frame = window.requestAnimationFrame(restore);
        return;
      }
      frame = 0;
      if (anchor && (anchor === main || main.contains(anchor))) {
        anchor.scrollIntoView();
      } else {
        main.scrollTop = target === main ? position?.top ?? 0 : 0;
        outer.scrollTop = target === outer ? position?.top ?? 0 : 0;
      }
    };
    // The first frame can still be the exiting view's layout.
    frame = window.requestAnimationFrame(() => {
      frame = window.requestAnimationFrame(restore);
    });
  };

  const onScrollKey = (event: KeyboardEvent) => {
    if (["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "].includes(event.key)) stop();
  };
  const unsubscribe = subscribeSoftNavigation(transition);
  window.addEventListener("popstate", transition);
  window.addEventListener("wheel", stop, { passive: true });
  window.addEventListener("touchstart", stop, { passive: true });
  main.addEventListener("pointerdown", stop);
  window.addEventListener("keydown", onScrollKey);
  return () => {
    stop();
    unsubscribe();
    history.scrollRestoration = previousMode;
    window.removeEventListener("popstate", transition);
    window.removeEventListener("wheel", stop);
    window.removeEventListener("touchstart", stop);
    main.removeEventListener("pointerdown", stop);
    window.removeEventListener("keydown", onScrollKey);
  };
}
