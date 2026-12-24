import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FeedsView } from "../../../components/feeds/FeedsView";
import { buildFeedShortlist } from "../../../components/feeds/feedShortlistData";
import {
  DEFAULT_FEED_FILTERS,
  forgetFeedSearch,
  loadFeedFilters,
  saveFeedFilters,
} from "../../../lib/feedFilters";
import { useAppStore } from "../../../store/appStore";
import type { FeedItem, FeedSource } from "../../../types/database";

const orphanItem: FeedItem = {
  id: "feed-item-orphan",
  user_id: "test-user",
  source_id: null,
  type: "paper",
  title: "Orphan paper lead",
  summary: "Should still appear with 0 sources.",
  url: "https://example.com/paper",
  payload: {},
  status: "new",
  external_id: "paper-orphan",
  published_at: "2026-09-24T12:00:00Z",
  created_at: "2026-09-24T12:00:00Z",
  updated_at: "2026-09-24T12:00:00Z",
};

const hookState = {
  items: [orphanItem] as FeedItem[],
  totalCount: 1,
  loading: false,
  loadingOlder: false,
  hasMore: false,
  loaded: true,
  counts: null as null | Record<string, number>,
  error: null as string | null,
  archiving: false,
  isItemBusy: () => false,
  refreshFeedItems: vi.fn(),
  retryFeedItems: vi.fn(),
  archiveFeedItem: vi.fn(),
  restoreFeedItem: vi.fn(),
  markFeedItemTriaged: vi.fn(),
  promoteFeedItem: vi.fn(),
  previewFeedPromotion: vi.fn(),
  loadOlderFeedItems: vi.fn(),
  archiveMatchingFeedItems: vi.fn(),
};

const { navigateToViewMock, feedItemsCalls } = vi.hoisted(() => ({
  navigateToViewMock: vi.fn(),
  feedItemsCalls: [] as unknown[][],
}));

vi.mock("../../../hooks/useFeedItems", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../../hooks/useFeedItems")>();
  return {
    ...actual,
    useFeedItems: (...args: unknown[]) => {
      feedItemsCalls.push(args);
      return hookState;
    },
  };
});

vi.mock("../../../lib/softNavigation", () => ({
  navigateToView: navigateToViewMock,
}));

const sourcesState = {
  sources: [] as FeedSource[],
  loading: false,
  error: null as string | null,
  busyId: null as string | null,
  refreshSources: vi.fn(),
  addSource: vi.fn(),
  removeSource: vi.fn(),
  setSourceEnabled: vi.fn(),
};

vi.mock("../../../hooks/useFeedSources", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../../hooks/useFeedSources")>();
  return { ...actual, useFeedSources: () => sourcesState };
});

vi.mock("../../../components/feeds/FeedSourcesPanel", () => ({
  FeedSourcesPanel: () => null,
}));

describe("FeedsView", () => {
  beforeEach(() => {
    sourcesState.sources = [];
    sourcesState.loading = false;
    sourcesState.error = null;
    hookState.items = [orphanItem];
    hookState.totalCount = 1;
    hookState.loading = false;
    hookState.loadingOlder = false;
    hookState.hasMore = false;
    hookState.error = null;
    hookState.archiving = false;
    hookState.counts = null;
    localStorage.clear();
    hookState.refreshFeedItems.mockReset();
    hookState.retryFeedItems.mockReset();
    hookState.archiveFeedItem.mockReset();
    hookState.markFeedItemTriaged.mockReset();
    hookState.promoteFeedItem.mockReset();
    hookState.previewFeedPromotion.mockReset();
    hookState.loadOlderFeedItems.mockReset();
    hookState.archiveMatchingFeedItems.mockReset();
    navigateToViewMock.mockReset();
    useAppStore.setState({
      user: {
        id: "test-user",
        email: "test@example.com",
      } as never,
    });
  });

  it("lists orphan feed_items even when feed_sources is empty", async () => {
    render(<FeedsView />);

    expect(await screen.findByText("Orphan paper lead")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Feed filters" })).toBeInTheDocument();
    expect(
      screen.getByText(/adding a source does not start automatic RSS ingestion/i),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/inbox stays empty/i),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(/orphan items without a source are not shown/i),
    ).not.toBeInTheDocument();
  });

  it("labels known, removed and null sources and keeps original links usable", () => {
    const base = { ...orphanItem, url: "https://example.com/paper" };
    sourcesState.sources = [
      {
        id: "source-known",
        user_id: "test-user",
        name: "arXiv cs.CL",
        kind: "arxiv",
        config: {},
        enabled: true,
        created_at: "2026-09-24T12:00:00Z",
        updated_at: "2026-09-24T12:00:00Z",
      },
    ];
    hookState.items = [
      { ...base, id: "a", title: "Known lead", source_id: "source-known" },
      { ...base, id: "b", title: "Removed lead", source_id: "source-gone" },
      { ...base, id: "c", title: "Null lead", source_id: null },
    ];
    hookState.totalCount = 3;
    render(<FeedsView />);

    const card = (title: string) =>
      screen.getByRole("heading", { name: title }).closest("article")!;
    expect(within(card("Known lead")).getByText("arXiv cs.CL")).toBeInTheDocument();
    expect(within(card("Removed lead")).getByText("Removed source")).toBeInTheDocument();
    expect(within(card("Null lead")).getByText("Unattributed")).toBeInTheDocument();
    for (const title of ["Known lead", "Removed lead", "Null lead"]) {
      expect(within(card(title)).getByRole("link", { name: /open source/i })).toHaveAttribute(
        "href",
        "https://example.com/paper",
      );
    }
  });

  it("does not call a source removed while the source list is unavailable", () => {
    sourcesState.error = "Couldn't load feed sources. Retry?";
    hookState.items = [{ ...orphanItem, source_id: "source-x" }];
    render(<FeedsView />);
    expect(screen.getByText("Source unavailable")).toBeInTheDocument();
    expect(screen.queryByText("Removed source")).not.toBeInTheDocument();
  });

  it("scopes the inbox to a chosen source or to Unattributed", async () => {
    sourcesState.sources = [
      { id: "source-a", user_id: "test-user", name: "Alpha feed", kind: "rss", config: {}, enabled: true, created_at: "", updated_at: "" },
      { id: "source-b", user_id: "test-user", name: "Beta feed", kind: "rss", config: {}, enabled: true, created_at: "", updated_at: "" },
    ];
    const user = userEvent.setup();
    render(<FeedsView />);
    const select = screen.getByRole("combobox", { name: "Filter by source" });
    const lastScope = () =>
      (feedItemsCalls[feedItemsCalls.length - 1][1] as { source: string }).source;
    expect(lastScope()).toBe("all");

    await user.selectOptions(select, "Beta feed");
    expect(lastScope()).toBe("source-b");
    await user.selectOptions(select, "Unattributed");
    expect(lastScope()).toBe("unattributed");
  });

  it("keeps the manual lead form closed until asked and cancels without saving", async () => {
    const user = userEvent.setup();
    render(<FeedsView />);
    expect(screen.queryByRole("form", { name: "Add a lead manually" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Add lead" }));
    const form = screen.getByRole("form", { name: "Add a lead manually" });
    await user.type(within(form).getByLabelText("Lead title"), "Half typed");
    await user.click(within(form).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("form", { name: "Add a lead manually" })).not.toBeInTheDocument();
    expect(hookState.refreshFeedItems).not.toHaveBeenCalled();
  });

  it("blocks an invalid lead URL with an inline error", async () => {
    const user = userEvent.setup();
    render(<FeedsView />);
    await user.click(screen.getByRole("button", { name: "Add lead" }));
    const form = screen.getByRole("form", { name: "Add a lead manually" });
    await user.type(within(form).getByLabelText("Lead title"), "Bad link");
    await user.type(within(form).getByLabelText("Lead URL (optional)"), "javascript:alert(1)");
    await user.click(within(form).getByRole("button", { name: "Save lead" }));
    expect(await within(form).findByRole("alert")).toHaveTextContent(/url/i);
    expect(hookState.refreshFeedItems).not.toHaveBeenCalled();
  });

  it("previews a promotion first and writes nothing until the final action", async () => {
    hookState.previewFeedPromotion.mockResolvedValue({ item: orphanItem, target: "task", reusable: null });
    hookState.promoteFeedItem.mockResolvedValue({ target: "task" });
    const user = userEvent.setup();
    render(<FeedsView />);

    await user.click(screen.getByRole("button", { name: /promote orphan paper lead to task/i }));
    expect(hookState.previewFeedPromotion).toHaveBeenCalledWith("feed-item-orphan", "task");
    expect(hookState.promoteFeedItem).not.toHaveBeenCalled();

    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(hookState.promoteFeedItem).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: /promote orphan paper lead to task/i }));
    const reopened = await screen.findByRole("dialog");
    const title = within(reopened).getByLabelText("Task title");
    await user.clear(title);
    await user.type(title, "Edited title");
    await user.click(within(reopened).getByRole("button", { name: "Create task" }));
    expect(hookState.promoteFeedItem).toHaveBeenCalledWith(
      "feed-item-orphan",
      "task",
      { confirmed: true, fields: expect.objectContaining({ title: "Edited title" }) },
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("shows the exact filtered count, not the loaded page length", () => {
    hookState.totalCount = 859;
    hookState.hasMore = true;
    render(<FeedsView />);

    expect(screen.getByText(/1 of 859 items/i)).toBeInTheDocument();
    expect(
      screen.queryByText(/latest 100/i),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /load older/i }),
    ).toBeInTheDocument();
  });

  it("loads the next keyset page from Load older", async () => {
    hookState.totalCount = 200;
    hookState.hasMore = true;
    const user = userEvent.setup();
    render(<FeedsView />);

    await user.click(screen.getByRole("button", { name: /load older/i }));
    expect(hookState.loadOlderFeedItems).toHaveBeenCalledTimes(1);
  });

  it("confirms archive-all against the matching count", async () => {
    hookState.totalCount = 18;
    const user = userEvent.setup();
    render(<FeedsView />);

    await user.click(
      screen.getByRole("button", { name: /archive all matching/i }),
    );
    expect(hookState.archiveMatchingFeedItems).toHaveBeenCalledTimes(1);
  });

  it("explains a backwards date range and blocks bulk archive", () => {
    hookState.totalCount = 18;
    render(<FeedsView />);

    fireEvent.change(screen.getByLabelText("Published or received from"), { target: { value: "2026-02-01" } });
    fireEvent.change(screen.getByLabelText("Published or received to"), { target: { value: "2026-01-01" } });

    expect(screen.getByRole("alert")).toHaveTextContent(/on or before/i);
    expect(screen.getByRole("button", { name: /archive all matching/i })).toBeDisabled();
  });

  it("remembers filters per account and resets them", async () => {
    const user = userEvent.setup();
    const first = render(<FeedsView />);
    await user.selectOptions(screen.getByRole("combobox", { name: "Filter by type" }), "Papers");
    await user.click(screen.getByRole("button", { name: /^Triaged/ }));
    first.unmount();

    const again = render(<FeedsView />);
    expect(screen.getByRole("button", { name: /^Triaged/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("combobox", { name: "Filter by type" })).toHaveValue("paper");
    again.unmount();

    useAppStore.setState({ user: { id: "other-user" } as never });
    const other = render(<FeedsView />);
    expect(screen.getByRole("button", { name: /^New/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("button", { name: "Reset filters" })).not.toBeInTheDocument();
    other.unmount();

    useAppStore.setState({ user: { id: "test-user" } as never });
    render(<FeedsView />);
    await user.click(screen.getByRole("button", { name: "Reset filters" }));
    expect(screen.getByRole("button", { name: /^New/ })).toHaveAttribute("aria-pressed", "true");
    expect(localStorage.getItem("rq_feed_filters:test-user")).toBeNull();
  });

  it("forgets the typed search on sign-out but keeps the chosen filters", () => {
    saveFeedFilters("test-user", { ...DEFAULT_FEED_FILTERS, type: "paper", q: "private" });
    forgetFeedSearch("test-user");
    expect(loadFeedFilters("test-user")).toEqual({ ...DEFAULT_FEED_FILTERS, type: "paper" });
  });

  it("says whether a card's date is when it was published or received", () => {
    hookState.items = [orphanItem, { ...orphanItem, id: "undated", title: "Undated lead", published_at: null }];
    render(<FeedsView />);

    const card = (name: string) => screen.getByRole("article", { name });
    expect(within(card(orphanItem.title)).getByText(/^Published /)).toBeInTheDocument();
    expect(within(card("Undated lead")).getByText(/^Received /)).toBeInTheDocument();
  });

  it("shows each status count on its bucket", () => {
    hookState.counts = { new: 3, triaged: 2, promoted: 1, archived: 0 };
    render(<FeedsView />);
    for (const name of ["All 6", "New 3", "Triaged 2", "Promoted 1", "Archived 0"]) {
      expect(screen.getByRole("button", { name })).toBeInTheDocument();
    }
  });

  it("moves focus to the following lead after triage, then to the end of the list", async () => {
    const second = { ...orphanItem, id: "second", title: "Second lead" };
    hookState.items = [orphanItem, second];
    hookState.totalCount = 2;
    hookState.markFeedItemTriaged.mockResolvedValue(true);
    const user = userEvent.setup();
    render(<FeedsView />);

    await user.click(screen.getByRole("button", { name: `Mark ${orphanItem.title} as triaged` }));
    await waitFor(() => expect(screen.getByRole("article", { name: "Second lead" })).toHaveFocus());

    await user.click(screen.getByRole("button", { name: "Mark Second lead as triaged" }));
    await waitFor(() => expect(screen.getByRole("button", { name: /end of list/i })).toHaveFocus());
  });

  it("offers Show all and Open Papers when the default New filter is empty", async () => {
    hookState.items = [];
    hookState.totalCount = 0;
    const user = userEvent.setup();
    render(<FeedsView />);

    expect(
      screen.getByRole("heading", { name: /nothing matches these filters/i }),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/add a source above/i),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /show all/i }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /open papers/i }));
    expect(navigateToViewMock).toHaveBeenCalledWith("papers");
  });

  it("keeps Feeds visible and points to the library when every filter is empty", async () => {
    hookState.items = [];
    hookState.totalCount = 0;
    const user = userEvent.setup();
    render(<FeedsView />);

    await user.click(screen.getByRole("button", { name: /show all/i }));

    expect(
      screen.getByRole("heading", { name: /nothing to triage/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/nothing arrives on its own/i),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /open papers/i }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /show all/i }),
    ).not.toBeInTheDocument();
  });

  it("keeps loaded items visible and offers one retry when loading older fails", async () => {
    hookState.error = "n.or is not a function";
    hookState.hasMore = true;
    hookState.totalCount = 200;
    const user = userEvent.setup();
    render(<FeedsView />);

    expect(screen.getByText("Orphan paper lead")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(/n\.or is not a function/i);
    expect(screen.queryByRole("button", { name: /load older/i })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /retry/i }));
    expect(hookState.retryFeedItems).toHaveBeenCalledTimes(1);
  });

  it("switches to the compact layout and keeps the card actions", async () => {
    const user = userEvent.setup();
    render(<FeedsView />);
    const toggle = screen.getByRole("button", { name: "Compact layout" });
    expect(toggle).toHaveAttribute("aria-pressed", "false");

    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: `Archive ${orphanItem.title}` })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: `Promote ${orphanItem.title} to Paper` })).toBeInTheDocument();
    expect(screen.getByText("new")).toBeInTheDocument();
  });
});


describe("reviewed Feed shortlist", () => {
  const owner = "test-user";
  const source: FeedSource = { id: "source-known", user_id: owner, name: "Known source", kind: "arxiv",
    config: { token: "SOURCE_SECRET" }, enabled: true, created_at: "2026-01-01", updated_at: "2026-01-01" };
  const fixtures = Array.from({ length: 7 }, (_, i): FeedItem => ({
    ...orphanItem, id: `shortlist-${i}`, title: i < 2 ? "Duplicate title" : `Lead ${i}`,
    source_id: i === 0 ? source.id : i === 1 ? "gone" : null,
    payload: { token: "RAW_SECRET" }, external_id: "EXTERNAL_SECRET",
    triage_note: "PRIVATE_NOTE", dismiss_reason: "other",
  }));
  it("exports an exact allowlisted owner selection with truthful attribution and opt-in notes", () => {
    const selectedIds = new Set(fixtures.slice(0, 5).map(item => item.id));
    const args = { owner, selectedIds, items: fixtures, filters: { ...DEFAULT_FEED_FILTERS }, sources: [source], sourcesLoaded: true, includeAnnotations: false };
    const result = buildFeedShortlist(args)!;
    expect(result.leads.map(item => item.id)).toEqual([...selectedIds]);
    expect(result.leads[0].source).toEqual({ state: "known", label: source.name });
    expect(result.leads[1].source.state).toBe("removed");
    expect(result.leads[2].source.state).toBe("unattributed");
    expect(JSON.stringify(result)).not.toMatch(/SOURCE_SECRET|RAW_SECRET|EXTERNAL_SECRET|PRIVATE_NOTE|test-user/);
    expect(buildFeedShortlist({ ...args, sourcesLoaded: false })?.leads[1].source.state).toBe("unknown");
    expect(buildFeedShortlist({ ...args, includeAnnotations: true })?.leads[0]).toMatchObject({ triageNote: "PRIVATE_NOTE", dismissReason: "other" });
    expect(buildFeedShortlist({ ...args, owner: "other" })).toBeNull();
    expect(buildFeedShortlist({ ...args, items: fixtures.slice(1) })).toBeNull();
    expect(buildFeedShortlist({ ...args, filters: { ...args.filters, status: "archived" } })).toBeNull();
    const search = buildFeedShortlist({ ...args, selectedIds: new Set([fixtures[0].id]), filters: { ...args.filters, q: "Duplicate title" } });
    expect(search?.scope).toMatchObject({ searchApplied: true, searchTextIncluded: false });
  });

  it("retains loaded selections across paging but invalidates a reviewed file on filter or refresh", async () => {
    const user = userEvent.setup();
    localStorage.clear();
    useAppStore.setState({ user: { id: owner } as never });
    hookState.items = fixtures.slice(0, 5);
    hookState.totalCount = 7;
    hookState.loaded = true;
    hookState.loading = false;
    hookState.loadingOlder = false;
    hookState.error = null;
    hookState.archiving = false;
    sourcesState.sources = [source];
    sourcesState.loading = false;
    sourcesState.error = null;
    const { rerender } = render(<FeedsView />);
    const boxes = () => screen.getAllByRole("checkbox", { name: /for shortlist$/ });
    const preview = screen.getByRole("button", { name: "Preview shortlist export" });
    expect(preview).toBeDisabled();
    for (const box of boxes().slice(0, 4)) await user.click(box);
    hookState.loadingOlder = true; rerender(<FeedsView />);
    expect(preview).toBeDisabled();
    hookState.items = fixtures; hookState.loadingOlder = false; rerender(<FeedsView />);
    await user.click(boxes()[5]);
    await user.click(preview);
    const reviewed = screen.getByLabelText("Shortlist export preview");
    const data = JSON.parse(reviewed.textContent!);
    expect(data.leads.map((item: { id: string }) => item.id)).toEqual([fixtures[0].id, fixtures[1].id, fixtures[2].id, fixtures[3].id, fixtures[5].id]);
    expect(reviewed).not.toHaveTextContent("PRIVATE_NOTE");
    await user.click(screen.getByRole("checkbox", { name: "Include private triage notes and dismissal reasons" }));
    expect(screen.queryByRole("button", { name: "Download shortlist JSON" })).not.toBeInTheDocument();
    await user.click(preview);
    expect(screen.getByLabelText("Shortlist export preview")).toHaveTextContent("PRIVATE_NOTE");
    await user.click(screen.getByRole("button", { name: "Refresh", exact: true }));
    expect(screen.queryByRole("button", { name: "Download shortlist JSON" })).not.toBeInTheDocument();
    expect(preview).toBeDisabled();
    await user.click(boxes()[0]);
    await user.click(preview);
    await user.type(screen.getByRole("searchbox", { name: "Search titles and summaries" }), "private query");
    expect(screen.queryByRole("button", { name: "Download shortlist JSON" })).not.toBeInTheDocument();
    expect(preview).toBeDisabled();
  });
});
