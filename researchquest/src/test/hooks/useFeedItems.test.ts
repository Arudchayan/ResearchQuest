import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { toast } from "sonner";
import "../mocks/supabase";
import { mockSupabaseClient } from "../mocks/supabase";
import {
  applyFeedItemKeysetCursor,
  buildPromotePaperFields,
  feedItemsKeysetOrFilter,
  getApiBaseUrl,
  mergeRealtimeFeedItem,
  paperMatchesFeedItem,
  useFeedItems,
} from "../../hooks/useFeedItems";
import { applyFeedItemListFilters, feedItemMatchesFilters } from "../../lib/feedFilters";
import { clearListCache } from "../../lib/idbCache";
import type { FeedItem } from "../../types/database";

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    loading: vi.fn(),
    warning: vi.fn(),
  },
}));

function createFeedItem(overrides: Partial<FeedItem> = {}): FeedItem {
  return {
    id: "item-1",
    user_id: "user-1",
    source_id: null,
    type: "paper",
    title: "Seed item",
    summary: "Abstract text",
    url: "https://arxiv.org/abs/1706.03762",
    payload: {
      authors: ["Ashish Vaswani", "Noam Shazeer"],
      arxiv_id: "1706.03762",
    },
    status: "new",
    external_id: "arxiv:1706.03762",
    published_at: "2026-09-20T12:00:00.000Z",
    created_at: "2026-09-21T12:00:00.000Z",
    updated_at: "2026-09-21T12:00:00.000Z",
    ...overrides,
  };
}

function createRecorder() {
  const calls: Array<[string, ...unknown[]]> = [];
  const builder: {
    calls: Array<[string, ...unknown[]]>;
    eq: (column: string, value: unknown) => typeof builder;
    neq: (column: string, value: unknown) => typeof builder;
    is: (column: string, value: unknown) => typeof builder;
    or: (filters: string) => typeof builder;
    order: (
      column: string,
      options?: { ascending?: boolean; nullsFirst?: boolean },
    ) => typeof builder;
    limit: (count: number) => typeof builder;
  } = {
    calls,
    eq: (column, value) => {
      calls.push(["eq", column, value]);
      return builder;
    },
    neq: (column, value) => {
      calls.push(["neq", column, value]);
      return builder;
    },
    is: (column, value) => {
      calls.push(["is", column, value]);
      return builder;
    },
    or: (filters) => {
      calls.push(["or", filters]);
      return builder;
    },
    order: (column, options) => {
      calls.push(["order", column, options]);
      return builder;
    },
    limit: (count) => {
      calls.push(["limit", count]);
      return builder;
    },
  };
  return builder;
}

function createBuilder(result: {
  data?: unknown;
  error?: unknown;
  count?: number | null;
} = {}) {
  const calls: Array<[string, ...unknown[]]> = [];
  const builder: Record<string, unknown> = { calls };
  const chain = (...args: unknown[]) => {
    const method = args[0] as string;
    calls.push([method, ...args.slice(1)]);
    return builder;
  };
  for (const method of [
    "select",
    "eq",
    "neq",
    "or",
    "is",
    "gt",
    "not",
    "order",
    "limit",
    "in",
    "update",
  ]) {
    builder[method] = vi.fn((...args: unknown[]) => chain(method, ...args));
  }
  builder.single = vi.fn(async () => ({
    data: result.data ?? null,
    error: result.error ?? null,
  }));
  builder.then = (onFulfilled?: (value: unknown) => unknown) =>
    Promise.resolve({
      data: result.data ?? [],
      error: result.error ?? null,
      count: result.count ?? null,
    }).then(onFulfilled);
  return builder as typeof builder & {
    calls: Array<[string, ...unknown[]]>;
    select: ReturnType<typeof vi.fn>;
    eq: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    or: ReturnType<typeof vi.fn>;
  };
}

describe("useFeedItems getApiBaseUrl", () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("builds the gateway base URL and trims a trailing slash", () => {
    vi.stubEnv("VITE_SUPABASE_URL", "https://example.supabase.co/");
    expect(getApiBaseUrl()).toBe(
      "https://example.supabase.co/functions/v1/api/v1",
    );
  });

  it("throws an explicit error when VITE_SUPABASE_URL is empty", () => {
    vi.stubEnv("VITE_SUPABASE_URL", "");
    expect(() => getApiBaseUrl()).toThrow("Supabase URL is not configured.");
  });

  it("throws an explicit error when VITE_SUPABASE_URL is undefined", () => {
    vi.stubEnv("VITE_SUPABASE_URL", undefined as unknown as string);
    expect(() => getApiBaseUrl()).toThrow("Supabase URL is not configured.");
  });
});

describe("feed inbox query builder", () => {
  it("applies user, type, and status filters on the query", () => {
    const builder = createRecorder();
    applyFeedItemListFilters(builder, {
      userId: "user-1",
      type: "job",
      status: "new",
    });
    expect(builder.calls).toEqual([
      ["eq", "user_id", "user-1"],
      ["eq", "type", "job"],
      ["eq", "status", "new"],
    ]);
  });

  it("scopes the query to one source or to unattributed leads", () => {
    const named = createRecorder();
    applyFeedItemListFilters(named, {
      userId: "user-1",
      type: "all",
      status: "all",
      source: "source-a",
    });
    expect(named.calls).toEqual([
      ["eq", "user_id", "user-1"],
      ["eq", "source_id", "source-a"],
    ]);

    const none = createRecorder();
    applyFeedItemListFilters(none, {
      userId: "user-1",
      type: "all",
      status: "all",
      source: "unattributed",
    });
    expect(none.calls).toEqual([
      ["eq", "user_id", "user-1"],
      ["is", "source_id", null],
    ]);
  });

  it("matches leads against the source filter, including unattributed rows", () => {
    const known = createFeedItem({ source_id: "source-a" });
    const orphan = createFeedItem({ source_id: null });
    expect(feedItemMatchesFilters(known, { source: "source-a" })).toBe(true);
    expect(feedItemMatchesFilters(known, { source: "source-b" })).toBe(false);
    expect(feedItemMatchesFilters(known, { source: "unattributed" })).toBe(false);
    expect(feedItemMatchesFilters(orphan, { source: "unattributed" })).toBe(true);
    expect(feedItemMatchesFilters(orphan, { source: "source-a" })).toBe(false);
    expect(feedItemMatchesFilters(orphan, {})).toBe(true);
  });

  it("omits type and status equality when the filter is all", () => {
    const builder = createRecorder();
    applyFeedItemListFilters(builder, {
      userId: "user-1",
      type: "all",
      status: "all",
    });
    expect(builder.calls).toEqual([["eq", "user_id", "user-1"]]);
  });

  it("builds a keyset cursor that pages older dated rows then NULL published_at", () => {
    const filter = feedItemsKeysetOrFilter({
      published_at: "2026-09-20T12:00:00.000Z",
      created_at: "2026-09-21T12:00:00.000Z",
      id: "item-100",
    });
    expect(filter).toContain(
      'published_at.lt."2026-09-20T12:00:00.000Z"',
    );
    expect(filter).toContain(
      'and(published_at.eq."2026-09-20T12:00:00.000Z",created_at.lt."2026-09-21T12:00:00.000Z")',
    );
    expect(filter).toContain(
      'and(published_at.eq."2026-09-20T12:00:00.000Z",created_at.eq."2026-09-21T12:00:00.000Z",id.lt."item-100")',
    );
    expect(filter).toContain("published_at.is.null");
  });

  it("keeps NULL published_at keyset inside the nulls-last partition", () => {
    const filter = feedItemsKeysetOrFilter({
      published_at: null,
      created_at: "2026-01-02T00:00:00.000Z",
      id: "null-row",
    });
    expect(filter).toContain(
      'and(published_at.is.null,created_at.lt."2026-01-02T00:00:00.000Z")',
    );
    expect(filter).toContain(
      'and(published_at.is.null,created_at.eq."2026-01-02T00:00:00.000Z",id.lt."null-row")',
    );
    expect(filter).not.toContain("published_at.lt.");
  });

  it("does not apply a keyset or() filter when there is no cursor", () => {
    const builder = createRecorder();
    applyFeedItemKeysetCursor(builder, null);
    expect(builder.calls).toEqual([]);
  });

  it("applies the keyset or() filter when a cursor is present", () => {
    const builder = createRecorder();
    applyFeedItemKeysetCursor(builder, {
      published_at: null,
      created_at: "2026-01-02T00:00:00.000Z",
      id: "null-row",
    });
    expect(builder.calls[0]?.[0]).toBe("or");
    expect(String(builder.calls[0]?.[1])).toContain("published_at.is.null");
  });

  it("searches title and summary literally and ANDs the date range", () => {
    const builder = createRecorder();
    applyFeedItemListFilters(builder, {
      userId: "user-1",
      q: ' 100% (a_b)* "x" ',
      from: "2026-01-01",
      to: "2026-01-31",
    });
    const [search, range] = builder.calls.slice(1).map((call) => String(call[1]));
    const pattern = String.raw`"100% \\(a_b\\)\\* \"x\""`;
    expect(search).toBe(`title.imatch.${pattern},summary.imatch.${pattern}`);
    const start = new Date("2026-01-01T00:00:00").toISOString();
    const end = new Date("2026-02-01T00:00:00").toISOString();
    expect(range).toBe(
      `and(published_at.gte."${start}",published_at.lt."${end}"),` +
        `and(published_at.is.null,created_at.gte."${start}",created_at.lt."${end}")`,
    );
  });

  it("applies the same search and date predicate to rows already loaded", () => {
    const item = createFeedItem({
      title: "Attention (is) enough*",
      summary: "Second line",
      published_at: null,
      created_at: "2026-01-15T12:00:00+00:00",
    });
    expect(feedItemMatchesFilters(item, { q: "(IS) enough*" })).toBe(true);
    expect(feedItemMatchesFilters(item, { q: "second" })).toBe(true);
    expect(feedItemMatchesFilters(item, { q: "s.cond" })).toBe(false);
    expect(feedItemMatchesFilters(item, { from: "2026-01-15", to: "2026-01-15" })).toBe(true);
    expect(feedItemMatchesFilters(item, { to: "2026-01-14" })).toBe(false);
    expect(feedItemMatchesFilters(item, { from: "2026-01-16" })).toBe(false);
  });
});

describe("mergeRealtimeFeedItem", () => {
  const existing = createFeedItem({ id: "item-1" });

  it("inserts a matching row at the top and dedupes by id", () => {
    const incoming = createFeedItem({
      id: "item-2",
      title: "Newer paper",
      published_at: "2026-09-27T12:00:00.000Z",
    });
    const first = mergeRealtimeFeedItem([existing], {
      eventType: "INSERT",
      new: incoming,
      old: null,
    }, { type: "all", status: "new", userId: "user-1" });
    expect(first.items.map((item) => item.id)).toEqual(["item-2", "item-1"]);

    const duped = mergeRealtimeFeedItem(first.items, {
      eventType: "INSERT",
      new: { ...incoming, title: "Newer paper (retry)" },
      old: null,
    }, { type: "all", status: "new", userId: "user-1" });
    expect(duped.items).toHaveLength(2);
    expect(duped.items[0]?.title).toBe("Newer paper (retry)");
  });

  it("reads the list again when an event leaves out a large unchanged value", () => {
    const event: Partial<FeedItem> = { ...existing, pinned_at: "2026-09-27T12:00:00.000Z" };
    delete event.summary;
    const result = mergeRealtimeFeedItem([existing], {
      eventType: "UPDATE",
      new: event as FeedItem,
      old: null,
    }, { type: "all", status: "new", userId: "user-1" });
    expect(result).toEqual({ items: [existing], refetch: true });
  });

  it("ignores inserts that do not match the active filters", () => {
    const job = createFeedItem({ id: "job-1", type: "job", title: "Hiring" });
    const result = mergeRealtimeFeedItem([existing], {
      eventType: "INSERT",
      new: job,
      old: null,
    }, { type: "paper", status: "new", userId: "user-1" });
    expect(result.items).toEqual([existing]);
  });

  it("removes an updated row that no longer matches the status filter", () => {
    const result = mergeRealtimeFeedItem([existing], {
      eventType: "UPDATE",
      new: { ...existing, status: "archived" },
      old: { id: existing.id, type: existing.type, status: existing.status },
    }, { type: "all", status: "new", userId: "user-1" });
    expect(result.items).toEqual([]);
  });

  it("merges an insert inside the loaded window", () => {
    const tail = createFeedItem({
      id: "item-100",
      published_at: "2026-08-01T00:00:00.000Z",
      created_at: "2026-08-01T00:00:00.000Z",
    });
    const incoming = createFeedItem({
      id: "item-new",
      published_at: "2026-09-27T12:00:00.000Z",
    });
    const result = mergeRealtimeFeedItem([existing, tail], {
      eventType: "INSERT",
      new: incoming,
      old: null,
    }, {
      type: "all",
      status: "new",
      userId: "user-1",
      hasMore: true,
      windowTail: {
        published_at: tail.published_at ?? null,
        created_at: tail.created_at,
        id: tail.id,
      },
    });
    expect(result.items.map((item) => item.id)).toEqual([
      "item-new",
      "item-1",
      "item-100",
    ]);
    expect(result.items[result.items.length - 1]?.id).toBe("item-100");
  });

  it("does not append an insert below the window", () => {
    const tail = createFeedItem({
      id: "item-100",
      published_at: "2026-08-01T00:00:00.000Z",
      created_at: "2026-08-01T00:00:00.000Z",
    });
    const older = createFeedItem({
      id: "item-400",
      published_at: "2026-03-13T00:00:00.000Z",
      created_at: "2026-07-22T08:03:00.000Z",
    });
    const result = mergeRealtimeFeedItem([existing, tail], {
      eventType: "INSERT",
      new: older,
      old: null,
    }, {
      type: "all",
      status: "new",
      userId: "user-1",
      hasMore: true,
      windowTail: {
        published_at: tail.published_at ?? null,
        created_at: tail.created_at,
        id: tail.id,
      },
    });
    expect(result.items.map((item) => item.id)).toEqual(["item-1", "item-100"]);
    expect(result.items[result.items.length - 1]?.id).toBe("item-100");
  });

  it("does not append a NULL published_at insert below a dated window", () => {
    const tail = createFeedItem({
      id: "item-100",
      published_at: "2026-08-01T00:00:00.000Z",
    });
    const nullPublished = createFeedItem({
      id: "item-null",
      published_at: null,
      created_at: "2026-09-28T11:00:00.000Z",
    });
    const result = mergeRealtimeFeedItem([existing, tail], {
      eventType: "INSERT",
      new: nullPublished,
      old: null,
    }, {
      type: "all",
      status: "new",
      userId: "user-1",
      hasMore: true,
      windowTail: {
        published_at: tail.published_at ?? null,
        created_at: tail.created_at,
        id: tail.id,
      },
    });
    expect(result.items.map((item) => item.id)).toEqual(["item-1", "item-100"]);
  });

  it("does not splice an off-window UPDATE below the tail", () => {
    const tail = createFeedItem({
      id: "item-100",
      published_at: "2026-08-01T00:00:00.000Z",
    });
    const incoming = createFeedItem({
      id: "item-off",
      published_at: "2026-03-13T00:00:00.000Z",
      status: "new",
    });
    const result = mergeRealtimeFeedItem([existing, tail], {
      eventType: "UPDATE",
      new: incoming,
      old: { id: incoming.id, type: "paper", status: "triaged" },
    }, {
      type: "all",
      status: "new",
      userId: "user-1",
      hasMore: true,
      windowTail: {
        published_at: tail.published_at ?? null,
        created_at: tail.created_at,
        id: tail.id,
      },
    });
    expect(result.items.map((item) => item.id)).toEqual(["item-1", "item-100"]);
  });

  it("ignores an off-window UPDATE that leaves the filter", () => {
    const result = mergeRealtimeFeedItem([existing], {
      eventType: "UPDATE",
      new: { ...existing, id: "item-off", status: "triaged" },
      old: { id: "item-off", type: "paper", status: "new" },
    }, { type: "all", status: "new", userId: "user-1" });
    expect(result.items).toEqual([existing]);
  });

  it("ignores an off-window UPDATE that stays in the filter", () => {
    const offWindow = createFeedItem({
      id: "item-off",
      published_at: "2026-03-13T00:00:00.000Z",
      title: "Edited title",
    });
    const result = mergeRealtimeFeedItem([existing], {
      eventType: "UPDATE",
      new: offWindow,
      old: { id: offWindow.id, type: "paper", status: "new" },
    }, {
      type: "all",
      status: "new",
      userId: "user-1",
      hasMore: true,
      windowTail: {
        published_at: existing.published_at ?? null,
        created_at: existing.created_at,
        id: existing.id,
      },
    });
    expect(result.items).toEqual([existing]);
  });
});

describe("buildPromotePaperFields", () => {
  it("maps arXiv title, authors, id/URL, and abstract onto the promote body", () => {
    const fields = buildPromotePaperFields(
      createFeedItem({
        title: "Attention Is All You Need",
        summary: "We propose a new simple network architecture.",
      }),
    );
    expect(fields).toMatchObject({
      title: "Attention Is All You Need",
      authors: ["Ashish Vaswani", "Noam Shazeer"],
      abstract: "We propose a new simple network architecture.",
      source_url: "https://arxiv.org/abs/1706.03762",
    });
  });

  it("synthesizes an arXiv abs URL from external_id when url is missing", () => {
    const fields = buildPromotePaperFields(
      createFeedItem({
        url: null,
        payload: { authors: ["A. Author"] },
        external_id: "arxiv:2305.14552",
      }),
    );
    expect(fields.source_url).toBe("https://arxiv.org/abs/2305.14552");
  });

  it.each(["vendor:2501.54321:entry", "2501.54321", "https://publisher.example/articles/2501.54321"])(
    "does not synthesize a source URL from a generic ID: %s",
    (id) => {
      const fields = buildPromotePaperFields(createFeedItem({
        url: null, external_id: id, payload: { id },
      }));
      expect(fields).not.toHaveProperty("source_url");
    },
  );

  it.each(["2501.54321v3", "arXiv:2501.54321v3"])(
    "synthesizes a versioned source from the dedicated arXiv field: %s",
    (id) => {
      const fields = buildPromotePaperFields(createFeedItem({
        url: null, external_id: null, payload: { arxivId: id },
      }));
      expect(fields.source_url).toBe("https://arxiv.org/abs/2501.54321v3");
    },
  );

  it("sends an empty authors list when the arXiv item has none", () => {
    const fields = buildPromotePaperFields(
      createFeedItem({
        payload: { arxiv_id: "2609.31121" },
        url: "https://arxiv.org/abs/2609.31121",
      }),
    );
    expect(fields.authors).toEqual([]);
  });
});

describe("paperMatchesFeedItem", () => {
  it("matches an existing library paper by normalized arXiv id", () => {
    const item = createFeedItem();
    expect(
      paperMatchesFeedItem(
        { doi: null, source_url: "https://arxiv.org/pdf/1706.03762.pdf" },
        item,
      ),
    ).toBe(true);
  });

  it.each([
    "https://publisher.example/articles/2501.54321",
    "https://arxiv.org.publisher.example/abs/2501.54321",
    "https://arxiv.org/search?q=2501.54321",
  ])("does not use unrecognized URLs as arXiv IDs: %s", (url) => {
    const genuineUrl = "https://arxiv.org/abs/2501.54321";
    const lead = createFeedItem({ url, payload: {}, external_id: null });
    const arxivLead = createFeedItem({ url: genuineUrl, payload: {}, external_id: null });
    expect(paperMatchesFeedItem({ source_url: genuineUrl }, lead)).toBe(false);
    expect(paperMatchesFeedItem({ source_url: url }, arxivLead)).toBe(false);
    expect(paperMatchesFeedItem({ source_url: url }, lead)).toBe(true);
  });

  it.each([
    ["https://arxiv.org/abs/2501.54321v2", "https://arxiv.org/pdf/2501.54321v1.pdf"],
    ["https://arxiv.org/abs/hep-th/9207001v2", "https://export.arxiv.org/pdf/hep-th/9207001.pdf"],
  ])("matches genuine versioned arXiv abs/PDF URLs (%s)", (abs, pdf) => {
    const lead = createFeedItem({ url: abs, payload: {}, external_id: null });
    expect(paperMatchesFeedItem({ source_url: pdf }, lead)).toBe(true);
  });

  it("matches an existing library paper by DOI", () => {
    const item = createFeedItem({
      payload: { doi: "https://doi.org/10.1234/test" },
      url: "https://example.com/other",
    });
    expect(
      paperMatchesFeedItem(
        { doi: "10.1234/test", source_url: null },
        item,
      ),
    ).toBe(true);
  });
});

describe("useFeedItems missing-env path", () => {
  const fetchMock = vi.fn();

  beforeEach(async () => {
    await clearListCache();
    vi.stubEnv("VITE_SUPABASE_URL", "");
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
    mockSupabaseClient.auth.getSession.mockResolvedValue({
      data: { session: { access_token: "session-token" } },
      error: null,
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("promoteFeedItem fails closed without calling fetch when the URL is not configured", async () => {
    mockSupabaseClient.from.mockImplementation((table: string) =>
      table === "feed_items"
        ? createBuilder({ data: [createFeedItem()], count: 1 })
        : createBuilder({ data: [] }),
    );
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    try {
      const { result } = renderHook(() => useFeedItems("user-1", { type: "all", status: "new" }));
      await waitFor(() => expect(result.current.items).toHaveLength(1));

      let promoted: unknown = "unset";
      await act(async () => {
        promoted = await result.current.promoteFeedItem("item-1", "paper");
      });

      expect(promoted).toBeNull();
      expect(fetchMock).not.toHaveBeenCalled();
      await waitFor(() => {
        expect(result.current.error).toBe("Supabase URL is not configured.");
      });
    } finally {
      confirmSpy.mockRestore();
    }
  });
});

describe("useFeedItems paged inbox", () => {
  const fetchMock = vi.fn();
  const fromRows = vi.fn();
  let headCount: number | null = null;
  const headBuilders: ReturnType<typeof createBuilder>[] = [];

  beforeEach(async () => {
    await clearListCache();
    vi.stubEnv("VITE_SUPABASE_URL", "https://example.supabase.co");
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
    vi.mocked(toast.error).mockReset();
    vi.mocked(toast.success).mockReset();
    vi.mocked(toast.info).mockReset();
    mockSupabaseClient.auth.getSession.mockResolvedValue({
      data: { session: { access_token: "session-token" } },
      error: null,
    });
    mockSupabaseClient.channel.mockReset();
    mockSupabaseClient.channel.mockImplementation((_channelName: string) => ({
      on: vi.fn().mockReturnThis(),
      subscribe: vi.fn((callback?: (status: string) => void) => {
        if (typeof callback === "function") callback("SUBSCRIBED");
        return { unsubscribe: vi.fn() };
      }),
      unsubscribe: vi.fn(),
    }));
    fromRows.mockReset();
    headCount = null;
    headBuilders.length = 0;
    // Status counts are answered apart, so each test queues only list and write queries.
    mockSupabaseClient.from.mockReset();
    mockSupabaseClient.from.mockImplementation((table: string) => {
      let builder: ReturnType<typeof createBuilder> | undefined;
      const rows = () => (builder ??= fromRows(table) as ReturnType<typeof createBuilder>);
      return {
        select: (columns?: string, options?: { head?: boolean }) => {
          if (!options?.head) return rows().select(columns, options);
          const head = createBuilder({ count: headCount });
          headBuilders.push(head);
          return head;
        },
        update: (patch: unknown) => rows().update(patch),
      };
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("loads one server-filtered page with its exact count and opens one subscription", async () => {
    const listBuilder = createBuilder({
      data: [createFeedItem({ type: "job" })],
      count: 859,
    });
    fromRows.mockReturnValue(listBuilder);

    const { result, unmount } = renderHook(() =>
      useFeedItems("user-1", {
        type: "job",
        status: "new",
      }),
    );

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(result.current.totalCount).toBe(859);
    expect(listBuilder.select).toHaveBeenCalledWith("*", { count: "exact" });
    expect(listBuilder.eq).toHaveBeenCalledWith("type", "job");
    expect(listBuilder.eq).toHaveBeenCalledWith("status", "new");
    expect(mockSupabaseClient.from).toHaveBeenCalledTimes(1);
    expect(mockSupabaseClient.channel).toHaveBeenCalledTimes(1);
    const subscription = mockSupabaseClient.channel.mock.results[0]?.value.subscribe.mock.results[0]?.value;
    unmount();
    expect(subscription?.unsubscribe).toHaveBeenCalledTimes(1);
  });

  it("loadOlder pages with a keyset cursor instead of replacing the first page", async () => {
    const firstPage = createFeedItem({ id: "item-1" });
    const older = createFeedItem({
      id: "item-2",
      published_at: "2026-01-01T00:00:00.000Z",
    });
    fromRows
      .mockReturnValueOnce(createBuilder({ data: [firstPage], count: 2 }))
      .mockReturnValueOnce(createBuilder({ data: [older] }));

    const { result } = renderHook(() =>
      useFeedItems("user-1", { type: "all", status: "new" }),
    );

    await waitFor(() => {
      expect(result.current.items).toHaveLength(1);
    });

    await act(async () => {
      await result.current.loadOlderFeedItems();
    });

    await waitFor(() => {
      expect(result.current.items.map((item) => item.id)).toEqual([
        "item-1",
        "item-2",
      ]);
    });
  });

  it("confirms the exact archive count, writes once, and keeps the list intact on error", async () => {
    const item = createFeedItem();
    const builders: ReturnType<typeof createBuilder>[] = [];
    fromRows.mockImplementation(() => {
      const next = builders.length === 0
        ? createBuilder({ data: [item], count: 3 })
        : builders.length === 1
        ? createBuilder({ data: [], count: 3 })
        : createBuilder({ data: null, error: { message: "archive failed" } });
      builders.push(next);
      return next;
    });
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);

    const { result } = renderHook(() =>
      useFeedItems("user-1", { type: "all", status: "new" }),
    );

    await waitFor(() => {
      expect(result.current.totalCount).toBe(3);
    });

    let archived = true;
    await act(async () => {
      archived = await result.current.archiveMatchingFeedItems();
    });

    expect(confirmSpy).toHaveBeenCalledWith(
      expect.stringContaining("3"),
    );
    expect(archived).toBe(false);
    expect(result.current.items).toEqual([item]);
    expect(result.current.totalCount).toBe(3);
    expect(result.current.error).toMatch(/archive failed|Feed update failed/i);
    expect(toast.error).toHaveBeenCalled();
    const updateBuilder = builders.find((builder) =>
      builder.calls.some((call) => call[0] === "update"),
    );
    expect(updateBuilder?.update).toHaveBeenCalledTimes(1);
    confirmSpy.mockRestore();
  });

  it("counts, pages and archives only the selected source", async () => {
    const item = createFeedItem({ source_id: "source-a" });
    const builders: ReturnType<typeof createBuilder>[] = [];
    fromRows.mockImplementation(() => {
      const next = builders.length === 0
        ? createBuilder({ data: [item], count: 1 })
        : createBuilder({ data: [{ id: item.id }], count: 1 });
      builders.push(next);
      return next;
    });
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    try {
      const { result } = renderHook(() =>
        useFeedItems("user-1", { type: "all", status: "new", source: "source-a" }),
      );
      await waitFor(() => expect(result.current.items).toHaveLength(1));
      await act(async () => { await result.current.archiveMatchingFeedItems(); });
      const touched = builders.filter((builder) =>
        builder.calls.some((call) => call[0] === "eq" && call[1] === "user_id"));
      expect(touched.length).toBeGreaterThanOrEqual(3);
      for (const builder of touched) {
        expect(builder.calls).toContainEqual(["eq", "source_id", "source-a"]);
      }
    } finally {
      confirmSpy.mockRestore();
    }
  });

  it("promoteFeedItem posts arXiv fields and ignores a second in-flight click", async () => {
    const item = createFeedItem({
      title: "Attention Is All You Need",
    });
    fromRows.mockImplementation((table?: string) =>
      table === "papers"
        ? createBuilder({ data: [] })
        : createBuilder({ data: [item], count: 1 }),
    );
    let resolvePromote: ((value: unknown) => void) | undefined;
    fetchMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvePromote = resolve;
        }),
    );
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);

    const { result } = renderHook(() =>
      useFeedItems("user-1", { type: "all", status: "new" }),
    );
    await waitFor(() => {
      expect(result.current.items).toHaveLength(1);
    });

    let first: Promise<unknown> | undefined;
    let second: Promise<unknown> | undefined;
    await act(async () => {
      first = result.current.promoteFeedItem("item-1", "paper");
      second = result.current.promoteFeedItem("item-1", "paper");
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(confirmSpy).toHaveBeenCalledWith(
      'Promote "Attention Is All You Need" to paper? This creates a new paper.',
    );
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toMatchObject({
      target: "paper",
      title: "Attention Is All You Need",
      authors: ["Ashish Vaswani", "Noam Shazeer"],
      source_url: "https://arxiv.org/abs/1706.03762",
    });

    resolvePromote?.({
      ok: true,
      json: async () => ({
        target: "paper",
        entity: { id: "paper-1" },
        item: { ...item, status: "promoted" },
      }),
    });
    await act(async () => {
      await first;
      await second;
    });
    confirmSpy.mockRestore();
  });

  it("previews with the lead's previous destination and promotes edited fields without a prompt", async () => {
    const item = createFeedItem({
      type: "custom",
      url: "https://example.org/post",
      payload: { promotion: { target: "task", entity_id: "task-old", promoted_at: "2026-12-01T00:00:00Z" } },
    });
    // The lookup of the earlier destination resolves through maybeSingle().
    fromRows.mockImplementation((table?: string) => {
      const builder = createBuilder({ data: [item], count: 1 }) as Record<string, unknown>;
      builder.maybeSingle = vi.fn(async () => ({
        data: table === "tasks" ? { id: "task-old", title: "Earlier task" } : null,
        error: null,
      }));
      return builder;
    });
    fetchMock.mockResolvedValue({
      ok: true,
      status: 201,
      json: async () => ({
        target: "task",
        entity: { id: "task-new" },
        item: { ...item, status: "promoted" },
      }),
    });
    const confirmSpy = vi.spyOn(window, "confirm");
    try {
      const { result } = renderHook(() => useFeedItems("user-1", { type: "all", status: "new" }));
      await waitFor(() => expect(result.current.items).toHaveLength(1));

      let preview: Awaited<ReturnType<typeof result.current.previewFeedPromotion>> = null;
      await act(async () => { preview = await result.current.previewFeedPromotion("item-1", "task"); });
      expect(preview).toMatchObject({
        target: "task",
        reusable: { id: "task-old", title: "Earlier task", reason: "previous" },
      });
      // A different destination type never offers the earlier task.
      await act(async () => { preview = await result.current.previewFeedPromotion("item-1", "note"); });
      expect(preview).toMatchObject({ reusable: null });
      expect(fetchMock).not.toHaveBeenCalled();

      await act(async () => {
        await result.current.promoteFeedItem("item-1", "task", {
          confirmed: true,
          fields: { title: "Edited task title", priority: "high" },
        });
      });
      expect(confirmSpy).not.toHaveBeenCalled();
      const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(JSON.parse(String(init.body))).toEqual({
        target: "task",
        title: "Edited task title",
        priority: "high",
      });
    } finally {
      confirmSpy.mockRestore();
    }
  });

  it("reuses an existing destination by linking the lead without calling the create API", async () => {
    const item = createFeedItem({
      type: "custom",
      payload: { promotion: { target: "note", entity_id: "note-1" } },
    });
    const writes: Array<Record<string, unknown>> = [];
    fromRows.mockImplementation(() => {
      const builder = createBuilder({ data: [item], count: 1 });
      const update = builder.update as ReturnType<typeof vi.fn>;
      update.mockImplementation((patch: Record<string, unknown>) => {
        writes.push(patch);
        return builder;
      });
      builder.single = vi.fn(async () => ({
        data: { ...item, status: "promoted", payload: (writes[0] as { payload: unknown }).payload },
        error: null,
      }));
      return builder;
    });
    const { result } = renderHook(() => useFeedItems("user-1", { type: "all", status: "new" }));
    await waitFor(() => expect(result.current.items).toHaveLength(1));

    let promoted: Awaited<ReturnType<typeof result.current.promoteFeedItem>> = null;
    await act(async () => {
      promoted = await result.current.promoteFeedItem("item-1", "note", {
        confirmed: true,
        reuseEntityId: "note-1",
      });
    });
    expect(promoted).toMatchObject({ target: "note", entity: { id: "note-1" } });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({
      status: "promoted",
      payload: { promotion: { target: "note", entity_id: "note-1" } },
    });
  });

  it("pins Load older to the last server page after an off-window realtime insert", async () => {
    const newest = createFeedItem({
      id: "item-1",
      published_at: "2026-09-20T12:00:00.000Z",
    });
    const older = createFeedItem({
      id: "item-2",
      published_at: "2026-01-01T00:00:00.000Z",
    });
    const belowWindow = createFeedItem({
      id: "item-400",
      published_at: "2026-03-13T00:00:00.000Z",
    });
    const listBuilders: ReturnType<typeof createBuilder>[] = [];
    fromRows.mockImplementation(() => {
      const next = createBuilder({
        data: listBuilders.length === 0
          ? [newest]
          : listBuilders.length === 1
          ? []
          : [older],
        count: listBuilders.length === 0 ? 3 : listBuilders.length === 1 ? 4 : null,
      });
      listBuilders.push(next);
      return next;
    });
    let inboxHandler:
      | ((payload: {
          eventType: string;
          new: FeedItem | null;
          old: { id?: unknown } | null;
        }) => void)
      | undefined;
    mockSupabaseClient.channel.mockImplementation(() => {
      const channel = {
        on: vi.fn((
          _event: string,
          _config: unknown,
          callback: typeof inboxHandler,
        ) => {
          inboxHandler = callback;
          return channel;
        }),
        subscribe: vi.fn((cb?: (status: string) => void) => {
          cb?.("SUBSCRIBED");
          return channel;
        }),
        unsubscribe: vi.fn(),
      };
      return channel;
    });

    headCount = 3;

    const { result } = renderHook(() =>
      useFeedItems("user-1", { type: "all", status: "new" }),
    );
    await waitFor(() => {
      expect(result.current.items).toHaveLength(1);
      expect(result.current.totalCount).toBe(3);
    });

    headCount = 4;
    act(() => {
      inboxHandler?.({
        eventType: "INSERT",
        new: belowWindow,
        old: null,
      });
    });

    expect(result.current.items.map((item) => item.id)).toEqual(["item-1"]);
    await waitFor(() => expect(result.current.totalCount).toBe(4));

    await act(async () => {
      await result.current.loadOlderFeedItems();
    });

    // The list filters also use or(), so pick the keyset clause by its tiebreak.
    const keyset = listBuilders
      .flatMap((builder) => builder.calls)
      .map((call) => String(call[1]))
      .find((filter) => filter.includes("id.lt."));
    expect(keyset).toContain("item-1");
    expect(keyset).not.toContain("item-400");
    expect(result.current.totalCount).toBe(4);
  });

  it("does not replace the server total with the loaded length when a page is empty", async () => {
    const newest = createFeedItem({ id: "item-1" });
    let listCalls = 0;
    fromRows.mockImplementation(() => {
      listCalls += 1;
      if (listCalls === 1) return createBuilder({ data: [newest], count: 851 });
      return createBuilder({ data: [] });
    });

    const { result } = renderHook(() =>
      useFeedItems("user-1", { type: "all", status: "new" }),
    );
    await waitFor(() => {
      expect(result.current.totalCount).toBe(851);
    });

    await act(async () => {
      await result.current.loadOlderFeedItems();
    });

    expect(result.current.items).toHaveLength(1);
    expect(result.current.totalCount).toBe(851);
  });

  it("toasts a Load older failure and keeps the loaded page", async () => {
    const newest = createFeedItem({ id: "item-1" });
    const older = createFeedItem({ id: "item-2", published_at: null });
    const failingPage = createBuilder({ error: { message: "Connection lost" } });
    const retryPage = createBuilder({ data: [older] });
    fromRows
      .mockReturnValueOnce(createBuilder({ data: [newest], count: 2 }))
      .mockReturnValueOnce(failingPage)
      .mockReturnValueOnce(retryPage);

    const { result } = renderHook(() =>
      useFeedItems("user-1", { type: "all", status: "new" }),
    );
    await waitFor(() => {
      expect(result.current.items).toHaveLength(1);
    });

    await act(async () => {
      await result.current.loadOlderFeedItems();
    });

    expect(result.current.items).toEqual([newest]);
    expect(result.current.error).toBe("Connection lost");
    expect(toast.error).toHaveBeenCalled();
    await act(async () => { await result.current.retryFeedItems(); });
    expect(retryPage.or).toHaveBeenCalledWith(failingPage.or.mock.calls[0]?.[0]);
    expect(result.current.error).toBeNull();
    expect(result.current.items.map(({ id }) => id)).toEqual(["item-1", "item-2"]);
    expect(result.current.hasMore).toBe(false);
  });

  it("scopes bulk archive to the date range and toasts the actual updated row count", async () => {
    const builders: ReturnType<typeof createBuilder>[] = [];
    fromRows.mockImplementation(() => {
      const next = builders.length === 0
        ? createBuilder({ data: [createFeedItem()], count: 1 })
        : builders.length === 1
        ? createBuilder({ data: [], count: 3 })
        : builders.length === 2
        ? createBuilder({ data: [{ id: "a" }, { id: "b" }] })
        : createBuilder({ data: [], count: 0 });
      builders.push(next);
      return next;
    });
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);

    const { result } = renderHook(() =>
      useFeedItems("user-1", { type: "all", status: "new", to: "2026-09-30" }),
    );
    await waitFor(() => expect(result.current.totalCount).toBe(1));
    await act(async () => { await result.current.archiveMatchingFeedItems(); });

    const dateFilters = builders.map((builder) =>
      builder.calls.find((call) => call[0] === "or" && String(call[1]).includes("published_at.lt."))?.[1]);
    expect(dateFilters[0]).toBeDefined();
    // Preview and write; the recount of pinned leads sits between them.
    expect([dateFilters[1], dateFilters.filter(Boolean).at(-1)]).toEqual([dateFilters[0], dateFilters[0]]);
    expect(toast.success).toHaveBeenCalledWith(
      expect.stringMatching(/2 feed items archived/i),
    );
    confirmSpy.mockRestore();
  });

  it("refuses to archive a backwards date range before any request", async () => {
    fromRows.mockImplementation(() => createBuilder({ data: [createFeedItem()], count: 1 }));
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    const { result } = renderHook(() =>
      useFeedItems("user-1", { status: "new", from: "2026-02-01", to: "2026-01-01" }),
    );
    await waitFor(() => expect(result.current.loaded).toBe(true));
    const callsBefore = fromRows.mock.calls.length;

    let archived = true;
    await act(async () => { archived = await result.current.archiveMatchingFeedItems(); });

    expect(archived).toBe(false);
    expect(fromRows.mock.calls.length).toBe(callsBefore);
    expect(confirmSpy).not.toHaveBeenCalled();
    confirmSpy.mockRestore();
  });

  it("lists and offers nothing new on a database without the triage columns", async () => {
    const builders: ReturnType<typeof createBuilder>[] = [];
    fromRows.mockImplementation(() => {
      const next = builders.length === 0
        ? createBuilder({ error: { code: "42703", message: "column feed_items.snoozed_until does not exist" } })
        : createBuilder({ data: [createFeedItem()], count: 1 });
      builders.push(next);
      return next;
    });

    const { result } = renderHook(() => useFeedItems("user-1", { status: "new" }));
    await waitFor(() => expect(result.current.loaded).toBe(true));

    expect(result.current.error).toBeNull();
    expect(result.current.items).toHaveLength(1);
    expect(result.current.triage).toBe(false);
    expect(JSON.stringify(builders[1].calls)).not.toContain("snoozed_until");
  });

  it("counts every status under the other filters", async () => {
    headCount = 4;
    fromRows.mockImplementation(() => createBuilder({ data: [createFeedItem()], count: 1 }));
    const { result } = renderHook(() => useFeedItems("user-1", { type: "paper", status: "new" }));
    await waitFor(() => expect(result.current.counts).toEqual({ new: 4, triaged: 4, promoted: 4, archived: 4 }));
    expect(result.current.totalCount).toBe(4);
    expect(headBuilders.map((builder) => builder.calls.filter((call) => call[0] === "eq" && call[1] === "status").length)).toEqual([1, 1, 1, 1]);
    for (const builder of headBuilders) expect(builder.eq).toHaveBeenCalledWith("type", "paper");
  });

  it("offers Undo that returns an archived lead to the status it had", async () => {
    const item = createFeedItem({ status: "triaged" });
    const undo = createBuilder({ data: item });
    fromRows
      .mockReturnValueOnce(createBuilder({ data: [item], count: 1 }))
      .mockReturnValueOnce(createBuilder({ data: { ...item, status: "archived" } }))
      .mockReturnValueOnce(undo);
    const { result } = renderHook(() => useFeedItems("user-1", { status: "triaged" }));
    await waitFor(() => expect(result.current.items).toHaveLength(1));
    await act(async () => { await result.current.archiveFeedItem(item.id); });
    expect(result.current.items).toEqual([]);

    const action = vi.mocked(toast.success).mock.calls[0]?.[1]?.action;
    if (!action || !("onClick" in action)) throw new Error("Expected an archive Undo action");
    await act(async () => { action.onClick({} as never); });

    expect(undo.update).toHaveBeenCalledWith({ status: "triaged" });
    expect(undo.eq).toHaveBeenCalledWith("status", "archived");
    expect(result.current.items).toEqual([item]);
    expect(toast.success).toHaveBeenLastCalledWith("Feed item restored to Triaged");
  });

  it("describes an all-age archive in the confirmation", async () => {
    const builders: ReturnType<typeof createBuilder>[] = [];
    fromRows.mockImplementation(() => {
      const next = builders.length === 0
        ? createBuilder({ data: [createFeedItem()], count: 2 })
        : createBuilder({ data: [{ id: "a" }, { id: "b" }], count: 2 });
      builders.push(next);
      return next;
    });
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(false);
    const { result } = renderHook(() => useFeedItems("user-1", { type: "all", status: "new" }));
    await waitFor(() => expect(result.current.totalCount).toBe(2));
    await act(async () => { await result.current.archiveMatchingFeedItems(); });
    expect(confirmSpy).toHaveBeenCalledWith(
      "Archive 2 matching feed items?\nScope: any type, status new, any source, of any date.\nExamples:\n• Untitled lead\n• Untitled lead",
    );
    confirmSpy.mockRestore();
  });

  it("names the typed and dated scope, the count and examples, and writes nothing on cancel", async () => {
    const builders: ReturnType<typeof createBuilder>[] = [];
    fromRows.mockImplementation(() => {
      const next = builders.length === 0
        ? createBuilder({ data: [createFeedItem()], count: 1 })
        : builders.length === 1
          ? createBuilder({ data: [{ title: "Lead A" }, { title: "Lead B" }], count: 5 })
          : createBuilder({ data: [] });
      builders.push(next);
      return next;
    });
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(false);
    const { result } = renderHook(() =>
      useFeedItems("user-1", { type: "paper", status: "new", source: "source-a", q: "lead", from: "2026-01-01" }),
    );
    await waitFor(() => expect(result.current.totalCount).toBe(1));

    let archived = true;
    await act(async () => { archived = await result.current.archiveMatchingFeedItems(); });

    expect(archived).toBe(false);
    expect(confirmSpy).toHaveBeenCalledWith(
      "Archive 5 matching feed items?\nScope: type paper, status new, the selected source, dated 2026-01-01 or later, title or summary containing “lead”.\nExamples:\n• Lead A\n• Lead B\n…and 3 more.",
    );
    expect(builders.some((builder) => builder.calls.some((call) => call[0] === "update"))).toBe(false);
    confirmSpy.mockRestore();
  });

  it("applies the same predicate to the preview and the archive write", async () => {
    const builders: ReturnType<typeof createBuilder>[] = [];
    fromRows.mockImplementation(() => {
      const next = builders.length === 0
        ? createBuilder({ data: [createFeedItem()], count: 2 })
        : builders.length === 1
          ? createBuilder({ data: [{ title: "Lead A" }], count: 2 })
          : createBuilder({ data: [{ id: "a" }, { id: "b" }] });
      builders.push(next);
      return next;
    });
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    const { result } = renderHook(() =>
      useFeedItems("user-1", { type: "news", status: "triaged", source: "unattributed" }),
    );
    await waitFor(() => expect(result.current.totalCount).toBe(2));

    await act(async () => { await result.current.archiveMatchingFeedItems(); });

    const predicate = (builder: ReturnType<typeof createBuilder>) =>
      builder.calls.filter((call) => call[0] !== "select" && call[0] !== "update" && call[0] !== "order" && call[0] !== "limit");
    expect(predicate(builders[1]).length).toBeGreaterThan(0);
    expect(predicate(builders[2])).toEqual(predicate(builders[1]));
    expect(builders[2].calls.find((call) => call[0] === "update")?.[1]).toEqual({ status: "archived" });
    confirmSpy.mockRestore();
  });

  it("restoreFeedItem moves an archived lead back to new", async () => {
    const archived = createFeedItem({ id: "item-1", status: "archived" });
    const restored = { ...archived, status: "new" as const };
    const builders: ReturnType<typeof createBuilder>[] = [];
    fromRows.mockImplementation(() => {
      const next = builders.length === 0
        ? createBuilder({ data: [archived], count: 1 })
        : createBuilder({ data: restored });
      builders.push(next);
      return next;
    });
    const { result } = renderHook(() => useFeedItems("user-1", { type: "all", status: "archived" }));
    await waitFor(() => expect(result.current.items).toHaveLength(1));
    let ok = false;
    await act(async () => { ok = await result.current.restoreFeedItem("item-1"); });
    expect(ok).toBe(true);
    expect(builders[1].calls.find((call) => call[0] === "update")?.[1]).toEqual({ status: "new" });
    expect(toast.success).toHaveBeenCalledWith("Feed item restored to New");
  });

  it("toasts and rolls back when archiveMatchingFeedItems throws", async () => {
    const item = createFeedItem();
    fromRows.mockImplementation(() => {
      const builder = createBuilder({ data: [item], count: 1 });
      builder.select = vi.fn(() => {
        throw new Error("n.or is not a function");
      });
      return builder;
    });

    const { result } = renderHook(() =>
      useFeedItems("user-1", { type: "all", status: "new" }),
    );

    let archived = true;
    await act(async () => {
      archived = await result.current.archiveMatchingFeedItems(7);
    });

    expect(archived).toBe(false);
    expect(toast.error).toHaveBeenCalled();
    expect(result.current.error).toMatch(/n\.or is not a function/i);
  });

  it("reuses an existing paper by arXiv id instead of inserting a duplicate", async () => {
    const item = createFeedItem();
    const existingPaper = {
      id: "paper-existing",
      doi: null,
      source_url: "https://arxiv.org/abs/1706.03762",
      title: "Attention Is All You Need",
      authors: ["Ashish Vaswani"],
    };
    const promotedItem = {
      ...item,
      status: "promoted" as const,
      payload: {
        ...item.payload,
        promotion: { target: "paper", entity_id: "paper-existing" },
      },
    };
    let feedCalls = 0;
    fromRows.mockImplementation((table?: string) => {
      if (table === "papers") {
        return createBuilder({ data: [existingPaper] });
      }
      feedCalls += 1;
      if (feedCalls === 1) return createBuilder({ data: [item], count: 1 });
      return createBuilder({ data: promotedItem });
    });
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);

    const { result } = renderHook(() =>
      useFeedItems("user-1", { type: "all", status: "new" }),
    );
    await waitFor(() => {
      expect(result.current.items).toHaveLength(1);
    });

    let promoted: unknown = "unset";
    await act(async () => {
      promoted = await result.current.promoteFeedItem("item-1", "paper");
    });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(confirmSpy).toHaveBeenCalledWith(
      'Link "Seed item" to the existing paper "Attention Is All You Need"?',
    );
    expect(promoted).toMatchObject({
      target: "paper",
      entity: expect.objectContaining({ id: "paper-existing" }),
    });
    confirmSpy.mockRestore();
  });

  it.each([null, "10.9999/conflict"] as const)(
    "links the later exact DOI instead of a first-page URL match with DOI %s",
    async (firstDoi) => {
      const item = createFeedItem({
        url: "https://example.org/article",
        payload: { authors: ["A. Author"], doi: "10.1234/later.page" },
        external_id: "doi:10.1234/later.page",
      });
      const firstPage = Array.from({ length: 500 }, (_, index) => ({
        id: `paper-${String(index).padStart(3, "0")}`,
        doi: index === 0 ? firstDoi : `10.9999/other.${index}`,
        source_url: index === 0 ? item.url : null,
        title: `Other ${index}`,
        authors: [],
      }));
      const laterMatch = {
        id: "paper-900",
        doi: "https://doi.org/10.1234/LATER.PAGE",
        source_url: null,
        title: "Stored Later Paper",
        authors: ["A. Author"],
      };
      const paperBuilders: ReturnType<typeof createBuilder>[] = [];
      const promotedItem = {
        ...item,
        status: "promoted" as const,
        payload: { ...item.payload, promotion: { target: "paper", entity_id: "paper-900" } },
      };
      const linkWrite = createBuilder({ data: promotedItem });
      const undoWrite = createBuilder({ data: item });
      let feedCalls = 0;
      fromRows.mockImplementation((table?: string) => {
        if (table === "papers") {
          const page = paperBuilders.length === 0 ? firstPage : [laterMatch];
          const builder = createBuilder({ data: page });
          paperBuilders.push(builder);
          return builder;
        }
        feedCalls += 1;
        if (feedCalls === 1) return createBuilder({ data: [item], count: 1 });
        if (feedCalls === 2) return linkWrite;
        if (feedCalls === 3) return undoWrite;
        return createBuilder({ data: [], count: 0 });
      });
      const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);

      const { result } = renderHook(() =>
        useFeedItems("user-1", { type: "all", status: "new" }),
      );
      await waitFor(() => {
        expect(result.current.items).toHaveLength(1);
      });

      let promoted: unknown = "unset";
      await act(async () => {
        promoted = await result.current.promoteFeedItem("item-1", "paper");
      });

      expect(paperBuilders).toHaveLength(2);
      expect(paperBuilders[0].calls).not.toContainEqual(["gt", "id", expect.anything()]);
      expect(paperBuilders[1].calls).toContainEqual(["gt", "id", "paper-499"]);
      expect(paperBuilders[1].calls).toContainEqual(["eq", "user_id", "user-1"]);
      expect(confirmSpy).toHaveBeenCalledWith(
        'Link "Seed item" to the existing paper "Stored Later Paper"?',
      );
      expect(fetchMock).not.toHaveBeenCalled();
      expect(promoted).toMatchObject({
        target: "paper",
        entity: expect.objectContaining({ id: "paper-900" }),
      });
      expect(linkWrite.update).toHaveBeenCalledWith(expect.objectContaining({
        status: "promoted",
        payload: expect.objectContaining({
          promotion: expect.objectContaining({ entity_id: "paper-900" }),
        }),
      }));
      const undo = vi.mocked(toast.success).mock.calls[0]?.[1]?.action;
      if (!undo || !("onClick" in undo)) throw new Error("Expected a promotion Undo action");
      await act(async () => { undo.onClick({} as never); });
      expect(undoWrite.update).toHaveBeenCalledWith({ status: "new" });
      for (const paperRead of paperBuilders) {
        expect(paperRead.update).not.toHaveBeenCalled();
        expect(paperRead.calls.map(([method]) => method).sort()).toEqual(
          expect.arrayContaining(["select", "eq", "order", "limit"]),
        );
      }
      confirmSpy.mockRestore();
    },
  );

  it.each([
    { name: "conflicting DOI", leadDoi: "10.1234/match", savedDoi: "10.9999/other", failed: false, reads: 2, mode: "create" },
    { name: "missing saved DOI", leadDoi: "10.1234/match", savedDoi: null, failed: false, reads: 2, mode: "link" },
    { name: "missing lead DOI", leadDoi: null, savedDoi: "10.1234/match", failed: false, reads: 1, mode: "link" },
    { name: "failed later read", leadDoi: "10.1234/match", savedDoi: null, failed: true, reads: 2, mode: "error" },
  ])("handles the URL fallback with $name", async ({ leadDoi, savedDoi, failed, reads, mode }) => {
    const item = createFeedItem({
      url: "https://example.org/article",
      external_id: "feed-id",
      payload: { doi: leadDoi },
    });
    const saved = { id: "paper-1", title: "Saved paper", doi: savedDoi, source_url: item.url, authors: [] };
    const promoted = { ...item, status: "promoted", payload: {
      ...item.payload, promotion: { target: "paper", entity_id: saved.id },
    } };
    const linkWrite = createBuilder({ data: promoted });
    let paperReads = 0;
    let feedReads = 0;
    fromRows.mockImplementation((table?: string) => {
      if (table === "papers") {
        paperReads++;
        if (paperReads === 1) return createBuilder({ data: [saved] });
        return createBuilder(failed ? { error: { message: "page unavailable" } } : { data: [] });
      }
      return feedReads++ === 0 ? createBuilder({ data: [item], count: 1 }) : linkWrite;
    });
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(mode === "link");
    try {
      const { result } = renderHook(() => useFeedItems("user-1", { type: "all", status: "new" }));
      await waitFor(() => expect(result.current.items).toHaveLength(1));
      let outcome: unknown;
      await act(async () => { outcome = await result.current.promoteFeedItem(item.id, "paper"); });
      expect(paperReads).toBe(reads);
      expect(fetchMock).not.toHaveBeenCalled();
      const prompts = {
        link: [['Link "Seed item" to the existing paper "Saved paper"?']],
        create: [['Promote "Seed item" to paper? This creates a new paper.']],
        error: [],
      };
      expect(confirmSpy.mock.calls).toEqual(prompts[mode as keyof typeof prompts]);
      const linkedOutcome = expect.objectContaining({
        entity: expect.objectContaining({ id: saved.id }),
      });
      expect(outcome).toEqual(mode === "link" ? linkedOutcome : null);
      expect(linkWrite.update).toHaveBeenCalledTimes(mode === "link" ? 1 : 0);
      expect(toast.error).toHaveBeenCalledTimes(mode === "error" ? 1 : 0);
    } finally {
      confirmSpy.mockRestore();
    }
  });

  it("links the exact publisher record after an unrelated arXiv paper on an earlier page", async () => {
    const url = "https://publisher.example/articles/2501.54321";
    const lead = createFeedItem({ url, payload: {}, external_id: null });
    const publisher = { id: "paper-2", title: "Publisher paper", source_url: url, authors: [] };
    const picked = { ...lead, status: "promoted", payload: { promotion: { entity_id: publisher.id } } };
    const link = createBuilder({ data: picked });
    let paperReads = 0;
    let feedReads = 0;
    fromRows.mockImplementation((table?: string) => {
      if (table === "papers") {
        return createBuilder({ data: ++paperReads === 1 ? [{
          id: "paper-1", title: "Unrelated preprint", authors: [],
          source_url: "https://arxiv.org/abs/2501.54321",
        }] : [publisher] });
      }
      return feedReads++ === 0 ? createBuilder({ data: [lead], count: 1 }) : link;
    });
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    try {
      const { result } = renderHook(() => useFeedItems("user-1", { type: "all", status: "new" }));
      await waitFor(() => expect(result.current.items).toHaveLength(1));
      await act(async () => { await result.current.promoteFeedItem(lead.id, "paper"); });
      expect(confirm).toHaveBeenCalledWith('Link "Seed item" to the existing paper "Publisher paper"?');
      expect(link.update).toHaveBeenCalledWith(expect.objectContaining({
        payload: expect.objectContaining({ promotion: expect.objectContaining({ entity_id: publisher.id }) }),
      }));
      expect(paperReads).toBe(2);
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      confirm.mockRestore();
    }
  });

  it("creates a URL-less generic lead without inventing a source URL", async () => {
    const externalId = "vendor:2501.54321:entry";
    const item = createFeedItem({ url: null, external_id: externalId, payload: { id: externalId } });
    fromRows.mockImplementation((table?: string) =>
      table === "papers" ? createBuilder({ data: [] }) : createBuilder({ data: [item], count: 1 }),
    );
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ target: "paper", entity: { id: "created-paper" }, item: { ...item, status: "promoted" } }),
    });
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    try {
      const { result } = renderHook(() => useFeedItems("user-1", { type: "all", status: "new" }));
      await waitFor(() => expect(result.current.items).toHaveLength(1));
      await act(async () => { await result.current.promoteFeedItem(item.id, "paper"); });
      expect(confirm).toHaveBeenCalledWith('Promote "Seed item" to paper? This creates a new paper.');
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const body = JSON.parse(fetchMock.mock.calls[0][1].body);
      expect(body).toMatchObject({ target: "paper", title: "Seed item" });
      expect(body).not.toHaveProperty("source_url");
    } finally {
      confirm.mockRestore();
    }
  });

  it("does not confirm or create a paper when the existing-paper lookup fails", async () => {
    const item = createFeedItem();
    fromRows.mockImplementation((table?: string) =>
      table === "papers"
        ? createBuilder({ error: { message: "lookup failed" } })
        : createBuilder({ data: [item], count: 1 }),
    );
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);

    const { result } = renderHook(() =>
      useFeedItems("user-1", { type: "all", status: "new" }),
    );
    await waitFor(() => {
      expect(result.current.items).toHaveLength(1);
    });

    let promoted: unknown = "unset";
    await act(async () => {
      promoted = await result.current.promoteFeedItem("item-1", "paper");
    });

    expect(promoted).toBeNull();
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalled();
    confirmSpy.mockRestore();
  });

  it("ignores a stale filter response after a quicker later request", async () => {
    const newItem = createFeedItem({ id: "new-1", status: "new" });
    const jobItem = createFeedItem({
      id: "job-1",
      type: "job",
      title: "Hiring",
    });
    let resolveNewList: ((value: unknown) => void) | undefined;
    const newListPromise = new Promise((resolve) => {
      resolveNewList = resolve;
    });
    let listCalls = 0;
    fromRows.mockImplementation(() => {
      listCalls += 1;
      if (listCalls === 1) {
        const builder = createBuilder({ data: [newItem] });
        builder.then = (onFulfilled?: (value: unknown) => unknown) =>
          newListPromise.then(onFulfilled);
        return builder;
      }
      if (listCalls === 2) {
        return createBuilder({ data: [jobItem], count: 1 });
      }
      return createBuilder({ data: [], count: 1 });
    });

    const { result, rerender } = renderHook(
      ({ type }: { type: "all" | "job" }) =>
        useFeedItems("user-1", { type, status: "new" }),
      { initialProps: { type: "all" as const } },
    );

    await waitFor(() => expect(mockSupabaseClient.from).toHaveBeenCalledTimes(1));
    rerender({ type: "job" });
    await waitFor(() => {
      expect(result.current.items[0]?.id).toBe("job-1");
    });

    await act(async () => {
      resolveNewList?.({ data: [newItem], error: null, count: null });
    });

    expect(result.current.items.map((item) => item.id)).toEqual(["job-1"]);
  });

  it("replays an off-window delete during a pending page and reconciles the exact count", async () => {
    const newest = createFeedItem();
    const older = createFeedItem({ id: "older", published_at: null });
    let resolvePage!: (page: unknown) => void;
    const pendingPage = new Promise((resolve) => { resolvePage = resolve; });
    const olderPage = createBuilder();
    olderPage.then = (settle: (value: unknown) => unknown) => pendingPage.then(settle);
    fromRows
      .mockReturnValueOnce(createBuilder({ data: [newest], count: 2 }))
      .mockReturnValueOnce(olderPage);

    const { result } = renderHook(() => useFeedItems("user-1", { type: "all", status: "new" }));
    await waitFor(() => expect(result.current.totalCount).toBe(2));
    const onEvent = mockSupabaseClient.channel.mock.results[0]?.value.on.mock.calls[0]?.[2];
    headCount = 1;
    act(() => { void result.current.loadOlderFeedItems(); });
    act(() => onEvent({ eventType: "DELETE", new: null, old: { id: older.id } }));
    await act(async () => resolvePage({ data: [older], error: null }));

    await waitFor(() => expect(result.current.totalCount).toBe(1));
    expect(result.current.items).toEqual([newest]);
    expect(result.current.hasMore).toBe(false);
  });

  it("counts promotion and Undo once each, including when the filter changes before Undo", async () => {
    const item = createFeedItem();
    const promoted = { ...item, status: "promoted" };
    const second = createFeedItem({ id: "item-2" });
    const undoUpdate = createBuilder({ data: item });
    headCount = 2;
    fromRows
      .mockReturnValueOnce(createBuilder({ data: [item, second], count: 2 }))
      .mockReturnValueOnce(createBuilder({ data: [second], count: 1 }))
      .mockReturnValueOnce(undoUpdate);
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ target: "task", entity: { id: "task-1" }, item: promoted }),
    });
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    try {
      const { result, rerender } = renderHook(
        ({ type }: { type: "all" | "paper" }) => useFeedItems("user-1", { type, status: "new" }),
        { initialProps: { type: "all" as const } },
      );
      await waitFor(() => expect(result.current.totalCount).toBe(2));
      headCount = 1;
      headBuilders.length = 0;
      await act(async () => { await result.current.promoteFeedItem(item.id, "task"); });
      const channel = mockSupabaseClient.channel.mock.results[0]?.value;
      act(() => channel.on.mock.calls[0][2]({ eventType: "UPDATE", new: promoted, old: item }));
      await waitFor(() => expect(result.current.totalCount).toBe(1));
      expect(result.current.items).toEqual([second]);
      // One count per status: the realtime echo shares the mutation's recount.
      await waitFor(() => expect(headBuilders).toHaveLength(4));

      rerender({ type: "paper" });
      await waitFor(() => expect(result.current.items).toEqual([second]));
      const undo = vi.mocked(toast.success).mock.calls[0]?.[1]?.action;
      if (!undo || !("onClick" in undo)) throw new Error("Expected a promotion Undo action");
      headCount = 2;
      await act(async () => { undo.onClick({} as never); });
      const active = mockSupabaseClient.channel.mock.results[1]?.value;
      act(() => active.on.mock.calls[0][2]({ eventType: "UPDATE", new: item, old: promoted }));

      await waitFor(() => expect(result.current.totalCount).toBe(2));
      expect(result.current.items.map(({ id }) => id).sort()).toEqual(["item-1", "item-2"]);
      expect(undoUpdate.update).toHaveBeenCalledWith({ status: "new" });
      await waitFor(() => expect(headBuilders.at(-1)?.eq).toHaveBeenCalledWith("type", "paper"));
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      confirmSpy.mockRestore();
    }
  });
});
