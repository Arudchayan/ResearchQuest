import { EditorView } from "@codemirror/view";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { MarkdownEditor } from "../../components/editor/MarkdownEditor";
import { useAppStore } from "../../store/appStore";
import type { Note } from "../../types/database";

vi.mock("../../utils/gamification", () => ({
  awardXP: vi.fn().mockResolvedValue(undefined),
  notifyGamificationResult: vi.fn(),
  XP_REWARDS: { UPDATE_NOTE: 0 },
}));
vi.mock("../../components/topics/TopicSelector", () => ({ TopicSelector: () => null }));
vi.mock("sonner", () => ({ toast: { info: vi.fn(), success: vi.fn(), error: vi.fn() } }));

const note: Note = {
  id: "note-tasks",
  user_id: "demo-user-0001",
  title: "Tasks",
  markdown_body: "- [ ] First\n- [ ] Second",
  tags: [],
  created_at: "2026-01-01T00:00:00.000Z",
  updated_at: "2026-01-01T00:00:00.000Z",
};

describe("preview task toggle", () => {
  it("refuses a box from a stale preview, then edits the marker against the current text", async () => {
    useAppStore.setState({ selectedNote: note, notes: [note], papers: [], ideas: [], topics: [], user: { id: "demo-user-0001" } as never, effectiveTheme: "light" });
    const { container } = render(<MarkdownEditor />);
    const view = EditorView.findFromDOM(container.querySelector<HTMLElement>(".cm-editor")!)!;

    // A task is typed above, and the preview has not caught up yet.
    act(() => view.dispatch({ changes: { from: 0, insert: "- [ ] New\n" } }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Second" }));
    expect(view.state.doc.toString()).toBe("- [ ] New\n- [ ] First\n- [ ] Second");
    expect(toast.info).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByRole("checkbox", { name: "Second" }));
    expect(view.state.doc.toString()).toBe("- [ ] New\n- [ ] First\n- [x] Second");
    expect(screen.getByRole("checkbox", { name: "Second" })).toBeChecked();
    await waitFor(() => expect(useAppStore.getState().notes[0]?.markdown_body).toBe("- [ ] New\n- [ ] First\n- [x] Second"), { timeout: 3000 });
  });
});
