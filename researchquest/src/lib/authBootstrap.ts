/** Whether this browser holds a session, without waiting for the client to read and check it. */
export function hasStoredSession(): boolean {
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      if (/^sb-.+-auth-token$/.test(localStorage.key(i) ?? "")) return true;
    }
  } catch {
    // Storage is blocked, so there is no session to come back to either.
  }
  return false;
}

type AuthIdentity = {
  id: string;
  email?: string;
} | null;

/**
 * Same signed-in person. Supabase announces the user again on every token
 * refresh, for example when the tab regains focus; nothing should reload then.
 */
export function isSameAuthIdentity(
  current: AuthIdentity,
  next: AuthIdentity,
): boolean {
  if (current === next) return true;
  if (!current || !next) return false;
  return current.id === next.id && (current.email ?? "") === (next.email ?? "");
}
