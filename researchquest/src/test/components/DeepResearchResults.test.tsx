import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import DeepResearchPanel from "../../components/research/DeepResearchPanel";
import { useAppStore } from "../../store/appStore";
import type { Idea, Paper } from "../../types/database";

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  createPapers: vi.fn(),
  updateIdea: vi.fn(),
  createTopic: vi.fn(),
  attach: vi.fn(),
  download: vi.fn(),
  topics: [{ id: "t-ml", name: "Machine Learning", created_at: "2026-01-01" }],
  stored: [] as { id: string; doi?: string | null; source_url?: string | null }[],
  lookup: vi.fn(),
}));

vi.mock("../../lib/supabase", () => ({
  isDemoMode: false,
  supabase: {
    functions: { invoke: mocks.invoke },
    from: (table: string) => {
      const rows = () => ({ data: table === "topics" ? mocks.topics : mocks.stored, error: null });
      const query = {
        select: () => query,
        eq: () => (table === "topics" ? Promise.resolve(rows()) : query),
        in: (column: "doi" | "source_url", values: string[]) => mocks.lookup(column, values),
      };
      return query;
    },
  },
}));
vi.mock("../../hooks/useIdeas", () => ({ useIdeas: () => ({ updateIdea: mocks.updateIdea }) }));
vi.mock("../../hooks/usePapers", () => ({ usePapers: () => ({ createPapers: mocks.createPapers }) }));
vi.mock("../../hooks/useTopics", () => ({
  useTopics: () => ({
    topics: mocks.topics,
    loading: false,
    createTopic: mocks.createTopic,
    attachTopicToEntity: mocks.attach,
  }),
}));
vi.mock("../../utils/export", () => ({ downloadFile: mocks.download }));

const idea: Idea = {
  id: "idea-1",
  user_id: "user1",
  title: "Retrieval",
  description: "Unpublished hypothesis",
  stage: "Seed",
  created_at: "2026-01-01",
  updated_at: "2026-01-01",
};

const work = (n: number, extra: Record<string, unknown> = {}) => ({
  id: `S${n}`,
  sourceKey: `key-${n}`,
  doi: `10.1234/w${n}`,
  title: `Work ${n}`,
  year: 2020,
  citationCount: n,
  authors: ["A"],
  abstract: "Text",
  url: `https://www.semanticscholar.org/paper/key-${n}`,
  ...extra,
});

function page(papers: unknown[], extra: Record<string, unknown> = {}) {
  return {
    error: null,
    data: {
      data: {
        query: "Retrieval",
        reasoningSteps: [],
        summary: "",
        suggestedKeywords: ["machine learning", "Graph search", "skipped term"],
        timestamp: "2026-01-02T03:04:05.000Z",
        filters: { fromYear: null, toYear: null },
        offset: 0,
        nextOffset: null,
        papers,
        ...extra,
      },
    },
  };
}

function open() {
  render(<DeepResearchPanel idea={idea} editing={false} onSave={vi.fn()} onClose={vi.fn()} />);
}
const search = () => userEvent.click(screen.getByRole("button", { name: "Search sources" }));
const list = () => within(screen.getByRole("list", { name: "Search results" }));

describe("Deep research results", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.stored = [];
    mocks.lookup.mockReset().mockImplementation((column: "doi" | "source_url", values: string[]) =>
      Promise.resolve({ data: mocks.stored.filter((row) => values.includes(row[column] ?? "")), error: null }));
    mocks.createPapers.mockReset().mockResolvedValue([]);
    mocks.updateIdea.mockResolvedValue(true);
    mocks.attach.mockResolvedValue(true);
    useAppStore.setState({ user: { id: "user1" } as never, papers: [], ideas: [idea] });
  });

  it("sends no request for a reversed or malformed year range and shows the field error", async () => {
    open();
    await userEvent.type(screen.getByLabelText("From year (optional)"), "2023");
    await userEvent.type(screen.getByLabelText("Through year (optional)"), "2019");
    await search();
    expect(screen.getByText("Through year must not be before the from year.")).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText("From year (optional)"));
    await userEvent.type(screen.getByLabelText("From year (optional)"), "20");
    await search();
    expect(screen.getByText("Enter a four-digit year.")).toBeInTheDocument();
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it("sends the range and shows the filters the service applied", async () => {
    mocks.invoke.mockResolvedValue(page([work(1)], { filters: { fromYear: 2019, toYear: 2023 } }));
    open();
    await userEvent.type(screen.getByLabelText("From year (optional)"), "2019");
    await userEvent.type(screen.getByLabelText("Through year (optional)"), "2023");
    await search();
    expect(await screen.findByText("Showing works published 2019–2023.")).toBeInTheDocument();
    expect(mocks.invoke.mock.calls[0][1].body).toEqual({
      query: "Retrieval", synthesize: false, fromYear: 2019, toYear: 2023,
    });
  });

  it("says so when an older service ignores the range and cannot page or match DOIs", async () => {
    const old = page([work(1)]);
    const data = old.data.data as Record<string, unknown>;
    delete data.filters;
    delete data.nextOffset;
    mocks.invoke.mockResolvedValue(old);
    open();
    await userEvent.type(screen.getByLabelText("From year (optional)"), "2019");
    await search();
    expect(await screen.findByText(/Year range not applied/)).toBeInTheDocument();
    expect(screen.getByText("This version of the search service returns one page only.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Load more" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add 1 selected to library" })).toBeDisabled();
  });

  it("lists each work once across pages and says when there are no more", async () => {
    const first = Array.from({ length: 8 }, (_, i) => work(i + 1));
    mocks.invoke
      .mockResolvedValueOnce(page(first, { nextOffset: 8 }))
      .mockResolvedValueOnce({ error: new Error("down"), data: null })
      .mockResolvedValueOnce(
        page([work(8, { id: "S1" }), work(9, { id: "S2" }), work(10, { id: "S3" })], { offset: 8, nextOffset: 16 }),
      )
      .mockResolvedValueOnce(page([], { offset: 16 }));
    open();
    await search();
    await userEvent.click(await screen.findByRole("button", { name: "Load more" }));
    expect(await screen.findByText(/Loaded results are kept/)).toBeInTheDocument();
    expect(list().getAllByRole("listitem")).toHaveLength(8);
    await userEvent.click(screen.getByRole("button", { name: "Retry loading more" }));
    expect(await screen.findByText("2 more source(s) added, unchecked. 10 listed.")).toBeInTheDocument();
    expect(mocks.invoke.mock.calls[2][1].body).toEqual({ query: "Retrieval", synthesize: false, offset: 8 });
    expect(list().getAllByRole("listitem")).toHaveLength(10);
    expect(list().getByRole("checkbox", { name: "Work 9" })).not.toBeChecked();
    await userEvent.click(screen.getByRole("button", { name: "Load more" }));
    expect(await screen.findByText("End of results: there are no more for this search.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Load more" })).not.toBeInTheDocument();
  });

  it("adds only the checked works, reusing the paper that has the same DOI, and links both", async () => {
    mocks.stored = [{ id: "p-old", doi: "10.1234/w1" }];
    mocks.createPapers.mockResolvedValue([{ id: "p-new", doi: "10.1234/w2" } as Paper]);
    mocks.invoke.mockResolvedValue(page([work(1), work(2, { allAuthors: ["A", "B", "C", "D"] }), work(3)]));
    open();
    await search();
    await userEvent.click(await screen.findByRole("checkbox", { name: "Work 3" }));
    await userEvent.click(screen.getByRole("button", { name: "Add 2 selected to library" }));
    expect(
      await screen.findByText("1 added to your library, 1 already there. Linked to this idea."),
    ).toBeInTheDocument();
    expect(mocks.createPapers).toHaveBeenCalledWith([
      {
        title: "Work 2",
        authors: ["A", "B", "C", "D"],
        doi: "10.1234/w2",
        source_url: "https://www.semanticscholar.org/paper/key-2",
        abstract: "Text",
        publication_date: "2020",
        captured_from: "deep-research",
      },
    ]);
    expect(mocks.updateIdea).toHaveBeenCalledWith("idea-1", { linked_paper_ids: ["p-old", "p-new"] }, "Seed");
  });

  const sharedUrl = "https://example.org/shared";
  const addSelected = async (count: number) => {
    open();
    await search();
    await userEvent.click(await screen.findByRole("button", { name: `Add ${count} selected to library` }));
  };

  it("looks up the exact DOI even when a loaded paper shares its URL", async () => {
    useAppStore.setState({ papers: [{ id: "wrong", user_id: "user1", doi: "10.1234/other", source_url: sharedUrl } as Paper] });
    mocks.stored = [{ id: "exact", doi: "10.1234/w1", source_url: "https://example.org/exact" }];
    mocks.invoke.mockResolvedValue(page([work(1, { url: sharedUrl })]));
    await addSelected(1);
    await waitFor(() => expect(mocks.updateIdea).toHaveBeenCalledWith("idea-1", { linked_paper_ids: ["exact"] }, "Seed"));
    expect(mocks.lookup).toHaveBeenCalledWith("doi", ["10.1234/w1"]);
    expect(mocks.createPapers).not.toHaveBeenCalled();
  });

  it("creates the selected DOI separately rather than linking a different publication at its URL", async () => {
    mocks.stored = [{ id: "wrong", doi: "10.1234/other", source_url: sharedUrl }];
    mocks.createPapers.mockResolvedValue([{ id: "new", doi: "10.1234/w1", source_url: sharedUrl }]);
    mocks.invoke.mockResolvedValue(page([work(1, { url: sharedUrl })]));
    await addSelected(1);
    await waitFor(() => expect(mocks.updateIdea).toHaveBeenCalledWith("idea-1", { linked_paper_ids: ["new"] }, "Seed"));
    expect(mocks.createPapers).toHaveBeenCalledWith([expect.objectContaining({ doi: "10.1234/w1" })]);
    expect(await screen.findByText("1 added to your library, 0 already there. Linked to this idea.")).toBeInTheDocument();
  });

  it("does not guess between multiple persisted URL-only matches, but saves an independent DOI", async () => {
    mocks.stored = [
      { id: "a", doi: "10.1234/a", source_url: sharedUrl },
      { id: "b", doi: "10.1234/b", source_url: sharedUrl },
    ];
    mocks.createPapers.mockResolvedValue([{ id: "independent", doi: "10.1234/w2" }]);
    mocks.invoke.mockResolvedValue(page([work(1, { doi: null, url: sharedUrl }), work(2)]));
    await addSelected(2);
    await waitFor(() => expect(mocks.updateIdea).toHaveBeenCalledWith("idea-1", { linked_paper_ids: ["independent"] }, "Seed"));
    expect(mocks.createPapers).toHaveBeenCalledWith([expect.objectContaining({ doi: "10.1234/w2" })]);
    expect(screen.getByText(/1 source could not be matched safely/)).toBeInTheDocument();
  });

  it("can still reuse one unambiguous URL-only library record", async () => {
    mocks.stored = [{ id: "unique", doi: null, source_url: sharedUrl }];
    mocks.invoke.mockResolvedValue(page([work(1, { doi: null, url: sharedUrl })]));
    await addSelected(1);
    await waitFor(() => expect(mocks.updateIdea).toHaveBeenCalledWith("idea-1", { linked_paper_ids: ["unique"] }, "Seed"));
    expect(mocks.createPapers).not.toHaveBeenCalled();
  });

  it("rechecks a URL-only cached match against unloaded competing records", async () => {
    useAppStore.setState({ papers: [{ id: "loaded", user_id: "user1", doi: null, source_url: sharedUrl } as Paper] });
    mocks.stored = [
      { id: "loaded", doi: null, source_url: sharedUrl },
      { id: "unloaded", doi: "10.1234/other", source_url: sharedUrl },
    ];
    mocks.invoke.mockResolvedValue(page([work(1, { doi: null, url: sharedUrl })]));
    await addSelected(1);
    expect(await screen.findByText(/1 source could not be matched safely/)).toBeInTheDocument();
    expect(mocks.lookup).toHaveBeenCalledWith("source_url", [sharedUrl]);
    expect(mocks.createPapers).not.toHaveBeenCalled();
    expect(mocks.updateIdea).not.toHaveBeenCalled();
  });

  it("creates and links an unambiguous URL-only work with no existing record", async () => {
    mocks.createPapers.mockResolvedValue([{ id: "new-url", doi: null, source_url: sharedUrl }]);
    mocks.invoke.mockResolvedValue(page([work(1, { doi: null, url: sharedUrl })]));
    await addSelected(1);
    await waitFor(() => expect(mocks.updateIdea).toHaveBeenCalledWith("idea-1", { linked_paper_ids: ["new-url"] }, "Seed"));
    expect(mocks.createPapers).toHaveBeenCalledWith([expect.objectContaining({ source_url: sharedUrl })]);
  });

  it("leaves the selection retryable and writes nothing if identity lookup fails", async () => {
    mocks.lookup.mockResolvedValue({ data: null, error: { message: "unavailable" } });
    mocks.invoke.mockResolvedValue(page([work(1)]));
    await addSelected(1);
    expect(await screen.findByText("Could not check your library. Nothing was saved; try again.")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Work 1" })).toBeChecked();
    expect(mocks.createPapers).not.toHaveBeenCalled();
    expect(mocks.updateIdea).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Add 1 selected to library" })).toBeEnabled();
  });

  it("does not create an unidentified paper that cannot be linked or safely retried", async () => {
    mocks.invoke.mockResolvedValue(page([work(1, { doi: null, url: null })]));
    await addSelected(1);
    expect(await screen.findByText(/1 source could not be matched safely/)).toBeInTheDocument();
    expect(mocks.createPapers).not.toHaveBeenCalled();
    expect(mocks.updateIdea).not.toHaveBeenCalled();
  });

  it("keeps distinct selected DOIs separate and does not bridge them through a DOI-less shared URL", async () => {
    mocks.createPapers.mockResolvedValue([
      { id: "one", doi: "10.1234/w1", source_url: sharedUrl },
      { id: "two", doi: "10.1234/w2", source_url: sharedUrl },
    ]);
    mocks.invoke.mockResolvedValue(page([
      work(1, { url: sharedUrl }), work(2, { url: sharedUrl }), work(3, { doi: null, url: sharedUrl }),
    ]));
    await addSelected(3);
    await waitFor(() => expect(mocks.updateIdea).toHaveBeenCalledWith("idea-1", { linked_paper_ids: ["one", "two"] }, "Seed"));
    expect(mocks.createPapers).toHaveBeenCalledWith([
      expect.objectContaining({ doi: "10.1234/w1" }), expect.objectContaining({ doi: "10.1234/w2" }),
    ]);
    expect(screen.getByText(/1 source could not be matched safely/)).toBeInTheDocument();
  });

  it("rejects a checked DOI-less result sharing a URL with an unchecked known DOI", async () => {
    mocks.stored = [{ id: "wrong", doi: "10.1234/w2", source_url: sharedUrl }];
    mocks.invoke.mockResolvedValue(page([work(1, { doi: null, url: sharedUrl }), work(2, { url: sharedUrl })]));
    open();
    await search();
    await userEvent.click(await screen.findByRole("checkbox", { name: "Work 2" }));
    await userEvent.click(screen.getByRole("button", { name: "Add 1 selected to library" }));
    expect(await screen.findByText(/1 source could not be matched safely.*Work 1/)).toBeInTheDocument();
    expect(mocks.createPapers).not.toHaveBeenCalled();
    expect(mocks.updateIdea).not.toHaveBeenCalled();
    expect(mocks.lookup).not.toHaveBeenCalled();
  });

  it("rejects a DOI-less result sharing a URL with another unchecked DOI-less work", async () => {
    mocks.stored = [{ id: "wrong", doi: null, source_url: sharedUrl }];
    mocks.invoke.mockResolvedValue(page([work(1, { doi: null, url: sharedUrl }), work(2, { doi: null, url: sharedUrl })]));
    open();
    await search();
    await userEvent.click(await screen.findByRole("checkbox", { name: "Work 2" }));
    await userEvent.click(screen.getByRole("button", { name: "Add 1 selected to library" }));
    expect(await screen.findByText(/1 source could not be matched safely.*Work 1/)).toBeInTheDocument();
    expect(mocks.createPapers).not.toHaveBeenCalled();
    expect(mocks.updateIdea).not.toHaveBeenCalled();
  });

  it("includes later unchecked pages in the ambiguity fence", async () => {
    mocks.stored = [{ id: "wrong", doi: "10.1234/w2", source_url: sharedUrl }];
    mocks.invoke.mockResolvedValueOnce(page([work(1, { doi: null, url: sharedUrl })], { nextOffset: 1 }))
      .mockResolvedValueOnce(page([work(2, { url: sharedUrl })], { offset: 1 }));
    open();
    await search();
    await userEvent.click(await screen.findByRole("button", { name: "Load more" }));
    expect(await screen.findByRole("checkbox", { name: "Work 2" })).not.toBeChecked();
    await userEvent.click(screen.getByRole("button", { name: "Add 1 selected to library" }));
    expect(await screen.findByText(/1 source could not be matched safely.*Work 1/)).toBeInTheDocument();
    expect(mocks.createPapers).not.toHaveBeenCalled();
    expect(mocks.updateIdea).not.toHaveBeenCalled();
  });

  it("keeps a checked known DOI authoritative even with unchecked URL-sharing aliases", async () => {
    mocks.stored = [{ id: "exact", doi: "10.1234/w1", source_url: sharedUrl }];
    mocks.invoke.mockResolvedValue(page([
      work(1, { url: sharedUrl }),
      work(2, { doi: "https://doi.org/10.1234/W1", url: sharedUrl }),
      work(3, { doi: null, url: sharedUrl }),
    ]));
    open();
    await search();
    await userEvent.click(await screen.findByRole("checkbox", { name: "Work 2" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Work 3" }));
    await userEvent.click(screen.getByRole("button", { name: "Add 1 selected to library" }));
    await waitFor(() => expect(mocks.updateIdea).toHaveBeenCalledWith("idea-1", { linked_paper_ids: ["exact"] }, "Seed"));
    expect(mocks.createPapers).not.toHaveBeenCalled();
  });

  it("deduplicates equivalent selected DOI spellings without negative or duplicate receipt counts", async () => {
    mocks.createPapers.mockResolvedValue([{ id: "one", doi: "10.1234/w1" }]);
    mocks.invoke.mockResolvedValue(page([work(1, { url: sharedUrl }), work(2, { doi: "https://doi.org/10.1234/W1", url: sharedUrl })]));
    await addSelected(2);
    await waitFor(() => expect(mocks.updateIdea).toHaveBeenCalledWith("idea-1", { linked_paper_ids: ["one"] }, "Seed"));
    expect(mocks.createPapers).toHaveBeenCalledWith([expect.objectContaining({ doi: "10.1234/w1" })]);
    expect(screen.getByText(/1 duplicate selection/)).toBeInTheDocument();
  });

  it("abandons a held identity lookup when the account changes and returns before settlement", async () => {
    let resolve!: (value: { data: unknown[]; error: null }) => void;
    mocks.lookup.mockReturnValue(new Promise((r) => { resolve = r; }));
    mocks.invoke.mockResolvedValue(page([work(1)]));
    await addSelected(1);
    await waitFor(() => expect(mocks.lookup).toHaveBeenCalledTimes(1));
    act(() => {
      useAppStore.setState({ user: { id: "other" } as never });
      useAppStore.setState({ user: { id: "user1" } as never });
    });
    await act(async () => { resolve({ data: [], error: null }); });
    expect(mocks.createPapers).not.toHaveBeenCalled();
    expect(mocks.updateIdea).not.toHaveBeenCalled();
  });

  it("exports the parameters and source ids, leaving the description out unless asked", async () => {
    mocks.invoke.mockResolvedValue(page([work(1), work(2)], { filters: { fromYear: 2019, toYear: null } }));
    open();
    await userEvent.type(screen.getByLabelText("From year (optional)"), "2019");
    await search();
    await userEvent.click(await screen.findByRole("button", { name: "Export search receipt" }));
    const receipt = JSON.parse(mocks.download.mock.calls[0][0] as string);
    expect(receipt).toMatchObject({
      query: "Retrieval",
      retrievedAt: "2026-01-02T03:04:05.000Z",
      filters: { requested: { fromYear: 2019 }, applied: { fromYear: 2019, toYear: null } },
      moreResultsAvailable: false,
      pages: [{ offset: 0, sourceIds: ["S1", "S2"] }],
    });
    expect(receipt.results.map((r: { sourceId: string }) => r.sourceId)).toEqual(["key-1", "key-2"]);
    expect(mocks.download.mock.calls[0][0]).not.toContain("Unpublished hypothesis");

    await userEvent.click(screen.getByRole("checkbox", { name: /Include the idea/ }));
    await userEvent.click(screen.getByRole("button", { name: "Export search receipt" }));
    expect(mocks.download.mock.calls[1][0]).toContain("Unpublished hypothesis");
  });

  it("links a case-variant keyword to the existing topic and creates a new one only after confirmation", async () => {
    mocks.createTopic.mockResolvedValue({ id: "t-new" });
    mocks.invoke.mockResolvedValue(page([work(1)]));
    open();
    await search();
    await userEvent.click(await screen.findByRole("button", { name: /Review 3 keyword/ }));
    await userEvent.click(screen.getByRole("checkbox", { name: "machine learning" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Graph search" }));
    await userEvent.click(screen.getByRole("button", { name: "Link 2 topic(s)" }));
    expect(mocks.createTopic).not.toHaveBeenCalled();
    expect(mocks.attach).not.toHaveBeenCalled();
    await userEvent.click(await screen.findByRole("button", { name: "Create and link" }));
    await waitFor(() => expect(mocks.attach).toHaveBeenCalledTimes(2));
    expect(mocks.createTopic).toHaveBeenCalledExactlyOnceWith({ name: "Graph search" });
    expect(mocks.attach.mock.calls).toEqual([
      ["t-ml", "idea-1", "idea"],
      ["t-new", "idea-1", "idea"],
    ]);
  });
});
