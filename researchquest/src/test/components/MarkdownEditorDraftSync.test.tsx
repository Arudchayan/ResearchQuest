import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MarkdownEditor } from "../../components/editor/MarkdownEditor";
import { useAppStore } from "../../store/appStore";
import type { Note } from "../../types/database";
import { readNoteDraft, writeNoteDraft } from "../../utils/noteDraft";

const updateNote = vi.fn<(id: string, updates: Partial<Note>) => Promise<boolean>>();
const createNote = vi.fn<(input: Partial<Note>) => Promise<Note | null>>();

vi.mock("../../hooks/useNotes", () => ({
  NOTE_BODY_MAX_LENGTH: 100000,
  useNotes: () => ({ updateNote, createNote }),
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

function seed(userId = "user-a") {
  useAppStore.setState({ selectedNote: { ...note }, notes: [{ ...note }], user: { id: userId } as never, effectiveTheme: "light", topics: [] });
}

/** Mirrors the optimistic store write of the real update, then settles later. */
function applyToStore(updates: Partial<Note>) {
  const merged = { ...useAppStore.getState().notes[0]!, ...updates };
  useAppStore.setState({ notes: [merged], selectedNote: merged });
}

const area = () => screen.getByTestId("codemirror-mock") as HTMLTextAreaElement;
const type = (value: string) => fireEvent.change(area(), { target: { value } });
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });

describe("MarkdownEditor drafts, ordering, retry and conflicts", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    updateNote.mockReset();
    createNote.mockReset();
    seed();
  });
  afterEach(() => vi.useRealTimers());

  it("offers the unsaved draft back after a reopen, only to the same account", () => {
    updateNote.mockReturnValue(new Promise(() => {}));
    const first = render(<MarkdownEditor />);
    type("Sentence typed right before closing the tab");
    first.unmount();
    updateNote.mockReset();

    seed("user-b");
    const other = render(<MarkdownEditor />);
    expect(screen.queryByText("Restore draft")).not.toBeInTheDocument();
    other.unmount();

    seed("user-a");
    render(<MarkdownEditor />);
    expect(area().value).toBe("Stored body");
    fireEvent.click(screen.getByRole("button", { name: "Restore draft" }));
    expect(area().value).toBe("Sentence typed right before closing the tab");
    expect(screen.queryByText("Restore draft")).not.toBeInTheDocument();
  });

  it("discards a draft for good", () => {
    updateNote.mockReturnValue(new Promise(() => {}));
    render(<MarkdownEditor />).unmount();
    localStorage.setItem("rq:note-draft:user-a:note-sync", JSON.stringify({ title: "Title", content: "Lost sentence" }));
    render(<MarkdownEditor />);
    fireEvent.click(screen.getByRole("button", { name: "Discard draft" }));
    expect(area().value).toBe("Stored body");
    expect(localStorage.getItem("rq:note-draft:user-a:note-sync")).toBeNull();
  });

  it("keeps a newer same-text draft from another tab when the save resolves", async () => {
    let release: (ok: boolean) => void = () => {};
    updateNote.mockImplementation((_id, updates) => {
      applyToStore(updates);
      return new Promise<boolean>((resolve) => { release = resolve; });
    });
    const view = render(<MarkdownEditor />);
    type("Identical editable text");
    const older = readNoteDraft("user-a", note.id)?.token;
    fireEvent.click(screen.getByRole("button", { name: "Save now" }));
    const newer = writeNoteDraft("user-a", note.id, { title: "Title", content: "Identical editable text" });
    expect(newer).not.toBe(older);
    await act(async () => { release(true); });
    expect(readNoteDraft("user-a", note.id)?.token).toBe(newer);
    view.unmount();
    expect(readNoteDraft("user-a", note.id)?.token).toBe(newer);
  });

  it("leaves a newer draft intact when discarding an older restore notice", () => {
    writeNoteDraft("user-a", note.id, { title: "Title", content: "Older note" });
    const first = render(<MarkdownEditor />);
    const newer = writeNoteDraft("user-a", note.id, { title: "Title", content: "Newer note" });
    fireEvent.click(screen.getByRole("button", { name: "Discard draft" }));
    expect(readNoteDraft("user-a", note.id)?.token).toBe(newer);
    first.unmount();
    render(<MarkdownEditor />);
    fireEvent.click(screen.getByRole("button", { name: "Restore draft" }));
    expect(area().value).toBe("Newer note");
  });

  it("writes revisions one at a time and does not report Saved for an older acknowledgment", async () => {
    const releases: Array<(ok: boolean) => void> = [];
    updateNote.mockImplementation((_id, updates) => {
      applyToStore(updates);
      return new Promise<boolean>((resolve) => releases.push(resolve));
    });
    render(<MarkdownEditor />);
    type("A");
    fireEvent.click(screen.getByRole("button", { name: "Save now" }));
    type("B");
    fireEvent.click(screen.getByRole("button", { name: "Save now" }));
    expect(updateNote).toHaveBeenCalledTimes(1);

    await act(async () => { releases[0]!(true); });
    await flush();
    expect(screen.queryByText("Saved")).not.toBeInTheDocument();
    expect(updateNote).toHaveBeenCalledTimes(2);
    expect(updateNote.mock.calls[1]![1].markdown_body).toBe("B");

    await act(async () => { releases[1]!(true); });
    await flush();
    expect(screen.getByText("Saved")).toBeInTheDocument();
    expect(localStorage.getItem("rq:note-draft:user-a:note-sync")).toBeNull();
  });

  it("retries the same retained body without another edit", async () => {
    updateNote.mockImplementationOnce(async () => false).mockImplementation(async (_id, updates) => { applyToStore(updates); return true; });
    render(<MarkdownEditor />);
    type("Retained body");
    await act(async () => { await vi.advanceTimersByTimeAsync(1200); });
    expect(screen.getByText("Couldn’t save")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Retry save" }));
    await flush();
    expect(updateNote).toHaveBeenCalledTimes(2);
    expect(updateNote.mock.calls[1]![1].markdown_body).toBe("Retained body");
    expect(screen.getByText("Saved")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry save" })).not.toBeInTheDocument();
  });

  describe("concurrent edits from another tab", () => {
    const openConflict = async () => {
      updateNote.mockImplementation(async (_id, updates) => { applyToStore(updates); return true; });
      render(<MarkdownEditor />);
      type("Local edit");
      useAppStore.setState({ notes: [{ ...note, markdown_body: "Remote edit" }] });
      fireEvent.click(screen.getByRole("button", { name: "Save now" }));
      await flush();
      expect(screen.getByText("Edit conflict")).toBeInTheDocument();
      expect(updateNote).not.toHaveBeenCalled();
      expect(area().value).toBe("Local edit");
    };

    it("keeps the local draft and writes it only when chosen", async () => {
      await openConflict();
      fireEvent.click(screen.getByRole("button", { name: "Keep mine" }));
      await flush();
      expect(updateNote).toHaveBeenCalledTimes(1);
      expect(updateNote.mock.calls[0]![1].markdown_body).toBe("Local edit");
    });

    it("adopts the remote text without writing", async () => {
      await openConflict();
      fireEvent.click(screen.getByRole("button", { name: "Use remote" }));
      await flush();
      expect(area().value).toBe("Remote edit");
      expect(updateNote).not.toHaveBeenCalled();
      expect(screen.queryByText("Edit conflict")).not.toBeInTheDocument();
    });

    it("preserves a newer draft when using the remote version", async () => {
      await openConflict();
      const newer = writeNoteDraft("user-a", note.id, { title: "Title", content: "Other tab edit" });
      fireEvent.click(screen.getByRole("button", { name: "Use remote" }));
      await flush();
      expect(area().value).toBe("Remote edit");
      expect(readNoteDraft("user-a", note.id)?.token).toBe(newer);
    });

    it("creates one conflict copy and keeps a newer draft written while the copy was pending", async () => {
      let release: (value: Note) => void = () => {};
      createNote.mockImplementation(() => new Promise<Note>((resolve) => { release = resolve; }));
      await openConflict();
      const button = screen.getByRole("button", { name: "Copy mine to a new note" });
      fireEvent.click(button);
      const newer = writeNoteDraft("user-a", note.id, { title: "Title", content: "From tab B" });
      fireEvent.click(button);
      expect(createNote).toHaveBeenCalledTimes(1);
      await act(async () => { release({ ...note, id: "copy", markdown_body: "Local edit" }); });
      expect(area().value).toBe("Remote edit");
      expect(readNoteDraft("user-a", note.id)?.token).toBe(newer);
    });

    const remoteChangeDuringCopy = async (typed?: string) => {
      let release: (value: Note) => void = () => {};
      createNote.mockImplementation(() => new Promise<Note>((resolve) => { release = resolve; }));
      await openConflict();
      fireEvent.click(screen.getByRole("button", { name: "Copy mine to a new note" }));
      if (typed) type(typed);
      const latest = { ...note, title: "New remote title", markdown_body: "New remote body", updated_at: "2026-01-02T00:00:00.000Z" };
      act(() => { useAppStore.getState().setNotes([latest]); });
      await act(async () => { release({ ...note, id: "copy", markdown_body: "Local edit" }); });
      expect(createNote).toHaveBeenCalledTimes(1);
      expect(useAppStore.getState().notes).toEqual([latest]);
      return latest;
    };

    it("adopts remote changes received during a delayed conflict copy", async () => {
      const latest = await remoteChangeDuringCopy();
      expect(area().value).toBe("New remote body");
      expect(useAppStore.getState().selectedNote).toEqual(latest);
      expect(screen.queryByText("Edit conflict")).not.toBeInTheDocument();
      expect(updateNote).not.toHaveBeenCalled();
    });

    it("keeps new local typing and the conflict when remote changes arrive during a delayed copy", async () => {
      await remoteChangeDuringCopy("More local text while copying");
      expect(area().value).toBe("More local text while copying");
      expect(screen.getByText("Edit conflict")).toBeInTheDocument();
      await act(async () => { await vi.advanceTimersByTimeAsync(1200); });
      expect(updateNote).not.toHaveBeenCalled();
    });

    it("copies the local draft into a separate note", async () => {
      createNote.mockResolvedValue({ ...note, id: "copy" });
      await openConflict();
      fireEvent.click(screen.getByRole("button", { name: "Copy mine to a new note" }));
      await flush();
      expect(createNote).toHaveBeenCalledWith(expect.objectContaining({ markdown_body: "Local edit" }));
      expect(area().value).toBe("Remote edit");
    });
  });
});
