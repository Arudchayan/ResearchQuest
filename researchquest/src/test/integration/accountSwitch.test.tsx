import { act, render, screen, waitFor } from "@testing-library/react";
import type { Session } from "@supabase/supabase-js";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "../../App";
import { ideaBoardPlaces } from "../../components/ideas/useIdeaBoardRoute";
import { ideaEditKey, unsavedIdeaEdits, holdIdeaEdit } from "../../components/ideas/ideaEditGuard";
import { useFocusRecording } from "../../components/focus/focusRecording";
import { loadFeedFilters, saveFeedFilters, UNFILTERED } from "../../lib/feedFilters";
import { getStaleKeysSnapshot, markStaleKeys } from "../../lib/idbCache";
import { readRecentResults, writeRecentResults } from "../../lib/paletteRecents";
import { topicPlaces } from "../../lib/paperTopicOrigin";
import { openClash, saveRow, waitingSaves } from "../../lib/rowSaves";
import { NOTES } from "../../lib/rowTables";
import { useQuestFailures } from "../../lib/topicQuests";
import { useActivityStore } from "../../store/activityStore";
import { useBackupStore } from "../../store/backupStore";
import { useFocusTimerStore } from "../../store/focusTimerStore";
import { useGamificationStore } from "../../store/gamificationStore";
import { useLibraryPagingStore } from "../../store/libraryPagingStore";
import { useLibraryStore } from "../../store/libraryStore";
import { useRouteLookupStore } from "../../store/routeLookupStore";
import { useShellStore } from "../../store/shellStore";
import { useTasksStore } from "../../store/tasksStore";
import { useTodayPlanStore } from "../../store/todayPlanStore";
import { useTopicsStore } from "../../store/topicsStore";
import { readNoteDraft, writeNoteDraft } from "../../utils/noteDraft";
import { createDatabase, installDatabase, OFFLINE, type Database } from "../mocks/database";
import { mockSupabaseClient } from "../mocks/supabase";

const stores = {
  useActivityStore, useBackupStore, useFocusRecording, useFocusTimerStore, useGamificationStore, useLibraryPagingStore,
  useLibraryStore, useQuestFailures, useRouteLookupStore, useShellStore, useTasksStore, useTodayPlanStore, useTopicsStore,
};
/** Every store as text, to search for one account's words and ids. */
const everything = () => JSON.stringify(Object.values(stores).map((store) => store.getState()));

const at = "2026-12-01T00:00:00+00:00";
function rowsOf(user: string, word: string) {
  const row = (id: string, values: object) => ({ id: `${user}-${id}`, user_id: user, created_at: at, updated_at: at, ...values });
  return {
    user_profiles: [{ id: user, display_name: word, total_xp: 0, current_level: 1, streak_freeze_tokens: 0, rest_days: 0, active_boost: null }],
    notes: [row("note", { title: `${word} note`, markdown_body: `${word} body`, tags: [], linked_entity_ids: [], archived_at: null })],
    papers: [row("paper", { title: `${word} paper`, authors: [], status: "To Read", topic_ids: [] })],
    ideas: [row("idea", { title: `${word} idea`, description: word, stage: "Seed", linked_note_ids: [], linked_paper_ids: [], stage_history: [] })],
    tasks: [row("task", { title: `${word} task`, completed: false, priority: "medium", subtasks: [] })],
    topics: [row("topic", { name: `${word} topic`, description: word, topic_notes: [{ count: 0 }], topic_papers: [{ count: 0 }], topic_ideas: [{ count: 0 }] })],
  };
}

let database: Database;
let announce: (event: string, session: Session | null) => void;
const signIn = async (user: string, word: string) => {
  installDatabase(database, user);
  await act(async () => announce("SIGNED_IN", { user: { id: user } } as Session));
  await waitFor(() => expect(useLibraryStore.getState().notes[0]?.title).toBe(`${word} note`), { timeout: 10_000 });
  await waitFor(() => expect(useTopicsStore.getState().topics[0]?.name).toBe(`${word} topic`));
  await waitFor(() => expect(useTasksStore.getState().tasks[0]?.title).toBe(`${word} task`));
};
const signOut = () => act(async () => {
  mockSupabaseClient.auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
  announce("SIGNED_OUT", null);
});

beforeEach(async () => {
  localStorage.clear();
  window.history.replaceState({}, "", "/");
  const [a, b] = [rowsOf("user-a", "Aurora"), rowsOf("user-b", "Birch")] as [Record<string, object[]>, Record<string, object[]>];
  database = createDatabase(Object.fromEntries(Object.keys(a).map((table) => [table, [...a[table]!, ...b[table]!]])));
  mockSupabaseClient.auth.onAuthStateChange.mockImplementation((callback) => {
    announce = callback;
    return { data: { subscription: { unsubscribe: vi.fn() } } };
  });
  render(<App />);
  await signIn("user-a", "Aurora");
});

/** One of everything the app remembers while someone works. */
async function work() {
  const { notes, ideas } = useLibraryStore.getState();
  await act(async () => {
    useLibraryStore.setState({ selectedNote: notes[0], selectedIdea: ideas[0], selectedPaper: useLibraryStore.getState().papers[0] });
    useTasksStore.setState({ selectedTask: useTasksStore.getState().tasks[0] });
    useTopicsStore.setState({ selectedTopic: useTopicsStore.getState().topics[0] });
    useRouteLookupStore.getState().setUnavailable({ resource: "notes", id: "user-a-gone" });
    useTodayPlanStore.getState().pin("user-a-task");
    useTodayPlanStore.getState().setPendingFocusTaskId("user-a-task");
    useFocusTimerStore.getState().start({ selectedTarget: { type: "task", id: "user-a-task", title: "Aurora task" } as never, sessionLength: 1500 });
    useFocusRecording.setState({ receipt: { userId: "user-a" } as never });
    useQuestFailures.setState({ "user-a-quest": 1 });
    writeRecentResults("user-a", ["note:user-a-note"]);
    saveFeedFilters("user-a", { ...UNFILTERED, q: "Aurora search" });
    markStaleKeys("list:notes:user-a");
    topicPlaces.set("user-a-topic", { top: 1, expanded: {} });
    ideaBoardPlaces.set("user-a", { searchQuery: "Aurora" } as never);
    const values = { title: "Aurora edit", description: "", stage: "Seed" as const, success: "", falsification: "", reviewDate: "" };
    holdIdeaEdit(ideaEditKey("user-a", "user-a-idea"), { edit: values, base: { ...values, title: "Aurora idea" } });
    writeNoteDraft("user-a", "user-a-note", { title: "Aurora note", content: "Aurora draft", base: { title: "", content: "" } });
    toast("Aurora note deleted", { action: { label: "Undo", onClick: vi.fn() } });
    database.intercept = ({ kind }) => (kind === "update" ? OFFLINE : undefined);
    await saveRow(NOTES, { id: "user-a-note", userId: "user-a", changes: { markdown_body: "Aurora offline edit" } });
    database.intercept = undefined;
  });
  expect(waitingSaves()).toBe(1);
  expect(await screen.findByText("Aurora note deleted")).toBeInTheDocument();
}

describe("changing accounts in one tab", () => {
  it("leaves nothing of the first account in memory or on screen", async () => {
    await work();
    await signOut();
    // Before anyone else signs in, and not only once their data arrives.
    expect(everything()).not.toMatch(/Aurora|user-a/);

    await signIn("user-b", "Birch");
    expect(everything()).not.toMatch(/Aurora|user-a/);
    await waitFor(() => expect(document.body.textContent).not.toMatch(/Aurora/));
    expect(window.location.pathname).toBe("/");
    expect([waitingSaves(), openClash("notes", "user-a-note"), topicPlaces.size, ideaBoardPlaces.get("user-a")])
      .toEqual([0, undefined, 0, undefined]);
    expect(getStaleKeysSnapshot().join()).not.toContain("user-a");
    expect([unsavedIdeaEdits("user-b"), readRecentResults("user-b"), loadFeedFilters("user-b").q]).toEqual([[], null, ""]);
    expect(readNoteDraft("user-b", "user-a-note")).toBeNull();
  }, 30_000);

  it("does so without a sign-out in between", async () => {
    await work();
    await signIn("user-b", "Birch");
    expect(everything()).not.toMatch(/Aurora|user-a/);
  }, 30_000);

  it("gives the first account its unsaved work back when it returns", async () => {
    await work();
    await signOut();
    await signIn("user-b", "Birch");
    await signOut();
    await signIn("user-a", "Aurora");
    await waitFor(() => expect(database.row("notes", "user-a-note")!.markdown_body).toBe("Aurora offline edit"));
    expect(unsavedIdeaEdits("user-a")).toEqual([["user-a-idea", expect.objectContaining({ edit: expect.objectContaining({ title: "Aurora edit" }) })]]);
    expect(readNoteDraft("user-a", "user-a-note")?.content).toBe("Aurora draft");
    expect(useFocusTimerStore.getState()).toMatchObject({ status: "paused", selectedTarget: { title: "Aurora task" } });
  }, 45_000);
});
