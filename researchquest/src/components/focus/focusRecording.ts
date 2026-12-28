import { create } from "zustand";
import { supabase } from "../../lib/supabase";
import { logger } from "../../utils/logger";
import { useShellStore } from "../../store/shellStore";
import { useFocusTimerStore } from "../../store/focusTimerStore";
import { resetOnAccountChange } from "../../lib/accountState";

/** The write bound at completion; every retry sends this exact row. */
export interface FocusSessionRow {
  id: string;
  user_id: string;
  duration_seconds: number;
  target_type: string | null;
  target_id: string | null;
  completed_at: string;
}

interface FocusRecording {
  runId: string | null;
  userId: string;
  status: "saving" | "retrying" | "recorded" | "unconfirmed";
  row: FocusSessionRow;
}

/**
 * Store a completed run. The client-generated primary key plus ignoreDuplicates
 * makes repeats idempotent: a lost response does not say whether an earlier
 * attempt committed, and a retry of the same row can never add a second one.
 */
async function insertFocusSession(row: FocusSessionRow): Promise<boolean> {
  try {
    const { error } = await supabase
      .from("focus_sessions")
      .upsert(row, { onConflict: "id", ignoreDuplicates: true });
    if (error) throw error;
    return true;
  } catch (error) {
    logger.error("[RQ] focus_sessions save failed", error);
    return false;
  }
}

// This receipt belongs to the current document, not to a mounted route.
export const useFocusRecording = create<{ receipt: FocusRecording | null }>(() => ({ receipt: null }));
resetOnAccountChange(useFocusRecording);

const isCurrent = (receipt: FocusRecording) => {
  const timer = useFocusTimerStore.getState();
  return timer.status === "complete" && timer.runId === receipt.runId &&
    useShellStore.getState().user?.id === receipt.userId;
};

const invalidateStaleReceipt = () => {
  const { receipt } = useFocusRecording.getState();
  if (receipt && !isCurrent(receipt)) useFocusRecording.setState({ receipt: null });
};
useFocusTimerStore.subscribe(invalidateStaleReceipt);
useShellStore.subscribe((current, previous) => {
  if (current.user?.id !== previous.user?.id) invalidateStaleReceipt();
});

export async function saveFocusRecording(pending: FocusRecording, onRecorded?: () => void) {
  if (!isCurrent(pending)) return;
  const { receipt } = useFocusRecording.getState();
  // A repeat click while a save is in flight, or after it recorded, is a no-op.
  if (receipt?.row.id === pending.row.id && receipt.status !== "unconfirmed") return;
  const active: FocusRecording = {
    ...pending,
    status: pending.status === "unconfirmed" ? "retrying" : "saving",
  };
  useFocusRecording.setState({ receipt: active });
  const recorded = await insertFocusSession(pending.row);
  if (!isCurrent(pending) || useFocusRecording.getState().receipt !== active) return;
  useFocusRecording.setState({ receipt: { ...pending, status: recorded ? "recorded" : "unconfirmed" } });
  if (recorded) {
    onRecorded?.();
    document.dispatchEvent(
      new CustomEvent("focus-session-recorded", { detail: pending.userId }),
    );
  }
}
