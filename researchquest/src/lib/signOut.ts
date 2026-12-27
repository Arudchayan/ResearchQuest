import { forgetFeedSearch } from "./feedFilters";
import { clearAccountListCache } from "./idbCache";
import { clearRecentResults } from "./paletteRecents";
import { supabase } from "./supabase";
import { removeUnsavedText } from "./unsavedText";
import { useTopicKindStore } from "../store/topicKindStore";

/** Browser storage that does not answer must not keep the user signed in. */
const CLEAR_TIMEOUT_MS = 2000;

interface StoredSession {
  access_token?: string;
  refresh_token?: string;
  expires_at?: number;
}

/**
 * Take the session out of browser storage, where the client and every other tab
 * read it. The client's own `signOut` first renews a session that has expired,
 * which offline takes half a minute during which the user is still signed in.
 * The demo client keeps no session, and a real one behind it is left alone.
 */
function takeSession(): StoredSession | null {
  const { storageKey } = supabase.auth as unknown as { storageKey?: string };
  if (!storageKey) return null;
  try {
    const session = JSON.parse(localStorage.getItem(storageKey) ?? "null") as StoredSession | null;
    localStorage.removeItem(storageKey);
    return session;
  } catch {
    return null;
  }
}

/** Tell the server, so that a copy of the session stops working too. */
async function revoke({ access_token: token, refresh_token: refresh, expires_at: expiry = 0 }: StoredSession) {
  let current = token;
  if (expiry * 1000 <= Date.now()) {
    // Only a live token can end its session. Asked for here, because the client would sign back in with it.
    const reply = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
      method: "POST",
      headers: { apikey: import.meta.env.VITE_SUPABASE_ANON_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: refresh }),
    });
    current = ((await reply.json()) as StoredSession).access_token;
  }
  if (current) await supabase.auth.admin.signOut(current, "local");
}

/**
 * Sign out on purpose. Text that is not stored goes, so ask first
 * (`useSignOut`). The automatic list copies, recent results and the typed Feeds
 * search go too, so the next person to use this browser cannot read them from
 * storage. Pinned records were kept by choice and stay, as the pin controls say.
 * An expired session does not come through here, so its copies still open
 * quickly after signing back in.
 *
 * All of that is done before the sign-in screen shows, because the user may
 * close the tab as soon as it does, and none of it waits for the server.
 */
export async function signOutOfWorkspace(userId: string | undefined): Promise<void> {
  const session = takeSession();
  if (userId) {
    for (const clear of [removeUnsavedText, clearRecentResults, forgetFeedSearch]) {
      try {
        clear(userId);
      } catch {
        // Signing out must not fail because browser storage is unavailable.
      }
    }
    useTopicKindStore.getState().clearKinds();
    await Promise.race([
      clearAccountListCache(userId).catch(() => undefined),
      new Promise((resolve) => { setTimeout(resolve, CLEAR_TIMEOUT_MS); }),
    ]);
  }
  await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
  if (session) void revoke(session).catch(() => undefined);
}
