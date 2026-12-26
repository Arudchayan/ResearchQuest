import { parseRoute, type AppView } from "./router";

/** One loader per view, shared by the router and by everything that fetches ahead of it. */
export const viewChunks = {
  dashboard: () => import("../components/dashboard/Dashboard"),
  tasks: () => import("../components/tasks/TaskManager"),
  focus: () => import("../components/focus/FocusWorkspace"),
  papers: () => import("../components/papers/PapersView"),
  notes: () => import("../components/notes/NotesView"),
  ideas: () => import("../components/ideas/IdeasBoard"),
  topics: () => import("../components/topics/TopicsView"),
  feeds: () => import("../components/feeds/FeedsView"),
  insights: () => import("../components/insights/InsightsView"),
} satisfies Record<AppView, () => Promise<unknown>>;

// Opening the view reports a chunk that cannot be loaded; fetching ahead stays quiet.
const quietly = (load: () => Promise<unknown>) => load().then(() => {}, () => {});

const savesData = () =>
  (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;

export function preloadView(view: AppView | null | undefined): void {
  if (view) void quietly(viewChunks[view]);
}

/**
 * Starts loading a view as soon as someone points at a link to it, then the
 * remaining ones while the browser has nothing better to do, one at a time so
 * they never queue up in front of real work.
 */
export function installViewPreloading(doc: Document = document): () => void {
  const onIntent = (event: Event) => {
    const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
    if (!(link instanceof HTMLAnchorElement) || link.origin !== window.location.origin || savesData()) return;
    preloadView(parseRoute(link.pathname).view);
  };
  const intents = ["pointerover", "pointerdown", "focusin"] as const;
  for (const name of intents) doc.addEventListener(name, onIntent, { passive: true });

  let stopped = savesData();
  const queue: (() => Promise<unknown>)[] = [
    ...Object.values(viewChunks),
    () => import("../components/layout/CommandPaletteIndex"),
  ];
  const next = () => {
    if (stopped) return;
    if (typeof requestIdleCallback === "function") requestIdleCallback(run, { timeout: 4000 });
    else window.setTimeout(run, 200);
  };
  const run = () => {
    if (stopped) return;
    if (doc.hidden) {
      doc.addEventListener("visibilitychange", next, { once: true });
      return;
    }
    const load = queue.shift();
    if (load) void quietly(load).then(next);
  };
  next();

  return () => {
    stopped = true;
    doc.removeEventListener("visibilitychange", next);
    for (const name of intents) doc.removeEventListener(name, onIntent);
  };
}
