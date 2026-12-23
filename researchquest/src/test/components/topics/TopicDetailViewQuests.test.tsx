import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { TopicDetailView } from "../../../components/topics/TopicDetailView";
import { useTopics } from "../../../hooks/useTopics";
import { useQuestFailures } from "../../../lib/topicQuests";
import { mockSupabaseClient } from "../../mocks/supabase";

vi.mock("../../../hooks/useTopics");
vi.mock("../../../components/ui/ConfirmDialog", () => ({
  ConfirmDialog: () => null,
  useConfirmDialog: () => ({
    confirm: vi.fn().mockResolvedValue(true),
    isOpen: false,
    config: {},
  }),
}));

import { mockSupabaseClient } from "../../mocks/supabase";

const mockTopic = {
  id: "topic-1",
  name: "Machine Learning",
  description: "Notes about ML",
  created_at: "2025-01-01T00:00:00Z",
  updated_at: "2025-01-02T00:00:00Z",
  note_count: 1,
  paper_count: 0,
  idea_count: 0,
};

const activeQuest = {
  id: "quest-1",
  user_id: "test-user-id",
  topic_id: "topic-1",
  objective: 'Review and enrich "Machine Learning"',
  target_count: 3,
  progress_count: 1,
  due_date: "2999-01-10",
  status: "active" as const,
  created_at: "2025-01-01T00:00:00Z",
  updated_at: "2025-01-01T00:00:00Z",
};

const renderView = () =>
  render(
    <TopicDetailView
      topic={mockTopic}
      onUpdate={vi.fn().mockResolvedValue(true)}
      onDelete={vi.fn().mockResolvedValue(true)}
    />,
  );

describe("TopicDetailView quests", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSupabaseClient.auth.getUser.mockResolvedValue({
      data: { user: { id: "test-user-id" } },
      error: null,
    });
    (useTopics as any).mockReturnValue({
      quests: [],
      questsLoading: false,
      refreshQuests: vi.fn(),
      advanceQuest: vi.fn(),
    });
  });

  it("renders the topic's active quests with progress, counts, and due date", () => {
    (useTopics as any).mockReturnValue({
      quests: [
        activeQuest,
        {
          ...activeQuest,
          id: "quest-other-topic",
          topic_id: "topic-2",
          objective: "Review a different topic",
        },
        {
          id: "quest-2",
          user_id: "test-user-id",
          topic_id: "topic-1",
          objective: "Link a paper",
          target_count: 1,
          progress_count: 0,
          due_date: "2999-01-15",
          status: "active" as const,
          created_at: "2025-01-01T00:00:00Z",
          updated_at: "2025-01-01T00:00:00Z",
        },
      ],
      questsLoading: false,
      refreshQuests: vi.fn(),
      advanceQuest: vi.fn(),
    });

    renderView();

    expect(screen.getByText("Topic Quests")).toBeInTheDocument();
    expect(
      screen.getByText('Review and enrich "Machine Learning"'),
    ).toBeInTheDocument();
    expect(screen.getByText("1 of 3 items")).toBeInTheDocument();
    expect(screen.getByText("0 of 1 item")).toBeInTheDocument();
    expect(screen.getAllByText(/^Due /)).toHaveLength(2);

    const progressBars = screen.getAllByRole("progressbar");
    expect(progressBars).toHaveLength(2);
    expect(progressBars[0]).toHaveAttribute("aria-valuenow", "1");
    expect(progressBars[0]).toHaveAttribute("aria-valuemax", "3");
    expect(progressBars[1]).toHaveAttribute("aria-valuenow", "0");
    expect(progressBars[1]).toHaveAttribute("aria-valuemax", "1");

    expect(screen.queryByText("Review a different topic")).not.toBeInTheDocument();
  });

  it("marks progress on an active quest and reflects completion", () => {
    const advanceQuest = vi.fn();
    (useTopics as any).mockReturnValue({
      quests: [activeQuest],
      questsLoading: false,
      refreshQuests: vi.fn(),
      advanceQuest,
    });

    const { rerender } = renderView();
    fireEvent.click(screen.getByRole("button", { name: "Mark progress" }));
    expect(advanceQuest).toHaveBeenCalledWith("topic-1");

    const completedQuest = {
      ...activeQuest,
      progress_count: 3,
      status: "completed" as const,
    };
    (useTopics as any).mockReturnValue({
      quests: [completedQuest],
      questsLoading: false,
      refreshQuests: vi.fn(),
      advanceQuest,
    });
    rerender(
      <TopicDetailView
        topic={mockTopic}
        onUpdate={vi.fn().mockResolvedValue(true)}
        onDelete={vi.fn().mockResolvedValue(true)}
      />,
    );

    // Finished work leaves the active list and waits in history.
    expect(screen.queryByText("3 of 3 items")).not.toBeInTheDocument();
    expect(screen.getByText("No active quest for this topic.")).toBeInTheDocument();
    const history = screen.getByText("Quest history (1)").closest("details")!;
    history.open = true;
    fireEvent(history, new Event("toggle"));
    expect(screen.getByText("3 of 3 items")).toBeInTheDocument();
    expect(screen.getByRole("listitem")).toHaveTextContent("Completed");
    expect(
      screen.queryByRole("button", { name: "Mark progress" }),
    ).not.toBeInTheDocument();
  });

  it("keeps 40 past quests closed, then pages and filters them", () => {
    const past = Array.from({ length: 40 }, (_, index) => ({
      ...activeQuest,
      id: `old-${index}`,
      objective: `Old quest ${index}`,
      progress_count: 3,
      status: "completed" as const,
    }));
    const missed = { ...activeQuest, id: "missed", objective: "Missed quest", due_date: "2020-01-01" };
    (useTopics as any).mockReturnValue({
      quests: [{ ...activeQuest, due_date: "2999-01-01" }, ...past, missed],
      questsLoading: false,
      refreshQuests: vi.fn(),
      advanceQuest: vi.fn(),
    });
    renderView();

    expect(screen.getAllByRole("progressbar")).toHaveLength(1);
    expect(screen.queryByText("Old quest 0")).not.toBeInTheDocument();
    const history = screen.getByText("Quest history (41)").closest("details")!;
    history.open = true;
    fireEvent(history, new Event("toggle"));
    expect(screen.getAllByRole("listitem")).toHaveLength(10);
    fireEvent.click(screen.getByRole("button", { name: "Show more (31 left)" }));
    expect(screen.getAllByRole("listitem")).toHaveLength(20);

    fireEvent.change(screen.getByLabelText("Filter quest history"), { target: { value: "expired" } });
    expect(screen.getByRole("listitem")).toHaveTextContent("Missed quest");
    expect(screen.getByRole("listitem")).toHaveTextContent("Expired");
  });

  it("offers a retry where a progress write failed", () => {
    useQuestFailures.setState({ "quest-1": 1 });
    const advanceQuest = vi.fn().mockResolvedValue(undefined);
    (useTopics as any).mockReturnValue({
      quests: [activeQuest],
      questsLoading: false,
      refreshQuests: vi.fn(),
      advanceQuest,
    });
    renderView();

    expect(screen.getByRole("alert")).toHaveTextContent("Progress was not saved.");
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "1");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(advanceQuest).toHaveBeenCalledWith("topic-1");
    useQuestFailures.setState({ "quest-1": undefined });
  });

  it("explains a suggestion only from dates it holds", () => {
    (useTopics as any).mockReturnValue({
      quests: [{ ...activeQuest, created_at: "2025-03-04T12:00:00Z" }],
      questsLoading: false,
      refreshQuests: vi.fn(),
      advanceQuest: vi.fn(),
    });
    renderView();

    expect(screen.getByText(/gone longest without editing/)).toHaveTextContent(
      /^Suggested .*Mar.* Its details were last edited .*Jan/,
    );
    expect(screen.getByText(/gone longest without editing/)).not.toHaveTextContent("Notes about ML");
  });

  it("shows an empty state without a create-quest affordance", () => {
    renderView();

    expect(
      screen.getByText("No quests for this topic yet."),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /create quest/i }),
    ).not.toBeInTheDocument();
  });
});
