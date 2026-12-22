/**
 * `?new=1` asks a list view to open its own composer instead of creating a
 * placeholder record first. The view consumes the flag so Back/Reload do not
 * reopen the composer.
 */
const COMPOSE_PARAM = "new";

export function composePath(path: string): string {
  return `${path}?${COMPOSE_PARAM}=1`;
}

/** Returns true once when the current URL carries the flag, and removes it. */
export function consumeComposeIntent(url: URL = new URL(window.location.href)): boolean {
  if (url.searchParams.get(COMPOSE_PARAM) !== "1") return false;
  url.searchParams.delete(COMPOSE_PARAM);
  window.history.replaceState(window.history.state, "", url);
  return true;
}
