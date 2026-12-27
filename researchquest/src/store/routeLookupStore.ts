import { create } from "zustand";
import type { LibraryResource } from "../lib/libraryQueries";
import { resetOnAccountChange } from "../lib/accountState";

export interface UnavailableRouteItem {
  readonly resource: LibraryResource;
  readonly id: string;
}

interface RouteLookupState {
  /** A deep-linked row the exact-ID read could not return (removed, foreign or unreachable). */
  unavailable: UnavailableRouteItem | null;
  setUnavailable: (item: UnavailableRouteItem | null) => void;
}

export const useRouteLookupStore = create<RouteLookupState>((set) => ({
  unavailable: null,
  setUnavailable: (unavailable) => set({ unavailable }),
}));

resetOnAccountChange(useRouteLookupStore);
