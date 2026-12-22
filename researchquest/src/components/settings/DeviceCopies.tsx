import { useState } from "react";
import { clearAccountListCache } from "../../lib/idbCache";
import { useAppStore } from "../../store/appStore";
import { PinnedRecords } from "../offline/OfflinePins";

const RESOURCES = ["notes", "papers", "ideas", "tasks", "topics"] as const;

/** What this browser keeps for the signed-in account, separate from cloud data. */
export function DeviceCopies({ userId }: { userId: string | undefined }) {
  const [status, setStatus] = useState<"idle" | "clearing" | "cleared" | "failed">("idle");

  const clear = async () => {
    if (!userId) return;
    setStatus("clearing");
    try {
      await clearAccountListCache(userId);
      setStatus("cleared");
      // Reload from the server, which writes fresh copies.
      RESOURCES.forEach((resource) => useAppStore.getState().retryDataSync(resource));
    } catch {
      setStatus("failed");
    }
  };

  return (
    <div className="space-y-5">
    <section className="space-y-3 rounded-surface border border-border-subtle bg-bg-elevated p-4 text-small">
      <h3 className="font-medium text-text-primary">Saved copies on this device</h3>
      <p className="text-text-secondary">
        Lists are copied to this browser so they can show while loading, and removed when you sign out. Clearing removes this account&apos;s
        copies here and reloads them. Cloud data, pinned offline records and preferences stay. While
        offline, cleared lists stay unavailable until you reconnect.
      </p>
      <button
        type="button"
        onClick={() => void clear()}
        disabled={!userId || status === "clearing"}
        className="min-h-10 rounded-control border border-border-moderate px-4 font-medium text-text-primary hover:bg-bg-surface focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-50"
      >
        Clear saved copies
      </button>
      {status === "cleared" && <p role="status">Saved copies cleared.</p>}
      {status === "failed" && <p role="alert" className="text-destructive">Couldn&apos;t clear the saved copies. Try again.</p>}
    </section>
    <PinnedRecords userId={userId} />
    </div>
  );
}
