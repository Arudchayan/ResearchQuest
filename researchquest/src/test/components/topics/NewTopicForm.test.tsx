import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { NewTopicForm } from "../../../components/topics/NewTopicForm";

describe("NewTopicForm", () => {
  it("submits the name and a multiline objective together, then clears", async () => {
    const onCreate = vi.fn().mockResolvedValue(true);
    render(<NewTopicForm open onCreate={onCreate} />);
    fireEvent.change(screen.getByLabelText("Topic name"), { target: { value: " Retrieval " } });
    fireEvent.change(screen.getByLabelText("Topic description"), { target: { value: "Compare methods.\nPick one." } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(onCreate).toHaveBeenCalledWith({ name: "Retrieval", kind: "research", description: "Compare methods.\nPick one." });
    await waitFor(() => expect(screen.getByLabelText("Topic name")).toHaveValue(""));
    expect(screen.getByLabelText("Topic description")).toHaveValue("");
  });

  it("leaves out an empty objective and keeps the draft when creation fails or the form closes", async () => {
    const onCreate = vi.fn().mockResolvedValue(false);
    const view = render(<NewTopicForm open onCreate={onCreate} />);
    fireEvent.change(screen.getByLabelText("Topic name"), { target: { value: "Retrieval" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(onCreate).toHaveBeenCalledWith({ name: "Retrieval", kind: "research" });
    await waitFor(() => expect(screen.getByRole("button", { name: "Add" })).toBeEnabled());
    view.rerender(<NewTopicForm open={false} onCreate={onCreate} />);
    view.rerender(<NewTopicForm open onCreate={onCreate} />);
    expect(screen.getByLabelText("Topic name")).toHaveValue("Retrieval");
  });
});
