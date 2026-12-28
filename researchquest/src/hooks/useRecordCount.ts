import { useLibraryPagingStore } from "../store/libraryPagingStore";
import { useShellStore, type DataSyncResource } from "../store/shellStore";

/** "14", or "100+" while older records have not been loaded. */
export const countText = (loaded: number, partial: boolean) => `${loaded.toLocaleString()}${partial ? "+" : ""}`;

/**
 * How many records a list holds, given how many are loaded. Null while nobody
 * knows, which is before the first read and after one that failed: a number
 * would then read as a fact.
 */
export function useRecordCount(resource: DataSyncResource, loaded: number): string | null {
  const known = useShellStore((state) => Boolean(state.dataSyncStatus[resource]?.checkedAt) && !state.dataSyncErrors[resource]);
  const partial = useLibraryPagingStore((state) => resource !== "topics" && state.pages[resource]?.done === false);
  return known ? countText(loaded, partial) : null;
}
