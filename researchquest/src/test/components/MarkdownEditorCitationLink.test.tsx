import { act, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useEditorActions } from "../../components/editor/hooks/useEditorActions";
import { MarkdownEditor } from "../../components/editor/MarkdownEditor";
import { resetSaves, retrySaves, waitingSaves } from "../../lib/rowSaves";
import { useAppStore } from "../../store/appStore";
import { createDatabase, installDatabase, OFFLINE, type Database } from "../mocks/database";
import { useBacklinks } from "../../hooks/useBacklinks";
import type { Note, Paper } from "../../types/database";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
vi.mock("../../utils/gamification", () => ({
  awardXP: vi.fn().mockResolvedValue(undefined),
  notifyGamificationResult: vi.fn(),
  XP_REWARDS: { UPDATE_NOTE: 0 },
}));

vi.mock("../../components/topics/TopicSelector", () => ({
  TopicSelector: () => null,
}));

vi.mock("../../components/editor/sub-components/EditorContent", () => ({
  default: ({
    content,
    setContent,
  }: {
    content: string;
    setContent: (value: string) => void;
  }) => (
    <textarea
      data-testid="codemirror-mock"
      value={content}
      onChange={(event) => setContent(event.target.value)}
    />
  ),
}));

window.HTMLElement.prototype.scrollIntoView = vi.fn();
window.HTMLElement.prototype.setPointerCapture = vi.fn();
window.HTMLElement.prototype.releasePointerCapture = vi.fn();
window.HTMLElement.prototype.hasPointerCapture = vi.fn();

const savedNote: Note = {
  id: "note-cite",
  user_id: "demo-user-0001",
  title: "Lit review",
  markdown_body: "Draft",
  tags: [],
  linked_entity_ids: ["idea-keep"],
  created_at: "2026-01-01T00:00:00.000Z",
  updated_at: "2026-01-01T00:00:00.000Z",
};

const libraryPaper: Paper = {
  id: "paper-cite-target",
  user_id: "demo-user-0001",
  title: "Attention Is All You Need",
  authors: ["Vaswani, Ashish"],
  doi: "10.5555/cite",
  source_url: "https://example.com/attention",
  status: "To Read",
  created_at: "2026-01-01T00:00:00.000Z",
  updated_at: "2026-01-01T00:00:00.000Z",
  publication_date: "2017-06-12",
};

let database: Database;
function resetStore() {
  resetSaves();
  localStorage.clear();
  database = createDatabase({ notes: [savedNote] });
  installDatabase(database, savedNote.user_id);
  useAppStore.setState({
    selectedNote: { ...savedNote, linked_entity_ids: ["idea-keep"] },
    notes: [{ ...savedNote, linked_entity_ids: ["idea-keep"] }],
    papers: [libraryPaper],
    papersLoading: false,
    notesLoading: false,
    ideas: [],
    ideasLoading: false,
    user: { id: "demo-user-0001" } as never,
    effectiveTheme: "light",
    topics: [],
  });
}

async function citeLibraryPaper() {
  fireEvent.click(
    screen.getByRole("button", { name: /Insert Citation \(Ctrl/i }),
  );
  // The note's linked-papers list names the paper too; pick it in the picker.
  fireEvent.click(await within(await screen.findByRole("dialog")).findByText("Attention Is All You Need"));
}

describe("MarkdownEditor citation linking", () => {
  beforeEach(() => {
    resetStore();
  });

  it("writes the cited paper into the note linked_entity_ids", async () => {
    render(<MarkdownEditor />);

    await citeLibraryPaper();

    await waitFor(() => {
      expect(useAppStore.getState().notes[0]?.linked_entity_ids).toEqual([
        "idea-keep",
        "paper-cite-target",
      ]);
    });
  });

  it("keeps links added on another device while this note was open", async () => {
    const links = () => database.row("notes", savedNote.id)!.linked_entity_ids;
    database.edit("notes", savedNote.id, { linked_entity_ids: ["idea-keep", "added-elsewhere"] });
    render(<MarkdownEditor />);
    await citeLibraryPaper();
    await waitFor(() => expect(links()).toEqual(["idea-keep", "added-elsewhere", "paper-cite-target"]));

    database.edit("notes", savedNote.id, { linked_entity_ids: [...links() as string[], "added-later"] });
    fireEvent.click(await screen.findByRole("button", { name: "Remove link to Attention Is All You Need" }));
    await waitFor(() => expect(links()).toEqual(["idea-keep", "added-elsewhere", "added-later"]));
    expect(useAppStore.getState().notes[0]?.linked_entity_ids).toEqual(links());
  });

  it("stores a link made while the server could not be reached, beside links added elsewhere", async () => {
    database.intercept = () => OFFLINE;
    render(<MarkdownEditor />);
    await citeLibraryPaper();
    await waitFor(() => expect(waitingSaves()).toBe(1));
    database.edit("notes", savedNote.id, { linked_entity_ids: ["idea-keep", "added-elsewhere"] });
    database.intercept = undefined;
    await act(async () => { await retrySaves(); });
    expect(database.row("notes", savedNote.id)!.linked_entity_ids).toEqual(["idea-keep", "added-elsewhere", "paper-cite-target"]);
  });

  it("does not duplicate a paper that is already linked", async () => {
    useAppStore.setState({
      selectedNote: {
        ...savedNote,
        linked_entity_ids: ["idea-keep", "paper-cite-target"],
      },
      notes: [
        {
          ...savedNote,
          linked_entity_ids: ["idea-keep", "paper-cite-target"],
        },
      ],
    });

    render(<MarkdownEditor />);
    await citeLibraryPaper();

    await waitFor(() => {
      expect(useAppStore.getState().notes[0]?.linked_entity_ids).toEqual([
        "idea-keep",
        "paper-cite-target",
      ]);
    });
  });

  it("makes the citing note appear in the paper backlinks", async () => {
    render(<MarkdownEditor />);
    await citeLibraryPaper();

    await waitFor(() => {
      expect(
        useAppStore.getState().notes[0]?.linked_entity_ids,
      ).toContain("paper-cite-target");
    });

    const { result } = renderHook(() =>
      useBacklinks("paper-cite-target", "paper", "demo-user-0001"),
    );
    expect(result.current.backlinks.map((item) => item.id)).toEqual([
      "note-cite",
    ]);
  });
});

describe("evidence clip persistence", () => {
  beforeEach(resetStore);

  it("retries the body and new paper relation together after a rejected note update", async () => {
    const clip = "> Original finding";
    const pendingClips = { current: [{ noteId: savedNote.id, paperId: libraryPaper.id, clip }] };
    const storeNote = vi.fn().mockResolvedValueOnce({ status: "failed", error: {} })
      .mockImplementationOnce(async (_id: string, changes: Partial<Note>) => ({ status: "saved", row: { ...savedNote, ...changes } }));
    const setSaveState = vi.fn();
    const { result } = renderHook(() => useEditorActions({
      content: "Draft\n\n" + clip,
      title: savedNote.title,
      baseRef: { current: { content: savedNote.markdown_body, title: savedNote.title ?? "" } },
      selectedNote: savedNote,
      userId: savedNote.user_id,
      pendingClips,
      saveNote: storeNote,
      setSaveState,
      setContent: vi.fn(),
      setTitle: vi.fn(),
      createNote: vi.fn(),
    }));

    await act(result.current.saveNote);
    expect(storeNote).toHaveBeenCalledTimes(1);
    expect(storeNote.mock.calls[0]!.slice(0, 2)).toEqual([savedNote.id, expect.objectContaining({
      markdown_body: "Draft\n\n" + clip,
      linked_entity_ids: ["idea-keep", libraryPaper.id],
    })]);
    expect(setSaveState).toHaveBeenLastCalledWith("error");
    expect(pendingClips.current).toHaveLength(1);

    await act(result.current.saveNote);
    expect(storeNote.mock.calls[1]!.slice(0, 2)).toEqual(storeNote.mock.calls[0]!.slice(0, 2));
    expect(setSaveState).toHaveBeenLastCalledWith("saved");
    expect(pendingClips.current).toHaveLength(0);
  });
});
