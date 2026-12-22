import { useEffect, useState } from "react";
import { useShellStore, type DataSyncError } from "../../store/shellStore";
import { useAppStore } from "../../store/appStore";
import { cacheKeyForList, readListCache } from "../../lib/idbCache";
import { InlineError } from "../ui/ErrorFallback";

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

export function SyncErrorNotice({
  error,
  className = "",
}: {
  error: DataSyncError | null;
  className?: string;
}) {
  const note = useSavedCopyNote(error);
  if (!error) return null;

  return (
    <InlineError
      message={error.message + note}
      onRetry={() => useShellStore.getState().retryDataSync(error.resource)}
      className={className}
    />
  );
}
