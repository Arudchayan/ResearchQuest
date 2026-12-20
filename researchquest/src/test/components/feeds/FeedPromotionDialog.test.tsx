import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { FeedPromotionDialog } from "../../../components/feeds/FeedPromotionDialog";
import type { FeedPromotionPreview } from "../../../hooks/useFeedItems";
import type { FeedItem, FeedPromoteTarget } from "../../../types/database";

const item: FeedItem = {
  id: "lead-1",
  user_id: "user-1",
  type: "custom",
  title: "Original lead title",
  summary: "Why this matters.",
  url: "https://example.org/post",
  payload: { authors: ["Ada Lovelace", "Alan Turing"] },
  status: "new",
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
};

function preview(
  target: FeedPromoteTarget,
  reusable: FeedPromotionPreview["reusable"] = null,
): FeedPromotionPreview {
  return { item, target, reusable };
}

function setup(p: FeedPromotionPreview) {
  const onConfirm = vi.fn();
  const onClose = vi.fn();
  render(<FeedPromotionDialog preview={p} busy={false} onConfirm={onConfirm} onClose={onClose} />);
  return { onConfirm, onClose, user: userEvent.setup() };
}

describe("FeedPromotionDialog", () => {
  it("lets a Task title be edited and commits only on the final action", async () => {
    const { onConfirm, user } = setup(preview("task"));
    const title = screen.getByLabelText("Task title");
    expect(title).toHaveValue("Original lead title");
    await user.clear(title);
    await user.type(title, "Read and summarise the post");
    await user.selectOptions(screen.getByLabelText("Priority"), "high");
    expect(onConfirm).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Create task" }));
    expect(onConfirm).toHaveBeenCalledWith({
      confirmed: true,
      fields: {
        title: "Read and summarise the post",
        priority: "high",
        description: "Why this matters.",
      },
    });
  });

  it("cancel closes without confirming", async () => {
    const { onConfirm, onClose, user } = setup(preview("task"));
    await user.type(screen.getByLabelText("Task title"), " extra");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("shows paper metadata fields and blocks an invalid source URL", async () => {
    const { onConfirm, user } = setup(preview("paper"));
    expect(screen.getByLabelText("Authors (comma separated)")).toHaveValue("Ada Lovelace, Alan Turing");
    const url = screen.getByLabelText("Source URL");
    await user.clear(url);
    await user.type(url, "javascript:alert(1)");
    await user.click(screen.getByRole("button", { name: "Add paper" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/source url/i);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("blocks an empty title", async () => {
    const { onConfirm, user } = setup(preview("note"));
    await user.clear(screen.getByLabelText("Note title"));
    await user.click(screen.getByRole("button", { name: "Create note" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/title is required/i);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("offers Reuse existing (default) or Create another when a destination is remembered", async () => {
    const reusable = { id: "note-1", title: "My earlier note", reason: "previous" as const };
    const { onConfirm, user } = setup(preview("note", reusable));
    expect(screen.getByRole("radio", { name: /reuse existing note/i })).toBeChecked();
    expect(screen.queryByLabelText("Note title")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Link existing Note" }));
    expect(onConfirm).toHaveBeenLastCalledWith({ confirmed: true, reuseEntityId: "note-1" });

    await user.click(screen.getByRole("radio", { name: /create another note/i }));
    expect(screen.getByLabelText("Note title")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Create note" }));
    expect(onConfirm).toHaveBeenLastCalledWith(
      expect.objectContaining({ confirmed: true, fields: expect.objectContaining({ title: "Original lead title" }) }),
    );
    expect(onConfirm.mock.calls.at(-1)?.[0]).not.toHaveProperty("reuseEntityId");
  });
});
