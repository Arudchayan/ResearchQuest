import { create } from "zustand";
import { supabase } from "../../lib/supabase";
import { useFocusTimerStore, type FocusTimerData } from "../../store/focusTimerStore";
import { useShellStore } from "../../store/shellStore";
import { logger } from "../../utils/logger";

type SessionRow = {
  id: string;
  user_id: string;
  duration_seconds: number;
  target_type: string | null;
  target_id: string | null;
  completed_at: string;
};
type Receipt = { runId: string; row: SessionRow; status: "saving" | "recorded" | "unconfirmed" };

// Only the active completed run needs a receipt, and it never goes into browser storage.
export const useFocusSessionReceipt = create<{ receipt: Receipt | null }>(() => ({ receipt: null }));
const clearReceipt = () => useFocusSessionReceipt.setState({ receipt: null });
let ownerGeneration = 0;
useShellStore.subscribe((next, prior) => {
  if (next.user?.id !== prior.user?.id) {
    ownerGeneration += 1;
    clearReceipt();
  }
});
useFocusTimerStore.subscribe((next, prior) => {
  if (next.runId !== prior.runId || (prior.status === "complete" && next.status !== "complete")) clearReceipt();
});

async function send(receipt: Receipt, retry: boolean) {
  const generation = ownerGeneration;
  const settle = (status: Receipt["status"]) => {
    if (useFocusSessionReceipt.getState().receipt === receipt) {
      useFocusSessionReceipt.setState({ receipt: { ...receipt, status } });
    }
  };
  try {
    const table = supabase.from("focus_sessions");
    const { error } = retry
      ? await table.upsert(receipt.row, { onConflict: "id", ignoreDuplicates: true })
      : await table.insert(receipt.row);
    if (error) throw error;
    settle("recorded");
    // Reset dismisses the receipt, not a successful history write.
    if (generation === ownerGeneration && useShellStore.getState().user?.id === receipt.row.user_id) {
      document.dispatchEvent(new CustomEvent("focus-session-recorded", { detail: receipt.row.user_id }));
    }
  } catch (error) {
    logger.error("[RQ] focus_sessions insert failed", error);
    settle("unconfirmed");
  }
}

export function recordCompletedFocus(userId: string, run: FocusTimerData) {
  if (!run.runId || useShellStore.getState().user?.id !== userId) return;
  const target = run.selectedTarget;
  const receipt: Receipt = {
    runId: run.runId,
    status: "saving",
    row: {
      id: crypto.randomUUID(),
      user_id: userId,
      duration_seconds: run.sessionLength,
      target_type: target?.type ?? null,
      target_id: target && target.type !== "freeform" ? target.id : null,
      completed_at: new Date().toISOString(),
    },
  };
  useFocusSessionReceipt.setState({ receipt });
  void send(receipt, false);
}

export function retryCompletedFocus() {
  const { receipt } = useFocusSessionReceipt.getState();
  const timer = useFocusTimerStore.getState();
  if (!receipt || receipt.status !== "unconfirmed" || timer.status !== "complete" ||
      timer.runId !== receipt.runId || useShellStore.getState().user?.id !== receipt.row.user_id) return;
  const pending: Receipt = { ...receipt, status: "saving" };
  useFocusSessionReceipt.setState({ receipt: pending });
  void send(pending, true);
}
