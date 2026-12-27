import { toast } from "sonner";
import { supabase } from "../lib/supabase";
import { useAppStore } from "../store/appStore";
import { logger } from "./logger";
import { onAccountChange } from "../lib/accountState";

/**
 * Client side of the server-evaluated `grant_achievements` RPC. The client
 * never decides eligibility or writes badge rows; it only asks the server to
 * grant whatever the caller has earned, then announces new badges.
 *
 * Calls after XP actions are debounced into one RPC. Opening the profile asks
 * immediately (or joins a request already running for the same account).
 * Demo mode does not call this (ProfileDialog skips it and the demo award_xp
 * path returns early): demo badges are computed locally.
 */
export const ACHIEVEMENT_GRANT_DEBOUNCE_MS = 1500;

export interface GrantedAchievement {
  type: string;
  title: string;
  xp: number;
}

interface GrantRow {
  badge_type: unknown;
  badge_title: unknown;
  badge_xp: unknown;
  total_xp: unknown;
  current_level: unknown;
}

type Pending = {
  userId: string;
  timer: ReturnType<typeof setTimeout> | undefined;
  promise: Promise<GrantedAchievement[]>;
  resolve: (granted: GrantedAchievement[]) => void;
};

let pending: Pending | null = null;
let inFlight: { userId: string; promise: Promise<GrantedAchievement[]> } | null = null;
const listeners = new Set<(userId: string, granted: GrantedAchievement[]) => void>();

/** Ask the server to grant earned badges for the signed-in `userId`. */
export function requestAchievementGrant(
  userId: string,
  options: { immediate?: boolean } = {},
): Promise<GrantedAchievement[]> {
  if (!userId) return Promise.resolve([]);
  if (pending && pending.userId !== userId) {
    clearTimeout(pending.timer);
    pending.resolve([]);
    pending = null;
  }
  if (!pending) {
    if (options.immediate && inFlight?.userId === userId) return inFlight.promise;
    let resolve!: Pending["resolve"];
    const promise = new Promise<GrantedAchievement[]>((done) => { resolve = done; });
    pending = { userId, timer: undefined, promise, resolve };
  }
  const current = pending;
  clearTimeout(current.timer);
  current.timer = setTimeout(() => {
    if (pending === current) pending = null;
    void run(userId).then(current.resolve);
  }, options.immediate ? 0 : ACHIEVEMENT_GRANT_DEBOUNCE_MS);
  return current.promise;
}

/** Resolves once any queued or running grant for `userId` has finished. */
export function achievementGrantSettled(userId: string): Promise<unknown> {
  if (pending?.userId === userId) return pending.promise;
  if (inFlight?.userId === userId) return inFlight.promise;
  return Promise.resolve();
}

/** Subscribe to newly granted badges (e.g. to refresh the profile list). */
export function onAchievementsGranted(
  listener: (userId: string, granted: GrantedAchievement[]) => void,
): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

onAccountChange(() => {
  clearTimeout(pending?.timer);
  pending?.resolve([]);
  pending = null;
  inFlight = null;
});

export function resetAchievementGrantForTests(): void {
  clearTimeout(pending?.timer);
  pending = null;
  inFlight = null;
  listeners.clear();
}

function run(userId: string): Promise<GrantedAchievement[]> {
  const previous = inFlight?.promise ?? Promise.resolve([]);
  const promise = previous.then(() => grant(userId), () => grant(userId));
  inFlight = { userId, promise };
  void promise.finally(() => {
    if (inFlight?.promise === promise) inFlight = null;
  });
  return promise;
}

const isText = (value: unknown): value is string => typeof value === "string" && value.length > 0;

function parseRows(data: unknown) {
  const granted: GrantedAchievement[] = [];
  let totals: { total_xp: number; current_level: number } | null = null;
  for (const row of (Array.isArray(data) ? data : []) as GrantRow[]) {
    if (!isText(row?.badge_type) || !isText(row.badge_title) || !Number.isInteger(row.badge_xp)) continue;
    granted.push({ type: row.badge_type, title: row.badge_title, xp: row.badge_xp as number });
    if (Number.isInteger(row.total_xp) && Number.isInteger(row.current_level)) {
      totals = { total_xp: row.total_xp as number, current_level: row.current_level as number };
    }
  }
  return { granted, totals };
}

async function grant(userId: string): Promise<GrantedAchievement[]> {
  // The RPC grants for the session's auth.uid(); skip if the account changed.
  if (useAppStore.getState().user?.id !== userId) return [];
  try {
    const { data, error } = await supabase.rpc("grant_achievements");
    if (error) {
      logger.error("grant_achievements RPC failed", error.message);
      return [];
    }
    const { granted, totals } = parseRows(data);
    if (granted.length === 0) return [];
    const user = useAppStore.getState().user;
    if (totals && user?.id === userId) useAppStore.getState().setUser({ ...user, ...totals });
    // Sonner renders toasts inside its always-mounted aria-live="polite"
    // region and drops its enter/exit transitions under reduced motion.
    for (const badge of granted) {
      toast.success(`Badge unlocked: ${badge.title}`, { description: `+${badge.xp} XP` });
    }
    for (const listener of listeners) listener(userId, granted);
    return granted;
  } catch (error) {
    logger.error("grant_achievements RPC failed", error);
    return [];
  }
}
