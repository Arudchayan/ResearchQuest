import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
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
  stored: [] as { id: string; doi: string }[],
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
        in: (column: string) => Promise.resolve(column === "doi" ? rows() : { data: [], error: null }),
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
    expect(mocks.updateIdea).toHaveBeenCalledWith("idea-1", { evidence_change: { kind: "paper", link: ["p-old", "p-new"] } }, "Seed");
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
