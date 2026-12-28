import { expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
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

it("deletes from the menu without asking, because it can be undone", async () => {
  const user = userEvent.setup();
  const onDelete = vi.fn().mockResolvedValue(undefined);
  render(<PaperInspector paper={mockPaper} onClose={vi.fn()} onUpdate={vi.fn()} onDelete={onDelete} />);
  // Not beside Edit, where it could be pressed by mistake.
  expect(screen.queryByRole("button", { name: /delete/i })).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "More actions: Test Paper" }));
  await user.click(screen.getByRole("menuitem", { name: "Delete paper" }));
  expect(onDelete).toHaveBeenCalledExactlyOnceWith(mockPaper);
  expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
});
