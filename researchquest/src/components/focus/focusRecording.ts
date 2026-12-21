import { create } from "zustand";
import { supabase } from "../../lib/supabase";
import { logger } from "../../utils/logger";
import { useShellStore } from "../../store/shellStore";
import { useFocusTimerStore } from "../../store/focusTimerStore";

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
  status: "saving" | "recorded" | "unconfirmed";
  row: FocusSessionRow;
}

/**
 * Insert a completed run. The client-generated primary key makes repeats
 * idempotent: a duplicate-key rejection means an earlier attempt (possibly one
 * whose response was lost) already stored this exact row.
 */
async function insertFocusSession(row: FocusSessionRow): Promise<boolean> {
  try {
    const { error } = await supabase.from("focus_sessions").insert(row);
    if (error && (error as { code?: string }).code !== "23505") throw error;
    return true;
  } catch (error) {
    logger.error("[RQ] focus_sessions insert failed", error);
    return false;
  }
}

// This receipt belongs to the current document, not to a mounted route.
export const useFocusRecording = create<{ receipt: FocusRecording | null }>(() => ({ receipt: null }));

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

export async function saveFocusRecording(pending: FocusRecording) {
  if (!isCurrent(pending)) return;
  const { receipt } = useFocusRecording.getState();
  if (receipt?.status === "saving") return;
  useFocusRecording.setState({ receipt: pending });
  const recorded = await insertFocusSession(pending.row);
  if (!isCurrent(pending) || useFocusRecording.getState().receipt !== pending) return;
  useFocusRecording.setState({ receipt: { ...pending, status: recorded ? "recorded" : "unconfirmed" } });
  if (recorded) document.dispatchEvent(
    new CustomEvent("focus-session-recorded", { detail: pending.userId }),
  );
}
