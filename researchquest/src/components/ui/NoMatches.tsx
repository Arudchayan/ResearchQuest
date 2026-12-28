import type { LibraryResource } from "../../lib/libraryQueries";
import { useHasOlder } from "../../store/libraryPagingStore";
import { Button } from "./button";
import { EmptyState } from "./EmptyState";

/** In place of the rows of a list when a search or filter leaves none. */
export function NoMatches({ table, onClear }: { table: LibraryResource; onClear: () => void }) {
  const partial = useHasOlder(table);
  return (
    <EmptyState
      title={partial ? `No loaded ${table} match` : `No ${table} match`}
      description={partial
        ? `Older ${table} have not been searched yet. Load them below, or try other words.`
        : "Try other words, or take a filter away."}
      action={<Button type="button" variant="outline" onClick={onClear}>Clear search and filters</Button>}
    />
  );
}
