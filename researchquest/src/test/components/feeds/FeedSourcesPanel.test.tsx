import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FeedSourcesPanel } from "../../../components/feeds/FeedSourcesPanel";
import type { FeedSource } from "../../../types/database";

const existing: FeedSource = {
  id: "source-1",
  user_id: "user-1",
  name: "arXiv cs.CL",
  kind: "rss",
  config: {},
  enabled: true,
  created_at: "2026-09-01T00:00:00Z",
  updated_at: "2026-09-01T00:00:00Z",
} as FeedSource;

function renderPanel(sources: FeedSource[] = []) {
  const addSource = vi.fn().mockResolvedValue(null);
  const feedSources = {
    sources,
    loading: false,
    error: null,
    busyId: null,
    busyIds: [],
    refreshSources: vi.fn(),
    addSource,
    updateSource: vi.fn(),
    checkSource: vi.fn(),
    removeSource: vi.fn(),
    setSourceEnabled: vi.fn(),
  } as unknown as Parameters<typeof FeedSourcesPanel>[0]["feedSources"];
  render(<FeedSourcesPanel feedSources={feedSources} />);
  return { addSource };
}

describe("FeedSourcesPanel field validation", () => {
  beforeEach(() => vi.clearAllMocks());

  it("focuses an invalid URL inline without a request, then keeps values and succeeds after correction", async () => {
    const { addSource } = renderPanel();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Source name"), "arXiv cs.LG");
    await user.selectOptions(screen.getByLabelText("Source kind"), "arxiv");
    await user.type(screen.getByLabelText("Source URL (optional)"), "not a url");
    await user.click(screen.getByRole("button", { name: /add/i }));

    const url = screen.getByLabelText("Source URL (optional)");
    expect(addSource).not.toHaveBeenCalled();
    expect(url).toHaveFocus();
    expect(url).toHaveAttribute("aria-invalid", "true");
    expect(url).toHaveAccessibleDescription("Source URL must start with http:// or https://.");

    await user.clear(url);
    await user.type(url, "https://arxiv.org/list/cs.LG/recent");
    expect(url).not.toHaveAttribute("aria-invalid");
    expect(screen.getByLabelText("Source name")).toHaveValue("arXiv cs.LG");
    expect(screen.getByLabelText("Source kind")).toHaveValue("arxiv");

    await user.click(screen.getByRole("button", { name: /add/i }));
    await waitFor(() => expect(addSource).toHaveBeenCalledTimes(1));
    expect(addSource).toHaveBeenCalledWith({
      name: "arXiv cs.LG",
      kind: "arxiv",
      url: "https://arxiv.org/list/cs.LG/recent",
    });
  });

  it("marks a duplicate name on the name field and sends nothing", async () => {
    const { addSource } = renderPanel([existing]);
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Source name"), "  ARXIV CS.CL ");
    await user.click(screen.getByRole("button", { name: /add/i }));

    expect(addSource).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Source name")).toHaveFocus();
    expect(screen.getByText("A source with this name already exists.")).toBeInTheDocument();
  });
});
