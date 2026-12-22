import { useEffect, useState } from "react";
import { useShellStore, type DataSyncError, type DataSyncResource } from "../../store/shellStore";
import { useAppStore } from "../../store/appStore";
import { cacheKeyForList, readListCache } from "../../lib/idbCache";
import { supabase } from "../../lib/supabase";
import { InlineError } from "../ui/ErrorFallback";
import { Button } from "../ui/button";

/**
 * What this device holds for a list that failed to load, so missing data is
 * never mistaken for an empty workspace.
 */
function useSavedCopyNote(error: DataSyncError | null): string {
  const userId = useAppStore((state) => state.user?.id);
  const shown = useAppStore((state) => (error ? state[error.resource].length : 0));
  const [copy, setCopy] = useState<{ key: string; rows?: number; at?: number }>();
  const key = error && userId ? cacheKeyForList(error.resource, userId) : "";

  useEffect(() => {
    if (!key) return;
    let current = true;
    void readListCache(key).then((found) => {
      if (current) setCopy({ key, rows: found?.data.length, at: found?.fetchedAt });
    });
    return () => { current = false; };
  }, [key, error]);

  if (!key || copy?.key !== key) return "";
  if (copy.rows === undefined) {
    return shown ? "" : " This data is unavailable: there is no saved copy on this device.";
  }
  const when = copy.at ? `at ${new Date(copy.at).toLocaleString()}` : "at an unknown time";
  if (copy.rows) return ` The copy on this device was saved ${when}.`;
  return shown ? "" : ` The list was empty when it was saved ${when}.`;
}

/** When a list was last read, and a way to read it again if live updates stall. */
function SyncStatus({ resource, className }: { resource: DataSyncResource; className: string }) {
  const { checking, checkedAt } = useShellStore((state) => state.dataSyncStatus[resource]) ?? {};
  const checked = checkedAt ? `Last checked ${new Date(checkedAt).toLocaleTimeString()}` : "Not checked yet";

  return (
    <div className={`flex items-center justify-end gap-2 text-caption text-text-tertiary ${className}`}>
      <span aria-live="polite">{checking ? "Checking…" : checked}</span>
      {/* aria-disabled keeps focus on the button while the read runs. */}
      <Button
        type="button"
        size="sm"
        variant="ghost"
        aria-disabled={checking}
        aria-label={`Refresh ${resource}`}
        onClick={() => { if (!checking) useShellStore.getState().retryDataSync(resource, true); }}
      >
        Refresh
      </Button>
    </div>
  );
}

export function SyncErrorNotice({
  error,
  resource,
  className = "",
}: {
  error: DataSyncError | null;
  /** Pass on a list's own screen to offer a refresh while there is no error. */
  resource?: DataSyncResource;
  className?: string;
}) {
  const note = useSavedCopyNote(error);
  if (!error) return resource ? <SyncStatus resource={resource} className={className} /> : null;

  // Retrying cannot fix a session or permission problem; signing in again can.
  const account = error.kind === "auth" || error.kind === "forbidden";

  return (
    <InlineError
      message={error.message + note}
      {...(account ? { retryLabel: "Sign in again" } : {})}
      onRetry={() => {
        // This device only: saved copies and other devices' sessions stay.
        if (account) void supabase.auth.signOut({ scope: "local" });
        else useShellStore.getState().retryDataSync(error.resource);
      }}
      className={className}
    />
  );
}
