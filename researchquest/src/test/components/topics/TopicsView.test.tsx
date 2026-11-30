import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { TopicsView } from "../../../components/topics/TopicsView";
import { useAppStore } from "../../../store/appStore";
import { useTopics } from "../../../hooks/useTopics";

const demo = vi.hoisted(() => ({ enabled: false, exit: vi.fn() }));

vi.mock("../../../lib/supabase", async () => {
  const { mockSupabaseClient } = await import("../../mocks/supabase");
  return {
    supabase: mockSupabaseClient,
    get isDemoMode() {
      return demo.enabled;
    },
    disableDemoModeAndReload: demo.exit,
  };
});

// Mock the hooks
vi.mock("../../../hooks/useTopics");
vi.mock("../../../components/ui/ConfirmDialog", () => ({
  ConfirmDialog: () => null,
  useConfirmDialog: () => ({
    confirm: vi.fn().mockResolvedValue(true),
    isOpen: false,
    config: {},
  }),
}));
vi.mock("../../../components/topics/TopicDetailView", () => ({
  TopicDetailView: ({ topic }: { topic: { name: string } }) => (
    <div>Detail {topic.name}</div>
  ),
}));
vi.mock("../../../components/topics/TopicList", () => ({
  TopicList: ({ topics, onDeleteTopic, onSelectTopic }: any) => (
    <div>
      {topics.map((topic: any) => (
        <div key={topic.id}>
          <span>{topic.name}</span>
          <button
            aria-label={`Delete ${topic.name}`}
            onClick={() => onDeleteTopic(topic.id)}
          >
            Delete {topic.name}
          </button>
          <button
            aria-label={`Select ${topic.name}`}
            onClick={() => onSelectTopic(topic)}
          >
            Select {topic.name}
          </button>
        </div>
      ))}
    </div>
  ),
}));

const mockTopics = [
  {
    id: "topic-1",
    name: "Machine Learning",
    description: "Notes about ML",
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    note_count: 5,
    paper_count: 2,
    idea_count: 1,
  },
  {
    id: "topic-2",
    name: "Data Science",
    description: "Data analysis notes",
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    note_count: 3,
    paper_count: 0,
    idea_count: 0,
  }
];

describe("TopicsView", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    demo.enabled = false;
    window.history.replaceState(null, "", "/topics");
    useAppStore.setState({
      user: { id: "test-user-id" } as any,
      selectedTopic: null,
      topics: Object.fromEntries(mockTopics.map((topic) => [topic.id, topic])),
    });

    (useTopics as any).mockReturnValue({
      topics: mockTopics,
      loading: false,
      quests: [],
      createTopic: vi.fn().mockResolvedValue({ id: "new-id", name: "New Topic" }),
      updateTopic: vi.fn().mockResolvedValue(true),
      deleteTopic: vi.fn().mockResolvedValue(true),
      upsertTopic: vi.fn().mockResolvedValue(true),
      removeTopic: vi.fn().mockResolvedValue(true),
    });
  });

  it("renders the topics view with empty state initially", () => {
    render(<TopicsView />);

    expect(screen.getByText("Topics")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 1, name: "Topics" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Machine Learning")).toBeInTheDocument();
    expect(screen.getByText("Data Science")).toBeInTheDocument();
    expect(screen.getByText("Select a topic")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Demo workspace" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Exit demo" })).not.toBeInTheDocument();
  });

  it("offers one demo exit with or without a topic selected", () => {
    demo.enabled = true;
    render(<TopicsView />);

    expect(screen.getByRole("region", { name: "Demo workspace" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Exit demo" })).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", { name: "Select Data Science" }));
    expect(screen.getByText("Detail Data Science")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Exit demo" })).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", { name: "Exit demo" }));
    expect(demo.exit).toHaveBeenCalledWith("/");
  });

  it("opens the topics index even when a first-run topic is still selected", async () => {
    window.history.replaceState(null, "", "/topics");
    useAppStore.setState({
      selectedTopic: {
        ...mockTopics[0],
        id: "topic-ai-agents",
        name: "AI Agents for Research",
      },
      topics: mockTopics,
    });

    render(<TopicsView />);

    expect(
      screen.getByRole("heading", { level: 1, name: "Topics" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Machine Learning")).toBeInTheDocument();
    await waitFor(() => {
      expect(useAppStore.getState().selectedTopic).toBeNull();
    });
  });

  it("allows creating a new topic", async () => {
    const mockCreateTopic = vi.fn().mockResolvedValue({ id: "new-id", name: "New Topic" });
    (useTopics as any).mockReturnValue({
      topics: mockTopics,
      loading: false,
      createTopic: mockCreateTopic,
      updateTopic: vi.fn(),
      deleteTopic: vi.fn(),
    });

    render(<TopicsView />);

    const addButton = screen.getByLabelText("New Topic");
    fireEvent.click(addButton);

    const input = screen.getByPlaceholderText("Topic name...");
    fireEvent.change(input, { target: { value: "New Topic" } });

    const form = input.closest('form');
    if (form) {
      fireEvent.submit(form);
    } else {
      const submitButton = screen.getByText("Add");
      fireEvent.click(submitButton);
    }

    await waitFor(() => {
      expect(mockCreateTopic).toHaveBeenCalledWith(expect.objectContaining({ name: "New Topic" }));
    });
  });

  it("hides a topic immediately after delete", async () => {
    const mockDeleteTopic = vi.fn().mockResolvedValue(true);
    (useTopics as any).mockReturnValue({
      topics: mockTopics,
      loading: false,
      createTopic: vi.fn(),
      updateTopic: vi.fn(),
      deleteTopic: mockDeleteTopic,
    });

    render(<TopicsView />);

    expect(screen.getByText("Machine Learning")).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText("Delete Machine Learning"));

    await waitFor(() => {
      expect(screen.queryByText("Machine Learning")).not.toBeInTheDocument();
    });
  });
});
