/**
 * Where keyboard focus goes when the thing that had it is gone.
 *
 * Creating, deleting, undoing and closing all remove the focused control. Left
 * alone the browser drops focus to <body>, and a keyboard user starts again at
 * the top of the page. Every one of those paths ends in one of these two calls:
 *
 *   focusRecord(id)                          after create, undo or close
 *   const settle = beforeRemoval(id); …; settle()    around a delete
 *
 * Both fall back to the view heading, so focus always lands somewhere sensible.
 */

export interface FocusableRows {
  /** Moves focus to a record's row, scrolling a virtual list if needed. False when it has none. */
  focus: (key: string) => boolean;
  /** The row that takes this one's place once it is removed. */
  neighbour: (key: string) => string | null;
  isVisible: () => boolean;
}

const lists = new Set<FocusableRows>();

export function registerRows(rows: FocusableRows): () => void {
  lists.add(rows);
  return () => lists.delete(rows);
}

const visibleLists = () => [...lists].filter((list) => list.isVisible());

/** Frames to wait for a row that a store update or a route change is about to render. */
const PATIENCE = 30;

function focusIsLost(): boolean {
  const active = document.activeElement;
  return !active || active === document.body || Boolean(active.closest("[hidden],[inert]"));
}

function focusHeading() {
  // The list's heading comes first, but it is not focusable while a record covers it.
  for (const heading of document.querySelectorAll<HTMLElement>("[data-view-heading]")) {
    heading.focus({ preventScroll: true });
    if (document.activeElement === heading) return;
  }
  document.getElementById("main-content")?.focus({ preventScroll: true });
}

function settleOn(keys: string[]) {
  const active = document.activeElement;
  // Undo sits in a message, which hands focus back to its last owner when it goes. Let it do so first.
  if (active instanceof HTMLElement && active.closest("[data-sonner-toaster]")) active.blur();
  const origin = document.activeElement;
  let frames = 0;
  const attempt = () => {
    const active = document.activeElement;
    // Someone moved on while the row was on its way: leave them there.
    if (active !== origin && !focusIsLost()) return;
    const last = ++frames >= PATIENCE;
    // Only the first choice is worth waiting for.
    for (const key of last ? keys : keys.slice(0, 1)) {
      if (visibleLists().some((list) => list.focus(key))) return;
    }
    if (!last) window.requestAnimationFrame(attempt);
    else if (focusIsLost()) focusHeading();
  };
  window.requestAnimationFrame(attempt);
}

export function focusRecord(id: string): void {
  settleOn([id]);
}

/** Call before deleting, while the row still has neighbours; call the result once it is gone. */
export function beforeRemoval(id: string): () => void {
  let next: string | null = null;
  for (const list of visibleLists()) next ??= list.neighbour(id);
  return () => settleOn(next ? [next] : []);
}

/** Moves focus into the open record. False when none is open. */
export function focusOpenRecord(): boolean {
  const title = [...document.querySelectorAll<HTMLElement>("[data-inspector] [data-view-heading]")].find((heading) => !heading.closest("[hidden],[inert]"));
  title?.focus({ preventScroll: true });
  return Boolean(title);
}

let keyboard = false;
if (typeof window !== "undefined") {
  window.addEventListener("keydown", (event) => { if (!event.metaKey && !event.ctrlKey && !event.altKey) keyboard = true; }, true);
  window.addEventListener("pointerdown", () => { keyboard = false; }, true);
}

/** Whether the last thing used was the keyboard. Decides if opening a record should take focus with it. */
export const usingKeyboard = () => keyboard;
