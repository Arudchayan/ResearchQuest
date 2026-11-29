import { useShellStore, type DataSyncError } from "../../store/shellStore";
import { InlineError } from "../ui/ErrorFallback";

export function SyncErrorNotice({
  error,
  className = "",
}: {
  error: DataSyncError | null;
  className?: string;
}) {
  if (!error) return null;

  return (
    <InlineError
      message={error.message}
      onRetry={() => useShellStore.getState().retryDataSync(error.resource)}
      className={className}
    />
  );
}
