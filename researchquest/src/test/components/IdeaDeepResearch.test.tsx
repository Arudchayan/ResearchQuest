import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { IdeaInspector } from "../../components/ideas/IdeaInspector";
import { TooltipProvider } from "../../components/ui/tooltip";
import type { Idea } from "../../types/database";

const { invoke, toastError, toastSuccess, appendResearch } = vi.hoisted(() => ({
  appendResearch: vi.fn(),
  invoke: vi.fn(),
  toastError: vi.fn(),
  toastSuccess: vi.fn(),
}));

vi.mock("../../lib/supabase", () => ({
  supabase: { from: vi.fn(), functions: { invoke } },
  isDemoMode: false,
}));
vi.mock("../../hooks/useIdeas", () => ({
  useIdeas: () => ({ updateIdea: vi.fn(), appendResearch }),
}));
vi.mock("sonner", () => ({
  toast: { error: toastError, success: toastSuccess, info: vi.fn() },
}));
vi.mock("../../components/topics/TopicSelector", () => ({
  TopicSelector: () => <div>TopicSelector</div>,
}));

const idea: Idea = {
  id: "1",
  user_id: "user1",
  title: "Test Idea",
  description: "Original",
  stage: "Seed",
  created_at: "2023-01-01",
  updated_at: "2023-01-01",
};

const retrievedAt = "2026-01-02T03:04:05.000Z";
const papers = [
  {
    id: "S1",
    title: "Known paper",
    year: 2024,
    citationCount: 5,
    authors: ["A"],
    abstract: null,
    url: "https://www.semanticscholar.org/paper/known",
    usedForSynthesis: true,
  },
  {
    id: "S2",
    title: "Extra paper",
    year: 2023,
    citationCount: 1,
    authors: ["B"],
    abstract: null,
    url: null,
    usedForSynthesis: false,
  },
];

function searchResponse(overrides: Record<string, unknown> = {}) {
  return {
    error: null,
    data: {
      data: {
        query: "Test Idea",
        reasoningSteps: ["step"],
        summary: "server summary",
        suggestedKeywords: ["k"],
        timestamp: retrievedAt,
        outcome: "results",
        synthesisAvailable: true,
        provenance: {
          mode: "metadata",
          synthesisProvider: null,
          retrievalProvider: "semantic_scholar",
          retrievedAt,
        },
        papers,
        ...overrides,
      },
    },
  };
}

function synthesisResponse(sourceIds: string[]) {
  return {
    error: null,
    data: {
      data: {
        stage: "synthesis",
        synthesisProvider: "openai",
        sourceIds,
        claims: [
          { text: "Backed claim.", sourceIds: [sourceIds[0]!], supported: true },
          { text: "Loose claim.", sourceIds: [], supported: false },
        ],
        suggestedKeywords: ["k"],
      },
    },
  };
}

function renderIdea(description: string) {
  render(
    <TooltipProvider delayDuration={0}>
      <IdeaInspector idea={{ ...idea, description }} onClose={vi.fn()} onDelete={vi.fn()} />
    </TooltipProvider>,
  );
}

/** Opens the research panel and starts a search with the idea title. */
async function startSearch() {
  await userEvent.click(screen.getByRole("button", { name: /^More actions: Test Idea/ }));
  await userEvent.click(await screen.findByRole("menuitem", { name: "Deep research" }));
  await userEvent.click(await screen.findByRole("button", { name: "Search sources" }, { timeout: 10_000 }));
}

describe("deep research on an open idea", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    invoke.mockReset();
  });

  it("searches without AI and saves a metadata source list", async () => {
    invoke.mockResolvedValue(searchResponse());
    renderIdea("Original");
    await startSearch();
    await userEvent.click(await screen.findByRole("button", { name: "Save source list" }));

    await waitFor(() => expect(appendResearch).toHaveBeenCalledTimes(1));
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke.mock.calls[0][1].body).toEqual({ query: "Test Idea", synthesize: false });
    const saved = appendResearch.mock.calls[0][1] as string;
    expect(saved).toContain("**Provenance:** Metadata summary (no AI)");
    expect(saved).toContain("No AI synthesis was run");
    expect(saved).toContain('[S1] "Known paper"');
    expect(saved).toContain('[S2] "Extra paper"');
    expect(saved).not.toContain("used for synthesis");
  });

  it("sends exactly the screened sources to synthesis and records them", async () => {
    const mercury = [
      ["S1", "Mercury orbit"],
      ["S2", "Mercury toxicity in fish"],
      ["S3", "Mercury exosphere"],
      ["S4", "Freddie Mercury"],
      ["S5", "Mercury thermometers"],
    ].map(([id, title]) => ({ ...papers[0], id: id!, title: title!, url: `https://example.org/${id}` }));
    invoke
      .mockResolvedValueOnce(searchResponse({ papers: mercury }))
      .mockResolvedValueOnce(synthesisResponse(["S1", "S3"]));
    renderIdea("Original");
    await startSearch();
    for (const title of ["Mercury toxicity in fish", "Freddie Mercury", "Mercury thermometers"]) {
      await userEvent.click(await screen.findByRole("checkbox", { name: title }));
    }
    await userEvent.click(screen.getByRole("button", { name: "Synthesize 2 selected" }));

    expect(await screen.findByText("2 source(s) used, 3 excluded")).toBeInTheDocument();
    expect(invoke).toHaveBeenCalledTimes(2);
    expect(invoke.mock.calls[1][1].body).toEqual({
      query: "Test Idea",
      sources: [mercury[0], mercury[2]].map((p) => ({
        id: p!.id, title: p!.title, abstract: null, year: 2024, authors: ["A"],
      })),
    });
    expect(appendResearch).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "Save to description" }));
    await waitFor(() => expect(appendResearch).toHaveBeenCalledTimes(1));
    const saved = appendResearch.mock.calls[0][1] as string;
    expect(saved).toContain("**Provenance:** AI synthesis (openai)");
    expect(saved).toContain("Backed claim. [S1](https://example.org/S1)");
    expect(saved).toContain("Loose claim. [no source cited]");
    expect(saved).toContain("Claims were not checked against the text of the sources.");
    expect(saved).not.toMatch(/\bsupported\b|verified/i);
    expect(saved).toContain("2 of 5 returned sources (S1, S3); 3 excluded during screening.");
    expect(saved).toContain("used for synthesis");
    expect(saved).not.toContain("Freddie Mercury");
  });

  it.each(["unknown", "ai", "metadata", "demo"] as const)(
    "reopens the saved %s response without inventing provenance",
    async (mode) => {
      const provenance = mode === "unknown" ? undefined : {
        mode: mode === "ai" ? "metadata" : mode,
        synthesisProvider: null,
        retrievalProvider: "semantic_scholar",
        retrievedAt,
      };
      invoke
        .mockResolvedValueOnce(searchResponse({ provenance }))
        .mockResolvedValueOnce(synthesisResponse(["S1", "S2"]));

      const view = render(
        <TooltipProvider delayDuration={0}>
          <IdeaInspector idea={idea} onClose={vi.fn()} onDelete={vi.fn()} />
        </TooltipProvider>,
      );
      await startSearch();
      if (mode === "ai") {
        await userEvent.click(await screen.findByRole("button", { name: "Synthesize 2 selected" }));
        await userEvent.click(await screen.findByRole("button", { name: "Save to description" }));
      } else {
        await userEvent.click(await screen.findByRole("button", { name: "Save source list" }));
      }
      await waitFor(() => expect(appendResearch).toHaveBeenCalledTimes(1));
      const saved = appendResearch.mock.calls[0][1] as string;
      view.unmount();
      renderIdea(saved);
      const entry = document.querySelector("[data-provenance]");
      expect(entry).toHaveAttribute("data-provenance", mode);
      const label = {
        unknown: "Provenance unavailable",
        ai: "AI synthesis (openai)",
        metadata: "Metadata summary (no AI)",
        demo: "Demo (simulated, not real literature results)",
      }[mode];
      expect(entry).toHaveTextContent(label);
      expect(saved).toContain(`**Provenance:** ${label}`);
      expect(saved.includes("semantic_scholar")).toBe(mode === "ai" || mode === "metadata");
    },
  );

  it("opens the cited result from a claim and labels unsupported claims", () => {
    renderIdea(
      "### Deep Research Insights\n**Provenance:** Metadata summary (no AI) · semantic_scholar results retrieved 2026\n\nBacked claim. [S1](https://www.semanticscholar.org/paper/known)\nLoose. [unsupported: no matching source]",
    );
    const link = screen.getByRole("link", { name: "S1" });
    expect(link).toHaveAttribute(
      "href",
      "https://www.semanticscholar.org/paper/known",
    );
    expect(
      screen.getAllByText(/unsupported: no matching source/),
    ).not.toHaveLength(0);
    expect(link.closest("p")?.textContent).not.toMatch(/S2/);
  });

  it("shows provenance per saved block, including historical ones without it", () => {
    renderIdea(
      "### Deep Research Insights\nOld summary\n\n### Deep Research Insights\n**Provenance:** AI synthesis (openai) · x\n\ntext\n\n### Deep Research Insights\n**Provenance:** Demo (simulated, not real literature results)\n",
    );
    const items = screen
      .getAllByRole("listitem")
      .filter((li) => li.hasAttribute("data-provenance"));
    expect(items.map((li) => li.getAttribute("data-provenance"))).toEqual([
      "unknown",
      "ai",
      "demo",
    ]);
    expect(items[0]).toHaveTextContent("Provenance unavailable");
  });

  it("does not save anything when the provider is unavailable", async () => {
    invoke.mockResolvedValue({
      data: null,
      error: {
        message: "Edge Function returned a non-2xx status code",
        context: Response.json(
          { error: { code: "PROVIDER_UNAVAILABLE", message: "down" } },
          { status: 503 },
        ),
      },
    });
    renderIdea("Original");
    await startSearch();

    expect(await screen.findByRole("alert")).toHaveTextContent(/unavailable.*try again/i);
    expect(appendResearch).not.toHaveBeenCalled();
  });

  it("shows query guidance for a zero-result search and offers nothing to save", async () => {
    invoke.mockResolvedValue(searchResponse({ outcome: "no_results", papers: [] }));
    renderIdea("Original");
    await startSearch();
    expect(await screen.findByText("No papers matched. Try rephrasing the query.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /save source list/i })).not.toBeInTheDocument();
  });

  it("keeps the selection when synthesis fails and will not save over an open edit", async () => {
    invoke.mockResolvedValueOnce(searchResponse()).mockResolvedValueOnce({
      data: null,
      error: {
        context: Response.json({ error: { code: "SYNTHESIS_UNAVAILABLE" } }, { status: 503 }),
      },
    });
    renderIdea("Original");
    await startSearch();
    await userEvent.click(await screen.findByRole("checkbox", { name: "Extra paper" }));
    await userEvent.click(screen.getByRole("button", { name: "Synthesize 1 selected" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Your selection is kept");
    expect(screen.getByRole("checkbox", { name: "Extra paper" })).not.toBeChecked();

    await userEvent.click(screen.getByRole("button", { name: "Edit idea" }));
    expect(screen.getByRole("button", { name: "Save source list" })).toBeDisabled();
    expect(appendResearch).not.toHaveBeenCalled();
  });

  it("says when AI summaries are available again after the daily limit", async () => {
    invoke.mockResolvedValueOnce(searchResponse()).mockResolvedValueOnce({
      data: null,
      error: { context: Response.json({ error: { code: "DAILY_LIMIT_REACHED" } }, { status: 429 }) },
    });
    renderIdea("Original");
    await startSearch();
    await userEvent.click(await screen.findByRole("button", { name: /^Synthesize/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "You have used today's AI summaries. Your selection is kept. Try again tomorrow.",
    );
  });

  it("announces a running search and ignores a response that arrives after Cancel", async () => {
    let respond!: (value: unknown) => void;
    invoke.mockReturnValue(new Promise((resolve) => { respond = resolve; }));
    renderIdea("Original");
    await startSearch();
    expect(screen.getByText(/Searching Semantic Scholar/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Cancel search" }));
    expect(screen.queryByText(/Searching Semantic Scholar/)).not.toBeInTheDocument();
    expect(screen.getByText("Search cancelled. Nothing was saved.")).toBeInTheDocument();
    expect(invoke.mock.calls[0][1].signal.aborted).toBe(true);

    await act(async () => respond({ error: null, data: { data: { query: "q", summary: "late", reasoningSteps: [], suggestedKeywords: [], timestamp: retrievedAt } } }));
    expect(appendResearch).not.toHaveBeenCalled();
    expect(toastSuccess).not.toHaveBeenCalled();
    expect(screen.queryByText("late")).not.toBeInTheDocument();
  });

  it("keeps the results after a failed save and retries without searching again", async () => {
    invoke.mockResolvedValue(searchResponse());
    appendResearch.mockRejectedValueOnce(new Error("Network down."));
    renderIdea("Original");
    await startSearch();
    await userEvent.click(await screen.findByRole("button", { name: "Save source list" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Not saved: Network down.");
    expect(screen.getByRole("checkbox", { name: "Known paper" })).toBeChecked();

    await userEvent.click(screen.getByRole("button", { name: "Retry save" }));
    await waitFor(() => expect(toastSuccess).toHaveBeenCalled());
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(appendResearch).toHaveBeenCalledTimes(2);
    expect(appendResearch.mock.calls[1]).toEqual(appendResearch.mock.calls[0]);
  });

  it("states exact abstract coverage before synthesis, in the report and in the saved block", async () => {
    const mixed = (["full", "partial", "missing"] as const).map((abstractStatus, i) => ({
      ...papers[0]!, id: `S${i + 1}`, title: `Paper ${abstractStatus}`, abstractStatus,
    }));
    invoke
      .mockResolvedValueOnce(searchResponse({ papers: mixed }))
      .mockResolvedValueOnce(synthesisResponse(["S1", "S2", "S3"]));
    renderIdea("Original");
    await startSearch();
    const counts = "Of 3 source(s): 1 complete abstract(s), 1 cut off at 300 characters, 1 with no abstract.";
    expect(await screen.findByText((text) => text.startsWith("Synthesis would read") && text.includes(counts))).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Synthesize 3 selected" }));
    expect(await screen.findByText((text) => text.startsWith("The AI read abstracts only") && text.includes(counts))).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Save to description" }));
    await waitFor(() => expect(appendResearch).toHaveBeenCalled());
    expect(appendResearch.mock.calls[0][1]).toContain(`**Evidence basis:** AI read abstracts only, no full texts. ${counts}`);
  });

  it("does not say abstracts were read when no source had one", async () => {
    const bare = [{ ...papers[0]!, abstract: null, abstractStatus: "missing" as const }];
    invoke.mockResolvedValue(searchResponse({ papers: bare }));
    renderIdea("Original");
    await startSearch();
    expect(await screen.findByText("Synthesis would read titles and source details only: none of the 1 source(s) had an abstract, and no full text was read.")).toBeInTheDocument();
  });

  it("sorts the results without changing which sources are selected", async () => {
    const paper = (id: string, year: number | null, citationCount: number | null) =>
      ({ ...papers[0]!, id, title: `Paper ${id}`, year, citationCount, url: null });
    invoke
      .mockResolvedValueOnce(searchResponse({
        papers: [paper("S1", 2001, null), paper("S2", 2020, 4), paper("S3", null, 9), paper("S4", 2020, 4)],
      }))
      .mockResolvedValueOnce(synthesisResponse(["S1", "S4"]));
    renderIdea("Original");
    await startSearch();
    await userEvent.click(await screen.findByRole("checkbox", { name: "Paper S2" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Paper S3" }));
    const order = () => within(screen.getByRole("list", { name: "Search results" })).getAllByRole("checkbox").map((box) => box.id.replace("research-source-", ""));
    const sort = screen.getByRole("combobox", { name: "Sort by" });
    await userEvent.selectOptions(sort, "year");
    expect(order()).toEqual(["S2", "S4", "S1", "S3"]);
    await userEvent.selectOptions(sort, "citations");
    expect(order()).toEqual(["S3", "S2", "S4", "S1"]);
    await userEvent.click(screen.getByRole("button", { name: "Synthesize 2 selected" }));
    expect(invoke.mock.calls[1][1].body.sources.map((s: { id: string }) => s.id)).toEqual(["S1", "S4"]);
  });

  it("keeps every sparsely described source and names what is unknown", async () => {
    const base = { abstract: "Text", url: null };
    invoke.mockResolvedValue(searchResponse({ papers: [
      { ...base, id: "S1", title: "Described", authors: ["Ada"], year: 2022, citationCount: 7 },
      { ...base, id: "S2", title: "Uncited", authors: ["Bo"], year: 2023, citationCount: 0 },
      { ...base, id: "S3", title: "Bare", authors: [], year: null, citationCount: null, abstract: null },
    ] }));
    renderIdea("Original");
    await startSearch();
    const rows = within(await screen.findByRole("list", { name: "Search results" })).getAllByRole("listitem");
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent("Ada · 2022 · 7 citations");
    expect(rows[1]).toHaveTextContent("0 citations");
    expect(rows[2]).toHaveTextContent("unknown authors · year unknown · citations unknown · no abstract");

    await userEvent.click(screen.getByRole("button", { name: "Save source list" }));
    await waitFor(() => expect(appendResearch).toHaveBeenCalled());
    const saved = appendResearch.mock.calls[0][1] as string;
    expect(saved).toContain('[S2] "Uncited" — Bo (2023 · 0 citations)');
    expect(saved).toContain('[S3] "Bare" — unknown authors (year unknown · citations unknown)');
    expect(saved + rows.map((row) => row.textContent).join(" ")).not.toMatch(/\bnull\b|undefined/);
  });
});

