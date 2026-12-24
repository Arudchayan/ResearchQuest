import { forgetFeedSearch } from "./feedFilters";
import { clearAccountListCache } from "./idbCache";
import { clearRecentResults } from "./paletteRecents";
import { clearSearchPresets } from "./searchPresets";
import { supabase } from "./supabase";

/**
 * Sign out on purpose. The automatic list copies, recent results, saved searches and typed Feeds search go too, so the next person to
 * use this browser cannot read them from storage. Pinned records were kept by
 * choice and stay, as the pin controls say. An expired session does not come
 * through here, so its copies still open quickly after signing back in.
 */
export async function signOutOfWorkspace(userId: string | undefined): Promise<void> {
  // Sign out first: that stops the list reads that would write new copies.
  const { error } = await supabase.auth.signOut();
  if (error || !userId) return;
  clearRecentResults(userId);
  clearSearchPresets(userId);
  forgetFeedSearch(userId);
  await clearAccountListCache(userId).catch(() => {
    // Signing out must not fail because browser storage is unavailable.
  });
}
