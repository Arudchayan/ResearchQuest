import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MarkdownEditor } from "../../components/editor/MarkdownEditor";
import { useAppStore } from "../../store/appStore";
import type { Note } from "../../types/database";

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

const savedNote: Note = {
  id: "note-autosave",
  user_id: "demo-user-0001",
  title: "Kept title",
  markdown_body: "Kept body",
  tags: [],
  created_at: "2026-01-01T00:00:00.000Z",
  updated_at: "2026-01-01T00:00:00.000Z",
};

function resetStore() {
  useAppStore.setState({
    selectedNote: { ...savedNote },
    notes: [{ ...savedNote }],
    user: { id: "demo-user-0001" } as never,
    effectiveTheme: "light",
    topics: [],
  });
}

describe("MarkdownEditor autosave dirty-check", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetStore();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("does not save a clean note on debounce tick or unmount", () => {
    const before = useAppStore.getState().notes[0];
    const { unmount } = render(<MarkdownEditor />);
    expect(screen.getByLabelText("Note title")).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(2000);
    });
    unmount();

    // No optimistic write happened: the stored row is untouched.
    expect(useAppStore.getState().notes[0]).toBe(before);
  });

  it("autosaves a dirty draft on the debounce tick", () => {
    render(<MarkdownEditor />);

    fireEvent.change(screen.getByTestId("codemirror-mock"), {
      target: { value: "Edited body" },
    });
    act(() => {
      vi.advanceTimersByTime(1200);
    });

    expect(useAppStore.getState().notes[0]?.markdown_body).toBe("Edited body");
  });

  it("flushes a dirty draft on beforeunload", () => {
    render(<MarkdownEditor />);

    fireEvent.change(screen.getByLabelText("Note title"), {
      target: { value: "Flushed title" },
    });
    fireEvent(window, new Event("beforeunload"));

    expect(useAppStore.getState().notes[0]?.title).toBe("Flushed title");
  });

  it("stores only real tags from eligible Markdown text", () => {
    render(<MarkdownEditor />);
    const body = "#real-tag\n```\n#example\n```\nhttps://example.com/p#frag";
    fireEvent.change(screen.getByTestId("codemirror-mock"), { target: { value: body } });
    act(() => {
      vi.advanceTimersByTime(1200);
    });
    expect(useAppStore.getState().notes[0]?.tags).toEqual(["real-tag"]);
  });

  it("keeps an explicit tag that has no body marker while the body is edited (#1133)", () => {
    const seeded = { ...savedNote, tags: ["imported-tag", "old"], markdown_body: "Kept body #old" };
    useAppStore.setState({ selectedNote: seeded, notes: [seeded] });
    render(<MarkdownEditor />);
    fireEvent.change(screen.getByTestId("codemirror-mock"), { target: { value: "Edited body #fresh" } });
    act(() => {
      vi.advanceTimersByTime(1200);
    });
    expect(useAppStore.getState().notes[0]?.tags).toEqual(["fresh", "imported-tag"]);
  });

  it("shows unsaved changes immediately and Saved only after the write is acknowledged", async () => {
    render(<MarkdownEditor />);
    expect(screen.getByText("Saved")).toBeInTheDocument();

    fireEvent.change(screen.getByTestId("codemirror-mock"), { target: { value: "Edited body" } });
    expect(screen.getByText("Unsaved changes")).toBeInTheDocument();
    expect(screen.queryByText("Saved")).not.toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1200);
    });
    expect(screen.getByText("Saved")).toBeInTheDocument();
    expect(screen.queryByText("Unsaved changes")).not.toBeInTheDocument();
  });

  it("Save now writes the latest draft once and the shortcut prevents the browser default", async () => {
    render(<MarkdownEditor />);
    const area = screen.getByTestId("codemirror-mock");
    fireEvent.change(area, { target: { value: "Edited body" } });

    const saveNow = screen.getByRole("button", { name: "Save now" });
    expect(saveNow).toBeEnabled();
    const notAllowed = fireEvent.keyDown(area, { key: "s", ctrlKey: true });
    expect(notAllowed).toBe(false); // defaultPrevented
    await act(async () => { await Promise.resolve(); });
    expect(useAppStore.getState().notes[0]?.markdown_body).toBe("Edited body");
    expect(screen.getByText("Saved")).toBeInTheDocument();
    expect(saveNow).toBeDisabled();

    // The pending debounce must not write the same revision a second time.
    const before = useAppStore.getState().notes[0];
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    expect(useAppStore.getState().notes[0]).toBe(before);
  });

  it("names the 100,000 character cap for an over-limit draft, keeps it, and saves once reduced", async () => {
    render(<MarkdownEditor />);
    const area = screen.getByTestId("codemirror-mock");
    fireEvent.change(area, { target: { value: "x".repeat(101000) } });

    expect(screen.getByTestId("note-size-notice")).toHaveTextContent("1,000 characters over the 100,000 character limit");
    expect(screen.getByText("Too long to save")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save now" })).toBeDisabled();
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    expect(useAppStore.getState().notes[0]?.markdown_body).toBe("Kept body");
    expect((area as HTMLTextAreaElement).value).toHaveLength(101000);

    fireEvent.change(area, { target: { value: "y".repeat(99000) } });
    expect(screen.getByTestId("note-size-notice")).toHaveTextContent("1,000 of 100,000 characters remaining");
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    expect(useAppStore.getState().notes[0]?.markdown_body).toHaveLength(99000);
    expect(screen.getByText("Saved")).toBeInTheDocument();
  });
});
