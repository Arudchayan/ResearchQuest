import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { demo, DEMO_FIRST_RUN_PATH, DEMO_RECOVERY_STORAGE_KEY, DEMO_TABLES_STORAGE_KEY } from "./demo";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

/** Runtime flag so contributors can enter demo without rebuilding. */
export const DEMO_MODE_STORAGE_KEY = "rq_demo_mode";

function hasRuntimeDemoFlag(): boolean {
  try {
    return (
      typeof localStorage !== "undefined" &&
      localStorage.getItem(DEMO_MODE_STORAGE_KEY) === "1"
    );
  } catch {
    return false;
  }
}

export const isDemoMode =
  import.meta.env.VITE_DEMO_MODE === "1" ||
  import.meta.env.VITE_USE_DEMO === "1" ||
  hasRuntimeDemoFlag();

/** Enter demo and land on the seeded first-run topic — never the dashboard.
 *
 * Callers with unsaved drafts pass `hasUnsavedChanges: true` so the reload
 * does not discard work without confirmation. Callers preserving a deep link
 * (e.g. a Learning Platform task handoff) pass the destination path as the
 * first argument. Returns `true` when navigation was triggered, `false` when
 * the user aborted.
 */
export function enableDemoModeAndReload(
  pathOrOptions:
    | string
    | { hasUnsavedChanges?: boolean; confirmMessage?: string } = DEMO_FIRST_RUN_PATH,
  maybeOptions?: { hasUnsavedChanges?: boolean; confirmMessage?: string },
): boolean {
  const path =
    typeof pathOrOptions === "string" ? pathOrOptions : DEMO_FIRST_RUN_PATH;
  const options =
    typeof pathOrOptions === "string" ? maybeOptions : pathOrOptions;
  if (
    options?.hasUnsavedChanges === true &&
    typeof window !== "undefined" &&
    typeof window.confirm === "function"
  ) {
    const confirmed = window.confirm(
      options.confirmMessage ??
        "Entering the demo workspace reloads the app and discards unsaved changes. Continue?",
    );
    if (!confirmed) return false;
  }
  try {
    localStorage.setItem(DEMO_MODE_STORAGE_KEY, "1");
  } catch {
    // Ignore quota / private-mode errors; navigation still attempts demo.
  }
  // Callers supply only same-origin app routes; guard this public helper too.
  const destination =
    path.startsWith("/") && !path.startsWith("//")
      ? path
      : DEMO_FIRST_RUN_PATH;
  window.location.assign(destination);
  return true;
}

/** Exit demo and land on the live workspace (no dead-end loop). */
export function disableDemoModeAndReload(nextPath = "/"): void {
  try {
    localStorage.removeItem(DEMO_MODE_STORAGE_KEY);
    localStorage.removeItem(DEMO_TABLES_STORAGE_KEY);
    // Leaving the demo promises removal, so a preserved unreadable copy goes too.
    localStorage.removeItem(DEMO_RECOVERY_STORAGE_KEY);
  } catch {
    // Ignore private-mode errors; navigation still leaves demo when the
    // build-time flag is off.
  }
  window.location.assign(nextPath);
}

export const hasSupabaseConfig =
  isDemoMode || Boolean(supabaseUrl && supabaseAnonKey);

export const supabaseConfigErrorMessage = isDemoMode
  ? "Running in demo mode with a local seeded workspace"
  : "Missing Supabase environment variables";

if (typeof console !== "undefined") {
  if (isDemoMode) {
    console.warn(
      "[RQ] Demo mode: seeded local workspace, no live Supabase backend — data stays on this device.",
    );
  } else if (!hasSupabaseConfig) {
    console.error(
      `[RQ] NO_BACKEND: ${supabaseConfigErrorMessage}. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY, or enter demo mode for the seeded workspace.`,
    );
  }
}

type Client = Omit<SupabaseClient, "storage">;

/** Resolved on use, so modules that import the client can load before the demo has. */
const demoClient = () => new Proxy({} as Client, {
  get: (_, property) => Reflect.get(demo().demoSupabase, property) as unknown,
});

const liveClient = (): Client => createClient(
  hasSupabaseConfig ? supabaseUrl : "https://missing-supabase-config.invalid",
  hasSupabaseConfig ? supabaseAnonKey : "missing-supabase-anon-key",
  { auth: { persistSession: true, autoRefreshToken: true } },
);

export const supabase: Client = isDemoMode ? demoClient() : liveClient();
