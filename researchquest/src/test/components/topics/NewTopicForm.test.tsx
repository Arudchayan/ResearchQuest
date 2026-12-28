import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { NewTopicForm } from "../../../components/topics/NewTopicForm";
import { askBeforeLeaving } from "../../../lib/unsavedText";

describe("NewTopicForm", () => {
  it("submits the name and a multiline objective together, then clears", async () => {
    const onCreate = vi.fn().mockResolvedValue(true);
    render(<NewTopicForm open topics={[]} onOpenExisting={vi.fn()} onCreate={onCreate} />);
    fireEvent.change(screen.getByLabelText("Topic name"), { target: { value: " Retrieval " } });
    fireEvent.change(screen.getByLabelText("Topic description"), { target: { value: "Compare methods.\nPick one." } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(onCreate).toHaveBeenCalledWith({ name: "Retrieval", kind: "research", description: "Compare methods.\nPick one." }, expect.any(Function));
    await waitFor(() => expect(screen.getByLabelText("Topic name")).toHaveValue(""));
    expect(screen.getByLabelText("Topic description")).toHaveValue("");
  });

  it("does not ask about a topic that was just created when it opens", async () => {
    const opened = vi.fn();
    render(<NewTopicForm open topics={[]} onOpenExisting={vi.fn()} onCreate={async (_input, release) => {
      expect(askBeforeLeaving(opened)).toBe(false);
      release();
      return askBeforeLeaving(opened);
    }} />);
    fireEvent.change(screen.getByLabelText("Topic name"), { target: { value: "Retrieval" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(opened).toHaveBeenCalledTimes(1));
  });

  it("leaves out an empty objective and keeps the draft when creation fails or the form closes", async () => {
    const onCreate = vi.fn().mockResolvedValue(false);
    const view = render(<NewTopicForm open topics={[]} onOpenExisting={vi.fn()} onCreate={onCreate} />);
    fireEvent.change(screen.getByLabelText("Topic name"), { target: { value: "Retrieval" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(onCreate).toHaveBeenCalledWith({ name: "Retrieval", kind: "research" }, expect.any(Function));
    await waitFor(() => expect(screen.getByRole("button", { name: "Add" })).toBeEnabled());
    view.rerender(<NewTopicForm open={false} topics={[]} onOpenExisting={vi.fn()} onCreate={onCreate} />);
    view.rerender(<NewTopicForm open topics={[]} onOpenExisting={vi.fn()} onCreate={onCreate} />);
    expect(screen.getByLabelText("Topic name")).toHaveValue("Retrieval");
  });

  it("offers a case and spacing variant but still lets both exist", async () => {
    const existing = { id: "t1", user_id: "u", name: "Machine Learning", created_at: "2026-01-01", updated_at: "2026-01-01", note_count: 0, paper_count: 0, idea_count: 0 };
    const onCreate = vi.fn().mockResolvedValue(true);
    const onOpenExisting = vi.fn();
    render(<NewTopicForm open topics={[existing]} onOpenExisting={onOpenExisting} onCreate={onCreate} />);
    fireEvent.change(screen.getByLabelText("Topic name"), { target: { value: "  machine-LEARNING " } });
    fireEvent.click(screen.getByRole("button", { name: "Open “Machine Learning”" }));
    expect(onOpenExisting).toHaveBeenCalledWith(existing);
    fireEvent.click(screen.getByRole("button", { name: "Create anyway" }));
    expect(onCreate).toHaveBeenCalledWith({ name: "machine-LEARNING", kind: "research" }, expect.any(Function));
    await waitFor(() => expect(screen.getByLabelText("Topic name")).toHaveValue(""));
  });
});
