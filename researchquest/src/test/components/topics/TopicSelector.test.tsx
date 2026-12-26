import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "../../mocks/supabase";

const useTopicsMock = vi.fn();

vi.mock("../../../hooks/useTopics", () => ({
  useTopics: useTopicsMock,
}));

const { TopicSelector } =
  await import("../../../components/topics/TopicSelector");
const { mockSupabaseClient } = await import("../../mocks/supabase");

describe("TopicSelector", () => {
  beforeEach(() => {
    useTopicsMock.mockReset();
    mockSupabaseClient.auth.getUser.mockResolvedValue({
      data: { user: { id: "user-1" } },
      error: null,
    });
  });

  it("loads existing topic links and displays them as chips", async () => {
    const attachMock = vi.fn().mockResolvedValue(true);
    const detachMock = vi.fn().mockResolvedValue(true);
    const getIdsMock = vi.fn().mockResolvedValue(["topic-1"]);

    useTopicsMock.mockReturnValue({
      topics: [
        {
          id: "topic-1",
          user_id: "user-1",
          name: "Data Cleaning",
          description: "",
          note_count: 0,
          paper_count: 0,
          idea_count: 0,
          created_at: "2024-01-01T00:00:00Z",
          updated_at: "2024-01-01T00:00:00Z",
        },
        {
          id: "topic-2",
          user_id: "user-1",
          name: "Modeling",
          description: "",
          note_count: 0,
          paper_count: 0,
          idea_count: 0,
          created_at: "2024-01-02T00:00:00Z",
          updated_at: "2024-01-02T00:00:00Z",
        },
      ],
      loading: false,
      attachTopicToEntity: attachMock,
      detachTopicFromEntity: detachMock,
      getTopicIdsForEntity: getIdsMock,
      createTopic: vi.fn(),
    });

    render(<TopicSelector entityId="note-1" entityType="note" />);

    await waitFor(() => {
      expect(getIdsMock).toHaveBeenCalledWith("note-1", "note");
      expect(screen.getByText("Data Cleaning")).toBeInTheDocument();
    });

    const removeButton = screen.getByRole("button", {
      name: /remove data cleaning/i,
    });
    await userEvent.click(removeButton);

    expect(detachMock).toHaveBeenCalledWith("topic-1", "note-1", "note");
  });

  it("allows selecting an available topic and creating a new one", async () => {
    const attachMock = vi.fn().mockResolvedValue(true);
    const createTopicMock = vi.fn().mockResolvedValue({
      id: "topic-3",
      user_id: "user-1",
      name: "Visualization",
      description: null,
      note_count: 0,
      paper_count: 0,
      idea_count: 0,
      created_at: "2024-01-03T00:00:00Z",
      updated_at: "2024-01-03T00:00:00Z",
    });

    useTopicsMock.mockReturnValue({
      topics: [
        {
          id: "topic-1",
          user_id: "user-1",
          name: "Data Cleaning",
          description: "",
          note_count: 0,
          paper_count: 0,
          idea_count: 0,
          created_at: "2024-01-01T00:00:00Z",
          updated_at: "2024-01-01T00:00:00Z",
        },
        {
          id: "topic-2",
          user_id: "user-1",
          name: "Modeling",
          description: "",
          note_count: 0,
          paper_count: 0,
          idea_count: 0,
          created_at: "2024-01-02T00:00:00Z",
          updated_at: "2024-01-02T00:00:00Z",
        },
      ],
      loading: false,
      attachTopicToEntity: attachMock,
      detachTopicFromEntity: vi.fn(),
      getTopicIdsForEntity: vi.fn().mockResolvedValue([]),
      createTopic: createTopicMock,
    });

    render(<TopicSelector entityId="note-1" entityType="note" />);

    await userEvent.click(screen.getByRole("button", { name: "Add topic" }));
    const picker = screen.getByRole("combobox");
    await userEvent.type(picker, "model");
    await userEvent.click(screen.getByRole("option", { name: /Modeling/ }));
    expect(attachMock).toHaveBeenCalledWith("topic-2", "note-1", "note");

    const input = screen.getByLabelText("Create and link new topic");
    await userEvent.type(input, "Visualization");
    const addButton = screen.getByRole("button", { name: "Add" });
    await userEvent.click(addButton);

    await waitFor(() => {
      expect(createTopicMock).toHaveBeenCalledWith({ name: "Visualization" });
      expect(attachMock).toHaveBeenCalledWith("topic-3", "note-1", "note");
    });
  });
  it("keeps a created topic pending and retries only the same attachment", async () => {
    const createTopic = vi.fn().mockResolvedValue({ id: "new-topic", name: "Field Methods" });
    let finishRetry!: (result: boolean) => void;
    const retryResult = new Promise<boolean>((resolve) => { finishRetry = resolve; });
    const attachTopicToEntity = vi.fn().mockResolvedValueOnce(false).mockReturnValueOnce(retryResult);
    useTopicsMock.mockReturnValue({
      topics: [{ id: "new-topic", name: "Field Methods" }],
      loading: false,
      attachTopicToEntity,
      detachTopicFromEntity: vi.fn(),
      getTopicIdsForEntity: vi.fn().mockResolvedValue([]),
      createTopic,
    });

    render(<TopicSelector entityId="note-1" entityType="note" />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Add topic" }));
    await user.type(screen.getByLabelText("Create and link new topic"), "Field Methods");
    // The mocked list already holds the name, so the button reads as a deliberate duplicate.
    await user.click(screen.getByRole("button", { name: "Create anyway" }));

    const retry = await screen.findByRole("button", { name: "Retry attachment" });
    expect(screen.getByText(/Field Methods.*not linked/i)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Remove Field Methods" })).not.toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "Field Methods" })).not.toBeInTheDocument();
    expect(retry).toHaveFocus();
    await user.keyboard("{Enter}{Enter}");
    expect(retry).toHaveAttribute("aria-disabled", "true");
    expect(attachTopicToEntity).toHaveBeenCalledTimes(2);
    await act(async () => { finishRetry(true); });

    await waitFor(() => expect(retry).not.toBeInTheDocument());
    expect(attachTopicToEntity.mock.calls).toEqual([
      ["new-topic", "note-1", "note"], ["new-topic", "note-1", "note"],
    ]);
    expect(createTopic).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Remove Field Methods" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Done" })).toHaveFocus();
  });

  it("does not attach a late-created topic after moving to another record", async () => {
    let finishCreate!: (result: { id: string; name: string }) => void;
    const pendingCreate = new Promise<{ id: string; name: string }>((resolve) => { finishCreate = resolve; });
    const createTopic = vi.fn().mockReturnValue(pendingCreate);
    const attachTopicToEntity = vi.fn();
    useTopicsMock.mockReturnValue({
      topics: [],
      loading: false,
      attachTopicToEntity,
      detachTopicFromEntity: vi.fn(),
      getTopicIdsForEntity: vi.fn().mockResolvedValue([]),
      createTopic,
    });

    const { rerender } = render(<TopicSelector entityId="note-1" entityType="note" />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Add topic" }));
    await user.type(screen.getByLabelText("Create and link new topic"), "Field Methods");
    await user.click(screen.getByRole("button", { name: "Add", exact: true }));
    expect(createTopic).toHaveBeenCalledOnce();
    rerender(<TopicSelector entityId="note-2" entityType="note" />);
    await act(async () => { finishCreate({ id: "new-topic", name: "Field Methods" }); });
    expect(attachTopicToEntity).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Retry attachment" })).not.toBeInTheDocument();
  });

  it("offers to link the existing topic instead of creating a variant", async () => {
    const attachTopicToEntity = vi.fn().mockResolvedValue(true);
    const createTopic = vi.fn();
    useTopicsMock.mockReturnValue({
      topics: [{ id: "topic-1", name: "Data Cleaning", created_at: "2024-01-01T00:00:00Z" }],
      loading: false,
      attachTopicToEntity,
      detachTopicFromEntity: vi.fn(),
      getTopicIdsForEntity: vi.fn().mockResolvedValue([]),
      createTopic,
    });

    render(<TopicSelector entityId="note-1" entityType="note" />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Add topic" }));
    await user.type(screen.getByLabelText("Create and link new topic"), "data  cleaning");
    await user.click(screen.getByRole("button", { name: "Link “Data Cleaning”" }));

    expect(attachTopicToEntity).toHaveBeenCalledWith("topic-1", "note-1", "note");
    expect(createTopic).not.toHaveBeenCalled();
    expect(await screen.findByRole("button", { name: "Remove Data Cleaning" })).toBeVisible();
  });
});
