import type { LibraryResource } from "../../lib/libraryQueries";
import { useLibraryPagingStore } from "../../store/libraryPagingStore";
import { Button } from "./button";

export function LibraryLoadOlder({ table }: { table: LibraryResource }) {
  const page = useLibraryPagingStore((state) => state.pages[table]);
  if (!page) return null;
  const disabled = page.loading || page.done;
  // Open tasks are never paged, so say which ones are missing.
  const older = table === "tasks" ? "older completed tasks" : "older";
  return (
    <div className="flex shrink-0 flex-col items-start gap-2 border-t border-border-subtle p-4">
      <Button type="button" variant="outline" aria-disabled={disabled}
        onClick={() => { if (!disabled) void page.loadOlder(); }}>
        {page.done ? "All older items loaded" : page.loading ? `Loading ${older}…` : page.error ? "Retry older items" : `Load ${older}`}
      </Button>
      {page.error && <p className="text-small text-destructive" role="alert">{page.error}</p>}
    </div>
  );
}
