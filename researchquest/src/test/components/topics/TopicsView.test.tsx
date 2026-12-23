import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import { TopicsView } from "../../../components/topics/TopicsView";
import { useAppStore } from "../../../store/appStore";
import { useTopics } from "../../../hooks/useTopics";

const demo = vi.hoisted(() => ({ enabled: false, exit: vi.fn() }));
const confirmSpy = vi.hoisted(() => vi.fn());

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
    confirm: confirmSpy,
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
    confirmSpy.mockResolvedValue(true);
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
      fetchTopicById: vi.fn().mockResolvedValue("found"),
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
      fetchTopicById: vi.fn(),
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
      fetchTopicById: vi.fn(),
      deleteTopic: mockDeleteTopic,
    });

    render(<TopicsView />);

    expect(screen.getByText("Machine Learning")).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText("Delete Machine Learning"));

    await waitFor(() => {
      expect(screen.queryByText("Machine Learning")).not.toBeInTheDocument();
    });
  });

  it("confirms with the current link counts and keeps the topic when cancelled", async () => {
    confirmSpy.mockResolvedValue(false);
    const fetchTopicById = vi.fn(async () => {
      useAppStore.setState({ topics: [{ ...mockTopics[0]!, user_id: "test-user-id", note_count: 3, paper_count: 2, idea_count: 1 }] });
    });
    const deleteTopic = vi.fn();
    vi.mocked(useTopics).mockReturnValue({ topics: mockTopics, loading: false, fetchTopicById, deleteTopic } as unknown as ReturnType<typeof useTopics>);
    render(<TopicsView />);
    await act(async () => { fireEvent.click(screen.getByLabelText("Delete Machine Learning")); });
    expect(confirmSpy).toHaveBeenCalledWith(expect.objectContaining({
      message: expect.stringContaining("links to 3 notes, 2 papers and 1 idea. The notes, papers and ideas themselves are kept."),
    }));
    expect(screen.getByText("Machine Learning")).toBeInTheDocument();
    expect(deleteTopic).not.toHaveBeenCalled();
  });

  it("waits for a slow lookup before calling a linked topic unavailable", async () => {
    let finish!: (result: "missing") => void;
    const fetchTopicById = vi.fn(() => new Promise<"missing">((resolve) => { finish = resolve; }));
    vi.mocked(useTopics).mockReturnValue({ topics: [], loading: false, fetchTopicById } as unknown as ReturnType<typeof useTopics>);
    useAppStore.setState({ topics: [] });
    window.history.replaceState(null, "", "/topics/gone");
    render(<TopicsView />);
    expect(fetchTopicById).toHaveBeenCalledWith("gone");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await act(async () => { finish("missing"); });
    expect(screen.getByRole("alert")).toHaveTextContent("Topic unavailable");
    fireEvent.click(screen.getByRole("button", { name: "Back to topics" }));
    expect(window.location.pathname).toBe("/topics");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("closes a listed topic that turns out to be removed", async () => {
    const fetchTopicById = vi.fn().mockResolvedValue("missing");
    vi.mocked(useTopics).mockReturnValue({ topics: mockTopics, loading: false, fetchTopicById } as unknown as ReturnType<typeof useTopics>);
    useAppStore.setState({ topics: [{ ...mockTopics[0]!, user_id: "test-user-id" }] });
    window.history.replaceState(null, "", "/topics/topic-1");
    await act(async () => { render(<TopicsView />); });
    expect(screen.queryByText("Detail Machine Learning")).not.toBeInTheDocument();
    expect(useAppStore.getState().topics).toHaveLength(0);
    expect(screen.getByRole("alert")).toHaveTextContent("Topic unavailable");
  });

  describe("pending deletion after the undo window", () => {
    const useTopicsMock = (value: unknown) =>
      vi.mocked(useTopics).mockReturnValue(value as ReturnType<typeof useTopics>);
    const hook = (topics: typeof mockTopics, deleteTopic: () => Promise<boolean>) => ({
      topics,
      loading: false,
      createTopic: vi.fn(),
      updateTopic: vi.fn(),
      fetchTopicById: vi.fn(),
      deleteTopic,
    });
    async function setup(deleteTopic: () => Promise<boolean>) {
      useTopicsMock(hook(mockTopics, deleteTopic));
      const view = render(<TopicsView />);
      await act(async () => { fireEvent.click(screen.getByLabelText("Delete Machine Learning")); });
      expect(screen.queryByText("Machine Learning")).not.toBeInTheDocument();
      return { view, deleteTopic };
    }

    it("keeps the topic hidden while the deletion request is in flight", async () => {
      vi.useFakeTimers();
      try {
        let finish!: (ok: boolean) => void;
        const deleteTopic = vi.fn(() => new Promise<boolean>((resolve) => { finish = resolve; }));
        const { view } = await setup(deleteTopic);
        await act(async () => { await vi.advanceTimersByTimeAsync(6100); });
        expect(deleteTopic).toHaveBeenCalledTimes(1);
        expect(screen.queryByText("Machine Learning")).not.toBeInTheDocument();
        // A successful delete drops the row from the store as it resolves.
        useTopicsMock(
          hook(mockTopics.filter((topic) => topic.name !== "Machine Learning"), deleteTopic),
        );
        await act(async () => { finish(true); });
        view.rerender(<TopicsView />);
        expect(screen.queryByText("Machine Learning")).not.toBeInTheDocument();
      } finally {
        vi.useRealTimers();
      }
    });

    it("keeps the undo window open when the delete function changes identity", async () => {
      const first = vi.fn().mockResolvedValue(true);
      const { view } = await setup(first);
      const second = vi.fn().mockResolvedValue(true);
      useTopicsMock(hook(mockTopics, second));
      view.rerender(<TopicsView />);
      expect(first).not.toHaveBeenCalled();
      expect(second).not.toHaveBeenCalled();
      // Leaving the view ends the window.
      view.unmount();
      expect(second).toHaveBeenCalledWith("topic-1");
    });

    it("restores the topic only when the deletion fails", async () => {
      vi.useFakeTimers();
      try {
        let finish!: (ok: boolean) => void;
        await setup(vi.fn(() => new Promise<boolean>((resolve) => { finish = resolve; })));
        await act(async () => { await vi.advanceTimersByTimeAsync(6100); });
        expect(screen.queryByText("Machine Learning")).not.toBeInTheDocument();
        await act(async () => { finish(false); });
        expect(screen.getByText("Machine Learning")).toBeInTheDocument();
      } finally {
        vi.useRealTimers();
      }
    });
  });
});
