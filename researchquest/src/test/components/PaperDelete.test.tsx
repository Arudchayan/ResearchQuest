import { describe, it, expect, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PaperInspector } from "../../components/papers/PaperInspector";
import type { Paper } from "../../types/database";

// Mock sub-components
vi.mock("../../components/topics/TopicSelector", () => ({
  TopicSelector: () => <div>TopicSelector</div>,
}));

const mockPaper: Paper = {
  id: "1",
  title: "Test Paper",
  authors: ["Author 1"],
  publication_date: "2023-01-01",
  user_id: "user1",
  created_at: "2023-01-01",
  updated_at: "2023-01-01",
  abstract: "Abstract",
  status: "To Read",
  citation_count: 0,
};

describe("deleting a paper from the inspector", () => {
  const open = async () => {
    const user = userEvent.setup();
    const onDelete = vi.fn().mockResolvedValue(undefined);
    render(<PaperInspector paper={mockPaper} onClose={vi.fn()} onUpdate={vi.fn()} onDelete={onDelete} />);
    // Not beside Edit, where it could be pressed by mistake.
    expect(screen.queryByRole("button", { name: /delete/i })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "More" }));
    await user.click(screen.getByRole("menuitem", { name: "Delete paper" }));
    return { user, onDelete, dialog: screen.getByRole("alertdialog", { name: "Delete paper" }) };
  };

  it("asks first, then deletes", async () => {
    const { user, onDelete, dialog } = await open();
    expect(dialog).toHaveTextContent("Test Paper");
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Delete" }));
    expect(onDelete).toHaveBeenCalledExactlyOnceWith(mockPaper);
  });

  it("changes nothing on cancel", async () => {
    const { user, onDelete } = await open();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onDelete).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: "More" })).toHaveFocus();
  });
});
