/**
 * What the app may know about the demo without loading it. The client and its
 * sample records are 58 KB that only a demo visitor needs: `loadDemo` fetches
 * them before the workspace starts, and `demo()` reaches them afterwards.
 */
export const DEMO_USER_ID = "demo-user-0001";

export const DEMO_FIRST_RUN_TOPIC_ID = "topic-ai-agents";
/** Entering the demo opens this topic: papers, notes and an idea with evidence on both sides. */
export const DEMO_FIRST_RUN_PATH = `/topics/${DEMO_FIRST_RUN_TOPIC_ID}`;

export const DEMO_TABLES_STORAGE_KEY = "rq_demo_tables_v1";
/** Where an unreadable original is kept so it can still be recovered by hand. */
export const DEMO_RECOVERY_STORAGE_KEY = "rq_demo_tables_v1_recovered";

type DemoModule = typeof import("./demoSupabase");
type DemoWorkspace = Pick<
  DemoModule,
  | "demoSupabase"
  | "readDemoBadges"
  | "reloadDemoTablesFromStorage"
  | "readDemoProjectBackupPair"
  | "restoreDemoProjectBackupPair"
  | "clearPersistedDemoTables"
  | "resetDemoTablesToSeed"
  | "getDemoStorageStatus"
  | "subscribeDemoStorage"
  | "dismissDemoRecoveryNotice"
>;

let workspace: DemoWorkspace | null = null;

/** Called once by the demo client as it loads. */
export function provideDemo(loaded: DemoWorkspace): void {
  workspace = loaded;
}

export const loadDemo = (): Promise<unknown> => import("./demoSupabase");

/** Only valid in demo mode, once `loadDemo` has resolved. */
export function demo(): DemoWorkspace {
  if (!workspace) throw new Error("The demo workspace has not loaded.");
  return workspace;
}
