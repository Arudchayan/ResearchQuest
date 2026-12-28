import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { MarkdownEditor } from "../../components/editor/MarkdownEditor";
import { resetSaves, resumeKeptEdits, retrySaves } from "../../lib/rowSaves";
import { ROW_TABLES } from "../../lib/rowTables";
import { useAppStore } from "../../store/appStore";
import type { Note } from "../../types/database";
import { readNoteDraft, writeNoteDraft } from "../../utils/noteDraft";
import { createDatabase, holdRequests, installDatabase, OFFLINE, REJECTED, type Database } from "../mocks/database";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
vi.mock("../../utils/gamification", async (original) => ({
  ...(await original<object>()), awardXP: vi.fn().mockResolvedValue(null), notifyGamificationResult: vi.fn(),
}));
vi.mock("../../components/topics/TopicSelector", () => ({ TopicSelector: () => null }));
vi.mock("../../components/editor/sub-components/EditorContent", () => ({
  default: ({ content, setContent }: { content: string; setContent: (value: string) => void }) => (
    <textarea data-testid="codemirror-mock" value={content} onChange={(event) => setContent(event.target.value)} />
  ),
}));

const note: Note = {
  id: "note-sync",
  user_id: "user-a",
  title: "Title",
  markdown_body: "Stored body",
  tags: [],
  created_at: "2026-01-01T00:00:00.000Z",
  updated_at: "2026-01-01T00:00:00.000Z",
};

let database: Database;

function seed(userId = "user-a") {
  useAppStore.setState({ selectedNote: { ...note }, notes: [{ ...note }], user: { id: userId } as never, effectiveTheme: "light", topics: [] });
}

const area = () => screen.getByTestId("codemirror-mock") as HTMLTextAreaElement;
const type = (value: string) => fireEvent.change(area(), { target: { value } });
const click = (name: string) => act(async () => { fireEvent.click(screen.getByRole("button", { name })); });
const autosave = () => act(async () => { await vi.advanceTimersByTimeAsync(1200); });
const stored = () => database.row("notes", note.id)!;
const base = { title: "Title", content: "Stored body" };
/** Copies of the note's text this device still holds. */
const keptText = () => Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index)!)
  .filter((key) => key.startsWith("rq:"));
const DRAFT_KEY = "rq:note-draft:user-a:note-sync";

describe("MarkdownEditor drafts, ordering, retry and conflicts", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    resetSaves();
    localStorage.clear();
    database = createDatabase({ notes: [note] });
    installDatabase(database, "user-a");
    seed();
  });
  afterEach(() => vi.useRealTimers());

  it("offers the unsaved draft back after a reopen, only to the same account", async () => {
    const first = render(<MarkdownEditor />);
    type("Sentence typed right before closing the tab");
    // The browser is closed before the unmount flush can run.
    const kept = localStorage.getItem(DRAFT_KEY)!;
    useAppStore.setState({ selectedNote: null });
    first.unmount();
    resetSaves();
    localStorage.clear();
    localStorage.setItem(DRAFT_KEY, kept);

    seed("user-b");
    const other = render(<MarkdownEditor />);
    expect(screen.queryByText("Restore draft")).not.toBeInTheDocument();
    other.unmount();

    seed("user-a");
    render(<MarkdownEditor />);
    expect(area().value).toBe("Stored body");
    await click("Restore draft");
    expect(area().value).toBe("Sentence typed right before closing the tab");
    expect(screen.queryByText("Restore draft")).not.toBeInTheDocument();
    await autosave();
    expect(stored().markdown_body).toBe("Sentence typed right before closing the tab");
  });

  it("asks before a restored draft replaces a note that has changed since", async () => {
    writeNoteDraft("user-a", note.id, { title: "Title", content: "Draft text", base });
    const theirs = database.edit("notes", note.id, { markdown_body: "Remote edit" });
    useAppStore.setState({ notes: [theirs as never], selectedNote: theirs as never });
    render(<MarkdownEditor />);
    expect(screen.getByText(/Unsaved edits from .*20\d\d/)).toBeInTheDocument();
    await click("Restore draft");
    await autosave();
    expect(screen.getByText("Edit conflict")).toBeInTheDocument();
    expect(area().value).toBe("Draft text");
    expect(stored().markdown_body).toBe("Remote edit");
  });

  it("treats a draft without a recorded starting point as outdated", async () => {
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ title: "Title", content: "Old draft" }));
    render(<MarkdownEditor />);
    await click("Restore draft");
    await autosave();
    expect(screen.getByText("Edit conflict")).toBeInTheDocument();
    expect(stored().markdown_body).toBe("Stored body");
  });

  it("keeps no draft of text that was undone before it was saved", async () => {
    render(<MarkdownEditor />);
    type("Stored body, and more");
    expect(readNoteDraft("user-a", note.id)?.content).toBe("Stored body, and more");
    type("Stored body");
    expect(keptText()).toEqual([]);
    await autosave();
    expect(stored().updated_at).toBe(note.updated_at);
  });

  it("discards a draft for good", async () => {
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ title: "Title", content: "Lost sentence" }));
    render(<MarkdownEditor />);
    await click("Discard draft");
    expect(area().value).toBe("Stored body");
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull();
  });

  it("keeps a newer same-text draft from another tab when the save resolves", async () => {
    const held = holdRequests(database, ({ kind }) => kind === "update");
    const view = render(<MarkdownEditor />);
    type("Identical editable text");
    const older = readNoteDraft("user-a", note.id)?.token;
    await click("Save now");
    const newer = writeNoteDraft("user-a", note.id, { title: "Title", content: "Identical editable text", base });
    expect(newer).not.toBe(older);
    await act(async () => { held[0]!(); });
    expect(readNoteDraft("user-a", note.id)?.token).toBe(newer);
    view.unmount();
    expect(readNoteDraft("user-a", note.id)?.token).toBe(newer);
  });

  it("leaves a newer draft intact when discarding an older restore notice", async () => {
    writeNoteDraft("user-a", note.id, { title: "Title", content: "Older note", base });
    const first = render(<MarkdownEditor />);
    const newer = writeNoteDraft("user-a", note.id, { title: "Title", content: "Newer note", base });
    await click("Discard draft");
    expect(readNoteDraft("user-a", note.id)?.token).toBe(newer);
    first.unmount();
    render(<MarkdownEditor />);
    await click("Restore draft");
    expect(area().value).toBe("Newer note");
  });

  it("writes revisions one at a time and does not report Saved for an older acknowledgment", async () => {
    const held = holdRequests(database, ({ kind }) => kind === "update");
    render(<MarkdownEditor />);
    type("A");
    await click("Save now");
    type("B");
    await click("Save now");
    expect(held).toHaveLength(1);

    await act(async () => { held[0]!(); });
    expect(screen.queryByText("Saved")).not.toBeInTheDocument();
    expect(held).toHaveLength(2);
    expect(database.sent("update")[1]?.values).toMatchObject({ markdown_body: "B" });

    await act(async () => { held[1]!(); });
    expect(screen.getByText("Saved")).toBeInTheDocument();
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull();
  });

  it("retries the same retained body without another edit", async () => {
    database.intercept = ({ kind }) => (kind === "update" ? REJECTED : undefined);
    render(<MarkdownEditor />);
    type("Retained body");
    await autosave();
    expect(screen.getByText("Couldn’t save")).toBeInTheDocument();

    database.intercept = undefined;
    await click("Retry save");
    expect(stored().markdown_body).toBe("Retained body");
    expect(screen.getByText("Saved")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry save" })).not.toBeInTheDocument();
  });

  it("says a save is waiting while the server cannot be reached, and stores the newest text once", async () => {
    database.intercept = ({ kind }) => (kind === "update" ? OFFLINE : undefined);
    render(<MarkdownEditor />);
    type("One");
    await autosave();
    expect(screen.getByText("Waiting to save")).toBeInTheDocument();
    type("Two");
    await autosave();
    expect(screen.getByText("Waiting to save")).toBeInTheDocument();
    expect(screen.queryByText("Saved")).not.toBeInTheDocument();

    database.intercept = undefined;
    const before = database.sent("update").length;
    await act(async () => { await retrySaves(); });
    expect(stored().markdown_body).toBe("Two");
    expect(database.sent("update")).toHaveLength(before + 1);
    expect(screen.getByText("Saved")).toBeInTheDocument();
    expect(keptText()).toEqual([]);
  });

  it("shows a title changed elsewhere beside a body saved here", async () => {
    database.edit("notes", note.id, { title: "Renamed there" });
    render(<MarkdownEditor />);
    type("Local edit");
    await autosave();
    expect(stored()).toMatchObject({ title: "Renamed there", markdown_body: "Local edit" });
    expect(screen.getByLabelText("Note title")).toHaveValue("Renamed there");
    expect(screen.getByText("Saved")).toBeInTheDocument();
  });

  it("moves the text to a new note when this one was deleted elsewhere", async () => {
    render(<MarkdownEditor />);
    database.remove("notes", note.id);
    type("Local edit");
    await autosave();
    const [, options] = vi.mocked(toast.error).mock.calls.at(-1)!;
    const { action } = options as { action: { label: string; onClick: () => void } };
    expect(action.label).toBe("Save as a new note");
    await act(async () => { action.onClick(); });
    expect(database.tables.notes).toEqual([expect.objectContaining({ title: "Title", markdown_body: "Local edit" })]);
    expect(useAppStore.getState().selectedNote?.markdown_body).toBe("Local edit");
  });

  describe("concurrent edits from another tab", () => {
    const openConflict = async () => {
      render(<MarkdownEditor />);
      type("Local edit");
      database.edit("notes", note.id, { markdown_body: "Remote edit" });
      await click("Save now");
      expect(screen.getByText("Edit conflict")).toBeInTheDocument();
      expect(stored().markdown_body).toBe("Remote edit");
      expect(area().value).toBe("Local edit");
    };

    it("shows both versions and writes the local one only when chosen", async () => {
      await openConflict();
      expect(screen.getByRole("region", { name: "The other version", hidden: true })).toHaveTextContent("Remote edit");
      await click("Keep mine");
      expect(stored().markdown_body).toBe("Local edit");
      expect(screen.getByText("Saved")).toBeInTheDocument();
    });

    it("keeps what was typed after the conflict appeared", async () => {
      await openConflict();
      type("Local edit, longer");
      await autosave();
      expect(stored().markdown_body).toBe("Remote edit");
      await click("Keep mine");
      expect(stored().markdown_body).toBe("Local edit, longer");
      expect(screen.getByText("Saved")).toBeInTheDocument();
    });

    it("adopts the remote text without writing", async () => {
      await openConflict();
      const writes = database.sent("update").length;
      await click("Use remote");
      expect(area().value).toBe("Remote edit");
      await autosave();
      expect(database.sent("update")).toHaveLength(writes);
      expect(screen.queryByText("Edit conflict")).not.toBeInTheDocument();
      expect(keptText()).toEqual([]);
    });

    it("brings the local version back after a reload", async () => {
      await openConflict();
      cleanup();
      resetSaves();
      const theirs = { ...stored() } as never;
      useAppStore.setState({ notes: [theirs], selectedNote: theirs });
      render(<MarkdownEditor />);
      expect(area().value).toBe("Remote edit");
      await act(async () => { resumeKeptEdits("user-a", ROW_TABLES); });
      expect(screen.getByText("Edit conflict")).toBeInTheDocument();
      expect(area().value).toBe("Local edit");
    });

    it("shows the local version when the editor opens on a known conflict and mounts twice", async () => {
      await openConflict();
      cleanup();
      resetSaves();
      const theirs = { ...stored() } as never;
      useAppStore.setState({ notes: [theirs], selectedNote: theirs });
      await act(async () => { resumeKeptEdits("user-a", ROW_TABLES); });
      render(<StrictMode><MarkdownEditor /></StrictMode>);
      expect(area().value).toBe("Local edit");
      await click("Keep mine");
      expect(stored().markdown_body).toBe("Local edit");
    });

    it("preserves a newer draft when using the remote version", async () => {
      await openConflict();
      const newer = writeNoteDraft("user-a", note.id, { title: "Title", content: "Other tab edit", base });
      await click("Use remote");
      expect(area().value).toBe("Remote edit");
      expect(readNoteDraft("user-a", note.id)?.token).toBe(newer);
    });

    /** Leaves the copy's insert waiting for the test to answer it. */
    const startCopy = async () => {
      await openConflict();
      const held = holdRequests(database, ({ kind }) => kind === "insert");
      await click("Copy mine to a new note");
      return held;
    };
    const copies = () => database.tables.notes!.filter(({ id }) => id !== note.id);

    it("creates one conflict copy and keeps a newer draft written while the copy was pending", async () => {
      const held = await startCopy();
      const newer = writeNoteDraft("user-a", note.id, { title: "Title", content: "From tab B", base });
      await click("Copy mine to a new note");
      expect(held).toHaveLength(1);
      await act(async () => { held[0]!(); });
      expect(copies()).toEqual([expect.objectContaining({ markdown_body: "Local edit", title: "Title (conflict copy)" })]);
      expect(area().value).toBe("Remote edit");
      expect(readNoteDraft("user-a", note.id)?.token).toBe(newer);
    });

    const remoteChange = () => {
      const latest = database.edit("notes", note.id, { title: "New remote title", markdown_body: "New remote body" });
      act(() => { useAppStore.getState().setNotes([latest as never]); });
      return latest;
    };

    it("adopts remote changes received during a delayed conflict copy", async () => {
      const held = await startCopy();
      const latest = remoteChange();
      await act(async () => { held[0]!(); });
      expect(area().value).toBe("New remote body");
      expect(useAppStore.getState().selectedNote).toEqual(latest);
      expect(screen.queryByText("Edit conflict")).not.toBeInTheDocument();
      expect(stored()).toEqual(latest);
    });

    it("keeps new local typing and asks again when remote changes arrive during a delayed copy", async () => {
      const held = await startCopy();
      type("More local text while copying");
      const latest = remoteChange();
      await act(async () => { held[0]!(); });
      await autosave();
      expect(area().value).toBe("More local text while copying");
      expect(screen.getByText("Edit conflict")).toBeInTheDocument();
      expect(stored()).toEqual(latest);
    });
  });
});
