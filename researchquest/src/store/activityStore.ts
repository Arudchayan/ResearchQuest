import { create } from "zustand";
import type { ActivityLog } from "../utils/activity";
import { resetOnAccountChange } from "../lib/accountState";

type ActivitySnapshot =
  | { owner: string; status: "loading" | "error"; date: Date }
  | { owner: string; status: "ready"; date: Date; logs: ActivityLog[]; refreshFailed?: boolean };

/** Owner-scoped, transient history shared by Dashboard and Profile. */
export const useActivityStore = create<{ snapshot: ActivitySnapshot | null }>(() => ({
  snapshot: null,
}));

resetOnAccountChange(useActivityStore);
