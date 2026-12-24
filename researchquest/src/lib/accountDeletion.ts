import { parkedFocusTimerKey } from "../components/focus/focusUtils";
import { DEMO_FIRST_RUN_PATH, DEMO_USER_ID, DEMO_WORKSPACE_ENTERED_KEY } from "./demoData";
import { clearPersistedDemoTables, resetDemoTablesToSeed } from "./demoSupabase";
import { forgetDeletedAccountCache } from "./idbCache";
import { supabase } from "./supabase";
import { removeAllNoteDrafts } from "../utils/noteDraft";
import { clearSearchPresets } from "./searchPresets";
import { logger } from "../utils/logger";
import { saveTaskView } from "../components/tasks/taskView";

export const accountDeletionEnabled = import.meta.env.VITE_ENABLE_ACCOUNT_DELETION === "true";

function removeWorkspaceStorage() {
  for (const storage of [window.localStorage, window.sessionStorage]) {
    for (let index = storage.length - 1; index >= 0; index--) {
      const key = storage.key(index);
      if (key?.startsWith("researchquest-") || key?.startsWith("rq_") || key === "redirectPath") {
        storage.removeItem(key);
      }
    }
  }
}

export async function deleteOwnAccount(
  userId: string, confirmation: string, password: string,
): Promise<{ localCleanupFailed: boolean }> {
  const { data: { session }, error: sessionError } = await supabase.auth.getSession();
  if (sessionError || session?.user.id !== userId) {
    throw new Error("Your session changed. Sign in again before deleting your account.");
  }
  const { data, error } = await supabase.functions.invoke<{ deleted: boolean }>("delete-account", {
    headers: { Authorization: `Bearer ${session.access_token}` },
    body: { confirmation, password },
  });
  if (error || !data?.deleted) {
    if (error?.context instanceof Response) {
      if (error.context.status === 403) throw new Error("Could not verify your current password.");
      if (error.context.status === 429) throw new Error("Too many attempts. Wait a minute and try again.");
    }
    throw new Error("Account deletion could not be confirmed. Sign in again to check your account before retrying.");
  }

  // After receipt, local errors must never invite another destructive request.
  const purge = forgetDeletedAccountCache(userId);
  const logout = async () => {
    const { data: { session: current }, error: readError } = await supabase.auth.getSession();
    if (readError) throw readError;
    if (current?.user.id === userId) {
      const { error: signOutError } = await supabase.auth.signOut({ scope: "local" });
      if (signOutError) throw signOutError;
    }
    if (!current || current.user.id === userId) removeWorkspaceStorage();
  };
  // Drafts are keyed by account, so they go even if another account signed in
  // meanwhile. Last, so an editor closing on sign-out cannot leave one behind.
  const signedOut = logout();
  const results = await Promise.allSettled([purge, signedOut.finally(() => {
    saveTaskView(userId, null);
    removeAllNoteDrafts(userId);
    window.localStorage.removeItem(parkedFocusTimerKey(userId));
  }), signedOut.finally(() => {
    // Independently attempt preset cleanup even if another local store throws.
    if (!clearSearchPresets(userId)) throw new Error("Saved search cleanup failed.");
  })]);
  return { localCleanupFailed: results.some(({ status }) => status === "rejected") };
}

export function resetDemoWorkspace() {
  if (!clearSearchPresets(DEMO_USER_ID)) logger.error("Demo saved searches could not be cleared from browser storage.");
  clearPersistedDemoTables();
  resetDemoTablesToSeed();
  window.sessionStorage.removeItem(DEMO_WORKSPACE_ENTERED_KEY);
  window.location.assign(DEMO_FIRST_RUN_PATH);
}
