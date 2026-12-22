import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { IdeaDetailView } from "../../components/entities/IdeaDetailView";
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

function renderIdea(
  description: string,
  onUpdate = vi.fn().mockResolvedValue(true),
) {
  render(
    <TooltipProvider delayDuration={0}>
      <IdeaDetailView idea={{ ...idea, description }} onUpdate={onUpdate} />
    </TooltipProvider>,
  );
  return onUpdate;
}

/** Opens the research panel and starts a search with the idea title. */
async function startSearch() {
  await userEvent.click(screen.getByRole("button", { name: "Deep research" }));
  await userEvent.click(await screen.findByRole("button", { name: "Search sources" }));
}

describe("IdeaDetailView deep research", () => {
  beforeEach(() => vi.clearAllMocks());

  it("saves cited claims, unsupported claims, source roles and provenance", async () => {
    invoke.mockResolvedValue({
      error: null,
      data: {
        data: {
          query: "Test Idea",
          reasoningSteps: ["step"],
          summary: "ignored",
          suggestedKeywords: ["k"],
          timestamp: retrievedAt,
          outcome: "results",
          provenance: {
            mode: "ai",
            synthesisProvider: "openai",
            retrievalProvider: "semantic_scholar",
            retrievedAt,
          },
          claims: [
            { text: "Backed claim.", sourceIds: ["S1"], supported: true },
            { text: "Loose claim.", sourceIds: [], supported: false },
          ],
          papers,
        },
      },
    });
    const onUpdate = renderIdea("Original");
    await startSearch();

    await waitFor(() => expect(appendResearch).toHaveBeenCalled());
    const saved = appendResearch.mock.calls[0][1] as string;
    expect(saved).toContain("**Provenance:** AI synthesis (openai)");
    expect(saved).toContain(retrievedAt);
    expect(saved).toContain(
      "Backed claim. [S1](https://www.semanticscholar.org/paper/known)",
    );
    expect(saved).toContain("Loose claim. [unsupported: no matching source]");
    expect(saved).toContain('[S1] "Known paper"');
    expect(saved).toContain("used for synthesis");
    expect(saved).toContain('[S2] "Extra paper"');
    expect(saved).toContain("returned by search, not used for synthesis");
  });

  it.each(["unknown", "ai", "metadata", "demo"] as const)(
    "reopens the saved %s response without inventing provenance",
    async (mode) => {
      const provenance = mode === "unknown" ? undefined : {
        mode,
        synthesisProvider: mode === "ai" ? "openai" : null,
        retrievalProvider: "semantic_scholar",
        retrievedAt,
      };
      invoke.mockResolvedValue({
        error: null,
        data: { data: {
          query: "Test Idea", reasoningSteps: [], summary: "Synthetic summary",
          suggestedKeywords: [], timestamp: retrievedAt,
          ...(provenance ? { provenance } : {}),
        } },
      });

      const view = render(
        <TooltipProvider delayDuration={0}>
          <IdeaDetailView idea={idea} onUpdate={vi.fn()} />
        </TooltipProvider>,
      );
      await startSearch();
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
    const onUpdate = renderIdea("Original");
    await startSearch();

    expect(await screen.findByRole("alert")).toHaveTextContent(/unavailable.*try again/i);
    expect(appendResearch).not.toHaveBeenCalled();
  });

  it("saves a zero-result search with query guidance", async () => {
    invoke.mockResolvedValue({
      error: null,
      data: {
        data: {
          query: "Test Idea",
          reasoningSteps: [],
          summary: 'No papers found for "Test Idea". Try rephrasing.',
          suggestedKeywords: [],
          timestamp: retrievedAt,
          outcome: "no_results",
          claims: [],
          papers: [],
        },
      },
    });
    const onUpdate = renderIdea("Original");
    await startSearch();
    await waitFor(() => expect(appendResearch).toHaveBeenCalledTimes(1));
    expect(toastSuccess.mock.calls[0][0]).toMatch(/rephras/i);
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
});
