import { create } from "zustand";
import type { ActivityLog } from "../utils/activity";

type ActivitySnapshot =
  | { owner: string; status: "loading" | "error"; date: Date }
  | { owner: string; status: "ready"; date: Date; logs: ActivityLog[] };

/** Owner-scoped, transient history shared by Dashboard and Profile. */
export const useActivityStore = create<{ snapshot: ActivitySnapshot | null }>(() => ({
  snapshot: null,
}));
