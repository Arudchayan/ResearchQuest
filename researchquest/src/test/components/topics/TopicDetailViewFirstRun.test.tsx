import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { TopicDetailView } from "../../../components/topics/TopicDetailView";
import { useTopics } from "../../../hooks/useTopics";
import { resetDemoTablesToSeed } from "../../../lib/demoSupabase";

vi.mock("../../../hooks/useTopics");
vi.mock("../../../lib/softNavigation", () => ({
  navigateToView: vi.fn(),
}));
vi.mock("../../../lib/supabase", async () => {
  const { demoSupabase: client } = await import("../../../lib/demoSupabase");
  return {
    isDemoMode: true,
    hasSupabaseConfig: true,
    supabaseConfigErrorMessage: "demo",
    DEMO_MODE_STORAGE_KEY: "rq_demo_mode",
    enableDemoModeAndReload: vi.fn(),
    disableDemoModeAndReload: vi.fn(),
    supabase: client,
  };
});
vi.mock("../../../components/ui/ConfirmDialog", () => ({
  ConfirmDialog: () => null,
  useConfirmDialog: () => ({
    confirm: vi.fn().mockResolvedValue(true),
    isOpen: false,
    config: {},
  }),
}));

const mockTopic = {
  id: "topic-ai-agents",
  name: "AI Agents for Research",
  description: "How agents support literature review.",
  created_at: "2025-01-01T00:00:00Z",
  updated_at: "2025-01-02T00:00:00Z",
  note_count: 1,
  paper_count: 3,
  idea_count: 0,
};

describe("TopicDetailView first-run (unified shell)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    (useTopics as any).mockReturnValue({
      quests: [],
      questsLoading: false,
      refreshQuests: vi.fn(),
      advanceQuest: vi.fn(),
    });
    resetDemoTablesToSeed();
  });

  it("renders starter guidance and the full workspace CTA", async () => {
    render(
      <TopicDetailView
        topic={mockTopic}
        onUpdate={vi.fn().mockResolvedValue(true)}
        onDelete={vi.fn().mockResolvedValue(true)}
      />,
    );

    expect(
      screen.getByRole("region", { name: /Getting started with the demo/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Four sample topics — you’re on AI Agents (four papers, notes and claims). Focus Studio starts empty. Explore freely — nothing here affects real data.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Go to full workspace/i }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Exit demo/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(/Welcome to ResearchQuest/i),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("button", { name: /Export topic/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /^Edit$/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /^Delete$/i }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Topic Quests/i)).toBeInTheDocument();
    expect(screen.getByText(/Connected work/i)).toBeInTheDocument();
    expect(screen.getByText(/Total links/i)).toBeInTheDocument();

    await waitFor(() => {
      expect(
        screen.getByText(/Retrieval-Augmented Generation/i),
      ).toBeInTheDocument();
      expect(screen.getByText(/Attention Is All You Need/i)).toBeInTheDocument();
      expect(screen.getByText(/Lost in the Middle: How/i)).toBeInTheDocument();
    });
  });

  it("Go to full workspace stays in demo and opens Today", async () => {
    const { disableDemoModeAndReload } = await import("../../../lib/supabase");
    const { navigateToView } = await import("../../../lib/softNavigation");
    const { DEMO_WORKSPACE_ENTERED_KEY } = await import(
      "../../../lib/demoData"
    );

    render(
      <TopicDetailView
        topic={mockTopic}
        onUpdate={vi.fn().mockResolvedValue(true)}
        onDelete={vi.fn().mockResolvedValue(true)}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: /Go to full workspace/i }),
    );

    expect(disableDemoModeAndReload).not.toHaveBeenCalled();
    expect(navigateToView).toHaveBeenCalledWith("dashboard");
    expect(sessionStorage.getItem(DEMO_WORKSPACE_ENTERED_KEY)).toBe("1");
  });
});
