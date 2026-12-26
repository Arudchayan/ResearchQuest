import { forgetFeedSearch } from "./feedFilters";
import { clearAccountListCache } from "./idbCache";
import { clearRecentResults } from "./paletteRecents";
import { supabase } from "./supabase";
import { removeUnsavedText } from "./unsavedText";
import { useTopicKindStore } from "../store/topicKindStore";

/** How long to wait for the server to hear about it. The session here is over either way. */
const REVOKE_TIMEOUT_MS = 3000;

/**
 * Sign out on purpose. Text that is not stored goes, so ask first
 * (`useSignOut`). The automatic list copies, recent results and the typed Feeds
 * search go too, so the next person to use this browser cannot read them from
 * storage. Pinned records were kept by choice and stay, as the pin controls say.
 * An expired session does not come through here, so its copies still open
 * quickly after signing back in.
 */
export async function signOutOfWorkspace(userId: string | undefined): Promise<void> {
  // `local` ends the session on this device before it asks the server to revoke
  // it, so signing out also works offline. It comes first: that closes the
  // editors and stops the list reads, which would leave new copies behind.
  await Promise.race([
    supabase.auth.signOut({ scope: "local" }).catch(() => undefined),
    new Promise((resolve) => { setTimeout(resolve, REVOKE_TIMEOUT_MS); }),
  ]);
  if (!userId) return;
  removeUnsavedText(userId);
  clearRecentResults(userId);
  forgetFeedSearch(userId);
  useTopicKindStore.getState().clearKinds();
  await clearAccountListCache(userId).catch(() => {
    // Signing out must not fail because browser storage is unavailable.
  });
}
