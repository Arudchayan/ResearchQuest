// @vitest-environment jsdom
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "../..");
const STORE = /\bcreate(<[^\n]+>)?\(\)?\(/;
// A map or set that starts with contents is a lookup table; one that starts empty is filled later.
const MODULE_STATE = /^(?:export )?(?:let |const \w+(?:: (?!Readonly)[^=]+)? = new (?:Map|Set|WeakMap)(?:<.*>)?\(\))/m;

/** Module state that says nothing about the signed-in account, or is only reachable with its id. */
const DEVICE_STATE: Record<string, string> = {
  "components/focus/focusSessionGuard.ts": "event wiring",
  "components/focus/focusTabLease.ts": "whether the page is closing",
  "components/focus/focusUtils.ts": "the account the timer is bound to, set by App",
  "components/layout/OnboardingGuide.tsx": "tips dismissed on this device",
  "components/settings/DeferredDataManagementDialog.tsx": "a loaded chunk",
  "hooks/useFeedItems.ts": "a counter",
  "lib/demoSupabase.ts": "the demo's own database",
  "lib/historyScroll.ts": "a counter",
  "lib/keptEdits.ts": "cleared by the save ledger",
  "lib/lazyWithReload.ts": "a page reload",
  "lib/offlinePins.ts": "listeners",
  "lib/paperShareTarget.ts": "a share opened before signing in, handed on once",
  "lib/prefetchChunks.ts": "loaded chunks",
  "lib/rowRevisions.ts": "cleared by the save ledger",
  "lib/softNavigation.ts": "listeners",
  "lib/unsavedText.ts": "open forms, gone when they unmount",
  "store/appStore.ts": "a merged view of the other stores",
  "store/focusTimerStore.ts": "swapped by bindFocusAccount",
  "store/onboardingTipsStore.ts": "tips dismissed on this device",
  "store/topicKindStore.ts": "topic ids and kinds, cleared by signing out",
  "utils/alerts.ts": "an audio context",
  "utils/paperUtils.ts": "weak keys",
};

const sources = readdirSync(root, { recursive: true, encoding: "utf8" })
  .filter((file) => /\.tsx?$/.test(file) && !file.startsWith("test/"));

describe("state that outlives a component", () => {
  it("is dropped when the account changes, or is listed as not belonging to one", () => {
    const forgotten = sources.filter((file) => {
      const source = readFileSync(join(root, file), "utf8");
      const holdsState = (/from "zustand"/.test(source) && STORE.test(source)) || MODULE_STATE.test(source);
      return holdsState && !/^\s*(resetOnAccountChange|onAccountChange)\(/m.test(source);
    }).map((file) => relative(root, join(root, file)));
    expect(forgotten.sort()).toEqual(Object.keys(DEVICE_STATE).sort());
  });
});
