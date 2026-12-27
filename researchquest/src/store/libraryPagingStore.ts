import { create } from "zustand";
import type { LibraryResource } from "../lib/libraryQueries";
import { resetOnAccountChange } from "../lib/accountState";

type LibraryPageControl = {
  loadOlder: () => Promise<void>;
  loading: boolean;
  done: boolean;
  error: string | null;
};

interface LibraryPagingState {
  pages: Partial<Record<LibraryResource, LibraryPageControl>>;
  setPage: (table: LibraryResource, page?: LibraryPageControl) => void;
  resetPages: () => void;
}

export const useLibraryPagingStore = create<LibraryPagingState>((set) => ({
  pages: {},
  setPage: (table, page) => set((state) => ({ pages: { ...state.pages, [table]: page } })),
  resetPages: () => set({ pages: {} }),
}));

/** True while older rows of a list have not been loaded, so its length is not a total. */
export const useHasOlder = (table: LibraryResource) =>
  useLibraryPagingStore((state) => state.pages[table]?.done === false);

resetOnAccountChange(useLibraryPagingStore);
