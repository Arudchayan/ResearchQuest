import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { FeedItemCard } from "../../../components/feeds/FeedItemCard";
import type { FeedItem } from "../../../types/database";

const feedItem: FeedItem = {
  id: "feed-item-1",
  user_id: "user-1",
  source_id: null,
  type: "paper",
  title: "Attention Is All You Need",
  summary: "A transformer paper worth triaging.",
  url: "https://example.com/paper",
  payload: {},
  status: "new",
  external_id: "paper-1",
  published_at: "2026-07-20T12:00:00Z",
  created_at: "2026-07-20T12:00:00Z",
  updated_at: "2026-07-20T12:00:00Z",
};

describe("FeedItemCard", () => {
  it("renders feed metadata and calls promote action with selected target", async () => {
    const onPromote = vi.fn();
    const onArchive = vi.fn();
    const user = userEvent.setup();

    render(
      <FeedItemCard
        item={feedItem}
        onArchive={onArchive}
        onPromote={onPromote}
      />,
    );

    expect(screen.getByText("Paper")).toBeInTheDocument();
    expect(screen.getByText("new")).toBeInTheDocument();
    expect(screen.getByText("Attention Is All You Need")).toBeInTheDocument();
    expect(screen.getByText("A transformer paper worth triaging.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /open source/i })).toHaveAttribute(
      "href",
      "https://example.com/paper",
    );

    await user.click(
      screen.getByRole("button", {
        name: /promote attention is all you need to task/i,
      }),
    );

    expect(onPromote).toHaveBeenCalledWith("feed-item-1", "task");
    expect(onArchive).not.toHaveBeenCalled();
  });

  it("offers Restore to New on archived cards only", async () => {
    const onRestore = vi.fn();
    const user = userEvent.setup();
    const { rerender } = render(
      <FeedItemCard item={{ ...feedItem, status: "archived" }} onRestore={onRestore} onArchive={vi.fn()} />,
    );
    await user.click(screen.getByRole("button", { name: /restore attention is all you need to new/i }));
    expect(onRestore).toHaveBeenCalledWith("feed-item-1");
    expect(screen.queryByRole("button", { name: /^archive /i })).not.toBeInTheDocument();

    rerender(<FeedItemCard item={feedItem} onRestore={onRestore} onArchive={vi.fn()} />);
    expect(screen.queryByRole("button", { name: /restore/i })).not.toBeInTheDocument();
  });

  it("does not offer Archive on promoted cards, matching bulk archive", () => {
    render(<FeedItemCard item={{ ...feedItem, status: "promoted" }} onArchive={vi.fn()} onRestore={vi.fn()} />);
    expect(screen.queryByRole("button", { name: /^archive /i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /restore/i })).not.toBeInTheDocument();
  });

  it("renders unsafe feed item URLs without a link", () => {
    render(
      <FeedItemCard
        item={{ ...feedItem, url: "javascript:alert(1)" }}
      />,
    );

    expect(
      screen.queryByRole("link", { name: /open source/i }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("Open source")).toBeInTheDocument();
  });

  it("opens the saved destination from a promoted card and labels a removed one", () => {
    const promoted = { ...feedItem, status: "promoted" as const };
    const { rerender } = render(
      <FeedItemCard
        item={promoted}
        destination={{ kind: "open", target: "task", href: "/tasks/task-9" }}
      />,
    );
    expect(screen.getByRole("link", { name: /open saved task for attention/i })).toHaveAttribute(
      "href",
      "/tasks/task-9",
    );

    rerender(<FeedItemCard item={promoted} destination={{ kind: "missing", target: "task" }} />);
    expect(screen.queryByRole("link", { name: /open saved/i })).not.toBeInTheDocument();
    expect(screen.getByText("Saved Task is no longer available")).toBeInTheDocument();

    rerender(<FeedItemCard item={promoted} destination={{ kind: "unrecorded" }} />);
    expect(screen.getByText("Saved destination was not recorded")).toBeInTheDocument();
  });
});
