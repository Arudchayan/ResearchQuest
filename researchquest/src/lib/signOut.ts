import { forgetFeedSearch } from "./feedFilters";
import { clearAccountListCache } from "./idbCache";
import { clearRecentResults } from "./paletteRecents";
import { clearSearchPresets } from "./searchPresets";
import { logger } from "../utils/logger";
import { supabase } from "./supabase";

/**
 * Sign out on purpose. The automatic list copies, recent results, saved searches and typed Feeds search go too, so the next person to
 * use this browser cannot read them from storage. Pinned records were kept by
 * choice and stay, as the pin controls say. An expired session does not come
 * through here, so its copies still open quickly after signing back in.
 */
export async function signOutOfWorkspace(userId: string | undefined): Promise<{ savedSearchCleanupFailed: true } | undefined> {
  // Sign out first: that stops the list reads that would write new copies.
  const { error } = await supabase.auth.signOut();
  if (error || !userId) return;
  clearRecentResults(userId);
  const savedSearchCleanupFailed = !clearSearchPresets(userId);
  if (savedSearchCleanupFailed) {
    logger.error("Signed out, but browser-local saved searches could not be cleared.");
    void import("sonner").then(({ toast }) => toast.warning("Signed out, but saved searches could not be cleared. Clear this site’s browser data on shared devices.")).catch(() => {});
  }
  forgetFeedSearch(userId);
  await clearAccountListCache(userId).catch(() => {
    // Signing out must not fail because browser storage is unavailable.
  });
  return savedSearchCleanupFailed ? { savedSearchCleanupFailed: true } : undefined;
}
