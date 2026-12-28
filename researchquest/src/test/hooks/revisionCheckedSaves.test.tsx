import { act, renderHook } from "@testing-library/react";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useIdeas } from "../../hooks/useIdeas";
import { useNotes } from "../../hooks/useNotes";
import { usePapers } from "../../hooks/usePapers";
import { useTasks } from "../../hooks/useTasks";
import { useTopics } from "../../hooks/useTopics";
import {
  openClash, resetSaves, resumeKeptEdits, saveState, showUnsettledEdits, unsettledCount, waitingSaves,
} from "../../lib/rowSaves";
import { ROW_TABLES } from "../../lib/rowTables";
import { useAppStore } from "../../store/appStore";
import { createDatabase, holdRequests, installDatabase, OFFLINE, REJECTED, type Database, type Row } from "../mocks/database";
import { mockSupabaseClient } from "../mocks/supabase";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn(), dismiss: vi.fn() } }));
vi.mock("../../utils/gamification", async (original) => ({
  ...(await original<object>()), awardXP: vi.fn().mockResolvedValue(null), notifyGamificationResult: vi.fn(),
}));

const stamps = { user_id: "user-1", created_at: "2026-12-01T00:00:00+00:00", updated_at: "2026-12-01T00:00:00.123456+00:00" };
const NOTE = { id: "n", title: "Note", markdown_body: "Body #kept", tags: ["kept", "assigned"], linked_entity_ids: ["p1"], archived_at: null, ...stamps };
const PAPER = { id: "p", title: "Paper", authors: ["A"], abstract: "Old", status: "To Read", topic_ids: [], doi: null, source_url: null, ...stamps };
const IDEA = {
  id: "i", title: "Idea", description: "Old", stage: "Seed", linked_note_ids: ["n1"], linked_paper_ids: ["p1"],
  evidence_annotations: { n1: { stance: "supports" } }, stage_history: [], ...stamps,
};
const TASK = { id: "t", title: "Task", description: "Old", priority: "medium", completed: false, subtasks: [], ...stamps };
const TOPIC = { id: "c", name: "Topic", description: "Old", kind: null, ...stamps };

let database: Database;
const state = () => useAppStore.getState();
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

function setOnline(online: boolean) {
  Object.defineProperty(navigator, "onLine", { configurable: true, value: online });
  window.dispatchEvent(new Event(online ? "online" : "offline"));
}

beforeEach(() => {
  resetSaves();
  localStorage.clear();
  vi.clearAllMocks();
  Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
  database = createDatabase({ notes: [NOTE], papers: [PAPER], ideas: [IDEA], tasks: [TASK], topics: [TOPIC] });
  installDatabase(database);
  const copy = <T,>(row: object) => structuredClone(row) as T;
  useAppStore.setState({
    notes: [copy(NOTE)], papers: [copy(PAPER)], ideas: [copy(IDEA)], tasks: [copy(TASK)],
    topics: [copy({ ...TOPIC, note_count: 2, paper_count: 0, idea_count: 0 })],
    selectedNote: null, selectedPaper: null, selectedIdea: null, selectedTask: null, selectedTopic: null,
  });
});

type Update = (id: string, updates: object) => Promise<boolean>;
const ENTITIES: [string, string, string, string, () => Update][] = [
  ["notes", "n", "markdown_body", "title", () => useNotes("user-1").updateNote as Update],
  ["papers", "p", "abstract", "title", () => usePapers("user-1").updatePaper as Update],
  ["ideas", "i", "description", "title", () => useIdeas("user-1").updateIdea as Update],
  ["tasks", "t", "description", "title", () => useTasks("user-1", { owner: false }).updateTask as Update],
  ["topics", "c", "description", "name", () => useTopics("user-1", { owner: false }).updateTopic as Update],
];

describe.each(ENTITIES)("an edit to %s made on a revision that has moved on", (table, id, text, name, hook) => {
  const shown = () => (state()[table as "notes"] as unknown as Row[]).find((row) => row.id === id)!;

  it("does not replace the other device's text", async () => {
    const { result } = renderHook(hook);
    database.edit(table, id, { [text]: "Theirs" });
    let ok = true;
    await act(async () => { ok = await result.current(id, { [text]: "Mine" }); });

    expect(ok).toBe(false);
    expect(database.row(table, id)![text]).toBe("Theirs");
    expect(shown()[text]).toBe("Theirs");
    expect(openClash(table, id)).toMatchObject({ mine: { [text]: "Mine" }, theirs: { [text]: "Theirs" }, fields: [text] });
  });

  it("keeps both edits when they changed different fields", async () => {
    const { result } = renderHook(hook);
    database.edit(table, id, { [name]: "Theirs" });
    let ok = false;
    await act(async () => { ok = await result.current(id, { [text]: "Mine" }); });

    expect(ok).toBe(true);
    expect(database.row(table, id)).toMatchObject({ [name]: "Theirs", [text]: "Mine" });
    expect(shown()).toMatchObject({ [name]: "Theirs", [text]: "Mine", updated_at: database.row(table, id)!.updated_at });
  });

  it("saves twice in a row on the revision the first save returned", async () => {
    const { result } = renderHook(hook);
    await act(async () => { await Promise.all([result.current(id, { [text]: "One" }), result.current(id, { [text]: "Two" })]); });

    expect(database.row(table, id)![text]).toBe("Two");
    expect(database.sent("update", table)).toHaveLength(2);
    expect(database.sent("select", table)).toHaveLength(0);
  });

  it("holds an edit made offline, then saves it when the connection returns", async () => {
    const { result } = renderHook(hook);
    act(() => setOnline(false));
    await act(async () => { await result.current(id, { [text]: "Mine" }); });
    expect(shown()[text]).toBe("Mine");
    expect(saveState(table, id)).toBe("waiting");
    expect(database.sent("update", table)).toHaveLength(0);

    act(() => setOnline(true));
    await settle();
    expect(database.row(table, id)![text]).toBe("Mine");
    expect(saveState(table, id)).toBe("idle");
    expect(shown().updated_at).toBe(database.row(table, id)!.updated_at);
  });
});

describe("records of another account", () => {
  it.each(ENTITIES)("does not write to %s it cannot own", async (table, id, text, _name, hook) => {
    Object.assign(database.row(table, id)!, { user_id: "user-2" });
    const { result } = renderHook(hook);
    await act(async () => { expect(await result.current(id, { [text]: "Mine" })).toBe(false); });
    expect(database.row(table, id)![text]).toBe(table === "notes" ? NOTE.markdown_body : "Old");
  });
});

describe("one ledger for every view", () => {
  it("shows the stored title after two views' saves of one note are both refused", async () => {
    const held = holdRequests(database, ({ kind }) => kind === "update");
    const [list, editor] = [renderHook(() => useNotes("user-1")), renderHook(() => useNotes("user-1"))];
    let saves!: Promise<boolean>[];
    await act(async () => {
      saves = [list.result.current.updateNote("n", { title: "A" }), editor.result.current.updateNote("n", { title: "B" })];
    });
    expect(state().notes[0]?.title).toBe("B");
    await act(async () => { held[0]!(REJECTED); await saves[0]; });
    expect(state().notes[0]?.title).toBe("B");
    await act(async () => { held[1]!(REJECTED); await saves[1]; });
    expect(state().notes[0]?.title).toBe("Note");
  });

  it("ignores a reply that arrives after the account changed, and keeps the edit for its owner", async () => {
    const held = holdRequests(database, ({ kind }) => kind === "update");
    const { result } = renderHook(() => useNotes("user-1"));
    await act(async () => { void result.current.updateNote("n", { title: "Mine" }); });
    act(() => {
      resetSaves();
      useAppStore.setState({ notes: [] });
    });
    await act(async () => { held[0]!({ data: [{ id: "n", updated_at: "2026-12-21T00:00:00+00:00" }], error: null, status: 200 }); });
    expect(state().notes).toEqual([]);
    expect(saveState("notes", "n")).toBe("idle");
    expect([unsettledCount("user-1"), unsettledCount("user-2")]).toEqual([1, 0]);
  });
});

describe("merging with another device", () => {
  it("adds and removes only this device's own links and tags", async () => {
    const { result } = renderHook(() => useNotes("user-1"));
    database.edit("notes", "n", { linked_entity_ids: ["p1", "theirs"] });
    await act(async () => { await result.current.updateNote("n", { linked_entity_ids: ["mine"] }); });
    expect(database.row("notes", "n")!.linked_entity_ids).toEqual(["theirs", "mine"]);
  });

  it("keeps access links that two devices added to one paper", async () => {
    const link = (label: string) => ({ label, url: `https://example.com/${label}` });
    database.edit("papers", "p", { access_links: [link("old")] });
    useAppStore.setState({ papers: [structuredClone(database.row("papers", "p")) as never] });
    const { result } = renderHook(() => usePapers("user-1"));
    database.edit("papers", "p", { access_links: [link("old"), link("theirs")] });
    await act(async () => { await result.current.updatePaper("p", { access_links: [link("mine")] }); });
    expect(database.row("papers", "p")!.access_links).toEqual([link("theirs"), link("mine")]);
  });

  it("takes hashtags from the text and leaves assigned tags alone", async () => {
    const { result } = renderHook(() => useNotes("user-1"));
    database.edit("notes", "n", { tags: ["kept", "assigned", "theirs"] });
    await act(async () => { await result.current.updateNote("n", { markdown_body: "Body #new" }); });
    expect(database.row("notes", "n")!.tags).toEqual(["new", "assigned", "theirs"]);
  });

  it("merges evidence notes by linked record, and never sends a map without the other device's", async () => {
    const { result } = renderHook(() => useIdeas("user-1"));
    database.edit("ideas", "i", { evidence_annotations: { n1: { stance: "supports" }, p1: { stance: "challenges" } } });
    await act(async () => {
      await result.current.updateIdea("i", { evidence_annotations: { n1: { stance: "supports", rationale: "Because" } } });
    });
    expect(database.row("ideas", "i")!.evidence_annotations).toEqual({
      n1: { stance: "supports", rationale: "Because" }, p1: { stance: "challenges" },
    });
  });

  it("keeps the evidence two devices added for different sources, with its place and quotation", async () => {
    const { result } = renderHook(() => useIdeas("user-1"));
    database.edit("ideas", "i", {
      linked_paper_ids: ["p1", "p2"], evidence_annotations: { n1: { stance: "supports" }, p2: { stance: "challenges", locator: "p. 9" } },
    });
    await act(async () => {
      const annotation = { stance: "supports" as const, rationale: "Because", locator: "p. 4", quote: "We found." };
      expect(await result.current.updateIdea("i", { evidence_change: { kind: "paper", use: "p3", annotation } })).toBe(true);
    });
    expect(database.row("ideas", "i")).toMatchObject({
      linked_paper_ids: ["p1", "p2", "p3"],
      evidence_annotations: {
        n1: { stance: "supports" },
        p2: { stance: "challenges", locator: "p. 9" },
        p3: { stance: "supports", rationale: "Because", locator: "p. 4", quote: "We found." },
      },
    });
    expect(state().ideas[0]).toMatchObject(database.row("ideas", "i")!);
  });

  describe("a new idea with evidence", () => {
    const annotation = { stance: "supports" as const, rationale: "Because", locator: "p. 4", quote: "We found." };
    /** save_idea_with_links, with or without the migration that keeps the place and quotation. */
    const answerCreate = (keepsPlace: boolean) => mockSupabaseClient.rpc.mockImplementation((async (_name: string, args: Row) => {
      const { stance, rationale } = annotation;
      const row = { ...IDEA, id: "new", title: args.p_title, linked_note_ids: [], linked_paper_ids: args.p_linked_paper_ids,
        evidence_annotations: { p1: keepsPlace ? annotation : { stance, rationale } } };
      database.tables.ideas!.push(row as unknown as Row);
      return { data: structuredClone(row), error: null };
    }) as never);
    const create = async () => {
      const { result } = renderHook(() => useIdeas("user-1"));
      let idea: Awaited<ReturnType<typeof result.current.createIdea>> = null;
      await act(async () => {
        idea = await result.current.createIdea({ title: "New", evidence_change: { kind: "paper", use: "p1", annotation } });
      });
      return idea;
    };

    it("is stored in one request", async () => {
      answerCreate(true);
      expect(await create()).toMatchObject({ id: "new", linked_paper_ids: ["p1"], evidence_annotations: { p1: annotation } });
      expect(mockSupabaseClient.rpc).toHaveBeenCalledWith("save_idea_with_links", expect.objectContaining({
        p_title: "New", p_linked_paper_ids: ["p1"], p_details: { evidence_annotations: { p1: annotation } },
      }));
      expect(database.sent("update", "ideas")).toHaveLength(0);
    });

    it("keeps its place and quotation in a database that does not have the migration yet", async () => {
      answerCreate(false);
      expect(await create()).toMatchObject({ evidence_annotations: { p1: annotation } });
      expect(database.row("ideas", "new")!.evidence_annotations).toEqual({ p1: annotation });
    });

    it("says so when they could not be stored", async () => {
      answerCreate(false);
      database.intercept = ({ kind }) => (kind === "update" ? REJECTED : undefined);
      expect(await create()).toMatchObject({ evidence_annotations: { p1: { stance: "supports", rationale: "Because" } } });
      expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("Failed to update idea"));
    });
  });

  it("keeps evidence added offline for two sources beside what another device added", async () => {
    const { result } = renderHook(() => useIdeas("user-1"));
    act(() => setOnline(false));
    for (const use of ["p2", "p3"]) {
      await act(async () => { await result.current.updateIdea("i", { evidence_change: { kind: "paper", use, annotation: { stance: "challenges" } } }); });
    }
    database.edit("ideas", "i", { linked_note_ids: ["n1", "n2"], evidence_annotations: { n1: { stance: "supports" }, n2: { quote: "Q" } } });
    act(() => setOnline(true));
    await settle();
    expect(database.row("ideas", "i")).toMatchObject({
      linked_note_ids: ["n1", "n2"], linked_paper_ids: ["p1", "p2", "p3"],
      evidence_annotations: { n1: { stance: "supports" }, n2: { quote: "Q" }, p2: { stance: "challenges" }, p3: { stance: "challenges" } },
    });
  });

  it("asks which version to keep when two devices judged one source differently", async () => {
    const { result } = renderHook(() => useIdeas("user-1"));
    database.edit("ideas", "i", { evidence_annotations: { n1: { stance: "challenges" } } });
    await act(async () => {
      expect(await result.current.updateIdea("i", { evidence_change: { annotate: "n1", annotation: { stance: "supports", locator: "p. 4" } } })).toBe(false);
    });
    expect(database.row("ideas", "i")!.evidence_annotations).toEqual({ n1: { stance: "challenges" } });
    expect(openClash("ideas", "i")).toMatchObject({
      mine: { evidence_annotations: { n1: { stance: "supports", locator: "p. 4" } } }, fields: ["evidence_annotations"],
    });
  });

  it("reads the evidence notes first when the list never loaded them", async () => {
    useAppStore.setState({ ideas: [{ ...structuredClone(IDEA), evidence_annotations: undefined } as never] });
    const { result } = renderHook(() => useIdeas("user-1"));
    await act(async () => { await result.current.updateIdea("i", { evidence_annotations: { p1: { stance: "challenges" } } }); });
    expect(database.row("ideas", "i")!.evidence_annotations).toEqual({ n1: { stance: "supports" }, p1: { stance: "challenges" } });
  });

  it("appends a stage move to the history as it is stored now", async () => {
    const theirs = { from: "Seed", to: "Seed", at: "2026-12-05T00:00:00Z" };
    const { result } = renderHook(() => useIdeas("user-1"));
    database.edit("ideas", "i", { stage_history: [theirs] });
    await act(async () => { await result.current.updateIdea("i", { stage: "Developing", stage_change_reason: " Read more " }, "Seed"); });
    const { stage_history, ...row } = database.row("ideas", "i")!;
    expect(stage_history).toEqual([theirs, expect.objectContaining({ from: "Seed", to: "Developing", reason: "Read more" })]);
    expect(row).not.toHaveProperty("stage_change_reason");
  });

  it("compares a form with the values it opened on, not with what loaded since", async () => {
    const { result } = renderHook(() => useTasks("user-1", { owner: false }));
    const opened = structuredClone(TASK) as never;
    const theirs = database.edit("tasks", "t", { description: "Theirs", priority: "high" });
    act(() => useAppStore.setState({ tasks: [theirs as never] }));
    // The form sends every field; only the title was typed.
    await act(async () => {
      expect(await result.current.saveTaskEdit(opened, { title: "Mine", description: "Old", priority: "medium" })).toBe("saved");
    });
    expect(database.row("tasks", "t")).toMatchObject({ title: "Mine", description: "Theirs", priority: "high" });
    await act(async () => { expect(await result.current.saveTaskEdit(opened, { description: "Mine too" })).toBe("conflict"); });
    expect(database.row("tasks", "t")!.description).toBe("Theirs");
  });

  it("stores the user's version when they pick it, and forgets it when they do not", async () => {
    const { result } = renderHook(() => usePapers("user-1"));
    database.edit("papers", "p", { abstract: "Theirs", title: "Renamed there" });
    await act(async () => { await result.current.updatePaper("p", { abstract: "Mine" }); });
    await act(async () => { await openClash("papers", "p")!.keepMine(); });
    expect(database.row("papers", "p")).toMatchObject({ abstract: "Mine", title: "Renamed there" });

    database.edit("papers", "p", { abstract: "Theirs again" });
    await act(async () => { await result.current.updatePaper("p", { abstract: "Mine again" }); });
    act(() => openClash("papers", "p")!.discard());
    expect(database.row("papers", "p")!.abstract).toBe("Theirs again");
    expect([openClash("papers", "p"), unsettledCount("user-1")]).toEqual([undefined, 0]);
  });
});

describe("edits the server could not be asked to store", () => {
  it("does not write twice when only the reply was lost", async () => {
    const { result } = renderHook(() => useNotes("user-1"));
    let lost = false;
    database.intercept = ({ kind }) => {
      if (kind !== "update" || lost) return undefined;
      lost = true;
      database.edit("notes", "n", { title: "Mine" });
      return OFFLINE;
    };
    await act(async () => { await result.current.updateNote("n", { title: "Mine" }); });
    expect(saveState("notes", "n")).toBe("waiting");
    const { updated_at } = database.row("notes", "n")!;
    act(() => setOnline(true));
    await settle();
    expect(saveState("notes", "n")).toBe("idle");
    expect(database.row("notes", "n")).toMatchObject({ title: "Mine", updated_at });
    expect(openClash("notes", "n")).toBeUndefined();
  });

  it("stores the old text again when the reply to deleting it was lost", async () => {
    const { result } = renderHook(() => useNotes("user-1"));
    database.intercept = ({ kind }) => {
      if (kind === "update") database.edit("notes", "n", { markdown_body: "" });
      return OFFLINE;
    };
    await act(async () => { await result.current.updateNote("n", { markdown_body: "" }); });
    expect(database.row("notes", "n")!.markdown_body).toBe("");
    await act(async () => { await result.current.updateNote("n", { markdown_body: NOTE.markdown_body }); });
    database.intercept = undefined;
    act(() => setOnline(true));
    await settle();
    expect(database.row("notes", "n")!.markdown_body).toBe(NOTE.markdown_body);
    expect([saveState("notes", "n"), openClash("notes", "n"), unsettledCount("user-1")]).toEqual(["idle", undefined, 0]);
  });

  it("asks instead of overwriting when the record changed while this device was offline", async () => {
    const { result } = renderHook(() => useNotes("user-1"));
    act(() => setOnline(false));
    await act(async () => { await result.current.updateNote("n", { markdown_body: "Mine" }); });
    database.edit("notes", "n", { markdown_body: "Theirs" });
    act(() => setOnline(true));
    await settle();
    expect(database.row("notes", "n")!.markdown_body).toBe("Theirs");
    expect(openClash("notes", "n")).toMatchObject({ mine: { markdown_body: "Mine" }, theirs: { markdown_body: "Theirs" } });
    expect(waitingSaves()).toBe(0);
  });

  it("sends them after a reload, over a list that loaded in between", async () => {
    const { result } = renderHook(() => useTasks("user-1", { owner: false }));
    act(() => setOnline(false));
    await act(async () => { await result.current.updateTask("t", { title: "Mine" }); });
    act(() => { resetSaves(); useAppStore.setState({ tasks: [] }); });

    act(() => resumeKeptEdits("user-2", ROW_TABLES));
    expect(waitingSaves()).toBe(0);
    act(() => resumeKeptEdits("user-1", ROW_TABLES));
    await settle();
    act(() => { useAppStore.setState({ tasks: [structuredClone(TASK) as never] }); showUnsettledEdits(); });
    expect([waitingSaves(), state().tasks[0]?.title]).toEqual([1, "Mine"]);

    act(() => setOnline(true));
    await settle();
    expect(database.row("tasks", "t")!.title).toBe("Mine");
    expect(unsettledCount("user-1")).toBe(0);
  });

  it("keeps text written offline to a record that was deleted meanwhile", async () => {
    const { result } = renderHook(() => useNotes("user-1"));
    act(() => setOnline(false));
    await act(async () => { await result.current.updateNote("n", { markdown_body: "Mine" }); });
    database.remove("notes", "n");
    act(() => setOnline(true));
    await settle();
    expect(openClash("notes", "n")).toMatchObject({ reason: "missing", theirs: null, mine: { markdown_body: "Mine" } });
    expect(unsettledCount("user-1")).toBe(1);
  });

  it("does not read an expired session as a deleted record", async () => {
    const { result } = renderHook(() => useNotes("user-1"));
    database.intercept = ({ kind }) => kind === "update" ? { data: [], error: null, status: 200 } : { data: null, error: null, status: 200 };
    mockSupabaseClient.auth.getSession.mockResolvedValueOnce({ data: { session: null }, error: null });
    await act(async () => { await result.current.updateNote("n", { title: "Mine" }); });
    expect(saveState("notes", "n")).toBe("waiting");
    expect(state().notes[0]?.title).toBe("Mine");
  });

  it("retries on its own after a server error", async () => {
    vi.useFakeTimers();
    try {
      const { result } = renderHook(() => useNotes("user-1"));
      database.intercept = ({ kind }) => kind === "update" ? { data: null, error: { message: "unavailable" }, status: 503 } : undefined;
      await act(async () => { await result.current.updateNote("n", { title: "Mine" }); });
      await act(async () => { await vi.advanceTimersByTimeAsync(2_000); });
      expect(database.sent("update", "notes")).toHaveLength(2);
      // Backed off: nothing for the next three seconds.
      await act(async () => { await vi.advanceTimersByTimeAsync(3_000); });
      expect(database.sent("update", "notes")).toHaveLength(2);
      database.intercept = undefined;
      await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
      expect(database.row("notes", "n")!.title).toBe("Mine");
    } finally {
      vi.useRealTimers();
    }
  });

  it("drops the edits of a record deleted on this device", async () => {
    const { result } = renderHook(() => useNotes("user-1"));
    database.intercept = ({ kind }) => kind === "update" ? OFFLINE : undefined;
    await act(async () => { await result.current.updateNote("n", { title: "Mine" }); });
    await act(async () => { expect(await result.current.deleteNote("n")).toBe(true); });
    expect([waitingSaves(), unsettledCount("user-1")]).toEqual([0, 0]);
  });
});

describe("a tab that missed another device's edit", () => {
  it("sends only the review date it set, not its older copy of the idea", async () => {
    const { result } = renderHook(() => useIdeas("user-1"));
    const history = [{ from: "Seed", to: "Supported", at: "2026-12-05T00:00:00Z" }];
    database.edit("ideas", "i", { title: "Renamed", description: "Theirs", stage: "Supported", stage_history: history });
    await act(async () => {
      expect(await result.current.updateIdea("i", { next_review_date: "2027-02-01" }, "Seed")).toBe(true);
    });
    expect(database.row("ideas", "i")).toMatchObject({
      title: "Renamed", description: "Theirs", stage: "Supported", stage_history: history, next_review_date: "2027-02-01",
    });
    expect(state().ideas[0]).toMatchObject({ title: "Renamed", description: "Theirs", stage: "Supported" });
  });
});

describe("after a save that did not send the text", () => {
  const step = (id: string) => ({ id, title: id, done: false });

  it.each([["another device had just changed it", false], ["the copy on screen had missed a change", true]])(
    "keeps a note's text when %s", async (_case, unseen) => {
      const { result } = renderHook(() => useNotes("user-1"));
      const theirs = database.edit("notes", "n", { markdown_body: "Theirs" });
      if (unseen) act(() => useAppStore.setState({ notes: [{ ...structuredClone(NOTE), updated_at: theirs.updated_at } as never] }));
      await act(async () => { await result.current.updateNote("n", { title: "Mine" }); });
      expect(state().notes[0]).toMatchObject({ title: "Mine", markdown_body: "Theirs" });

      // An editor that opened before the change still holds the older text.
      await act(async () => { await result.current.saveNote("n", { markdown_body: "Body and more" }, undefined, { markdown_body: "Body #kept" }); });
      expect(database.row("notes", "n")).toMatchObject({ title: "Mine", markdown_body: "Theirs" });
      expect(openClash("notes", "n")).toMatchObject({ mine: { markdown_body: "Body and more" } });
    });

  it.each([["another device had just changed it", false], ["the copy on screen had missed a change", true]])(
    "keeps a task's checklist when %s", async (_case, unseen) => {
      const { result } = renderHook(() => useTasks("user-1", { owner: false }));
      const theirs = database.edit("tasks", "t", { subtasks: [step("theirs")] });
      if (unseen) act(() => useAppStore.setState({ tasks: [{ ...structuredClone(TASK), updated_at: theirs.updated_at } as never] }));
      await act(async () => { await result.current.updateTask("t", { priority: "high" }); });
      expect(state().tasks[0]).toMatchObject({ priority: "high", subtasks: [step("theirs")] });

      await act(async () => {
        expect(await result.current.saveTaskEdit(structuredClone(TASK) as never, { subtasks: [step("mine")] })).toBe("conflict");
      });
      expect(database.row("tasks", "t")!.subtasks).toEqual([step("theirs")]);
    });
});

type Removal = { remove: (id: string) => Promise<unknown>; restore: (row: never) => Promise<unknown> };
const REMOVALS: [string, string, string, () => Removal][] = [
  ["notes", "n", "markdown_body", () => { const { deleteNote: remove, restoreNote: restore } = useNotes("user-1"); return { remove, restore }; }],
  ["papers", "p", "abstract", () => { const { deletePaper: remove, restorePaper: restore } = usePapers("user-1"); return { remove, restore }; }],
  ["ideas", "i", "description", () => { const { deleteIdea: remove, restoreIdea: restore } = useIdeas("user-1"); return { remove, restore }; }],
  ["tasks", "t", "description", () => { const { deleteTask: remove, restoreTask: restore } = useTasks("user-1", { owner: false }); return { remove, restore }; }],
];

describe.each(REMOVALS)("undoing a delete in %s", (table, id, text, hook) => {
  const shown = () => (state()[table as "notes"] as unknown as Row[]).find((row) => row.id === id)!;
  /** What the delete and Undo buttons do: the view passes the copy it shows. */
  const deleteAndUndo = async (between = () => {}) => {
    const { result } = renderHook(hook);
    const onScreen = shown() as never;
    await act(async () => { expect(await result.current.remove(id)).toBeTruthy(); });
    expect(database.row(table, id)).toBeUndefined();
    between();
    let restored: unknown;
    await act(async () => { restored = await result.current.restore(onScreen); });
    await settle();
    return restored;
  };

  it("puts back the row as it was stored, not the copy on screen", async () => {
    const stored = database.edit(table, id, { [text]: "Theirs", later_column: "Not loaded here" });
    await deleteAndUndo();
    expect(database.row(table, id)).toEqual({ ...stored, updated_at: expect.any(String) });
    // A new revision, so a tab still holding the deleted one cannot write over it.
    expect(database.row(table, id)!.updated_at).not.toBe(stored.updated_at);
    expect(shown()[text]).toBe("Theirs");
  });

  it("puts back an edit that had not been stored yet", async () => {
    const { result } = renderHook(ENTITIES.find(([name]) => name === table)![4]);
    database.intercept = ({ kind }) => kind === "update" ? OFFLINE : undefined;
    await act(async () => { await result.current(id, { [text]: "Mine" }); });
    await deleteAndUndo(() => { database.intercept = undefined; });
    expect(database.row(table, id)![text]).toBe("Mine");
    expect(unsettledCount("user-1")).toBe(0);
  });

  it("leaves a row that is already back alone", async () => {
    const restored = await deleteAndUndo(() => { database.tables[table]!.push({ id, user_id: "user-1", [text]: "Restored elsewhere", updated_at: "x" }); });
    expect(restored).toBeNull();
    expect(database.row(table, id)![text]).toBe("Restored elsewhere");
  });
});

describe("creating a record", () => {
  it("lists it once when its realtime event arrives before the reply", async () => {
    const { result } = renderHook(() => useTasks("user-1", { owner: false }));
    const held = holdRequests(database, ({ kind }) => kind === "insert");
    let created!: Promise<unknown>;
    act(() => { created = result.current.createTask({ title: "New" }); });
    await settle();
    const row = { ...TASK, ...(database.sent("insert", "tasks")[0]!.values as object), title: "New" };
    act(() => useAppStore.setState({ tasks: [...state().tasks, row as never] }));
    database.intercept = undefined;
    held[0]!();
    await act(async () => { await created; });
    expect(state().tasks.filter(({ title }) => title === "New")).toHaveLength(1);
  });

  it("puts a paper without a status on the reading list", async () => {
    const { result } = renderHook(() => usePapers("user-1"));
    await act(async () => { await result.current.createPaper({ title: "New" }); });
    expect(database.tables.papers!.find(({ title }) => title === "New")).toMatchObject({ status: "To Read" });
    expect(state().papers.find(({ title }) => title === "New")).toMatchObject({ status: "To Read" });
  });
});
