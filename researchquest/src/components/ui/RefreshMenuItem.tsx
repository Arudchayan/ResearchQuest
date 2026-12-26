import { RefreshCw } from "lucide-react";
import { toast } from "sonner";

import { useShellStore, type DataSyncResource } from "@/store/shellStore";
import { MenuItem } from "./Menu";

/** Reads a list again and says when it is done. A failure shows in the view's SyncErrorNotice. */
function refresh(resource: DataSyncResource) {
  const before = useShellStore.getState().dataSyncStatus[resource]?.checkedAt ?? 0;
  const stop = useShellStore.subscribe(({ dataSyncErrors, dataSyncStatus }) => {
    if (dataSyncErrors[resource]) return stop();
    const status = dataSyncStatus[resource];
    if (status?.checking || (status?.checkedAt ?? 0) <= before) return;
    stop();
    toast.success(`${resource[0]!.toUpperCase()}${resource.slice(1)} are up to date`);
  });
  useShellStore.getState().retryDataSync(resource, true);
}

/** Lists update themselves; this is for when someone doubts it. Goes in the view's More menu. */
export function RefreshMenuItem({ resource }: { resource: DataSyncResource }) {
  const checking = useShellStore((state) => Boolean(state.dataSyncStatus[resource]?.checking));
  return (
    <MenuItem icon={<RefreshCw aria-hidden="true" />} disabled={checking} onSelect={() => refresh(resource)}>
      Refresh {resource}
    </MenuItem>
  );
}
