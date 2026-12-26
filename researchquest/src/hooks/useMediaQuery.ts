import { useCallback, useSyncExternalStore } from "react";

/** Wide enough for a list and an open record side by side. Same value as the `xl:` variant. */
export const BESIDE = "(min-width: 1280px)";

export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const media = window.matchMedia(query);
      media.addEventListener("change", onChange);
      return () => media.removeEventListener("change", onChange);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches);
}
