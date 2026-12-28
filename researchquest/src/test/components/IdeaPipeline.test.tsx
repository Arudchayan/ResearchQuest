import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, fireEvent, waitFor } from "@testing-library/react";
import { useIdeaTaskPromotion } from "../../hooks/useIdeaTaskPromotion";
import { answerLeaving, leaveQuestion, UnsavedForm } from "../../lib/unsavedText";
import type { Idea, Task } from "../../types/database";

const {
  useIdeasMock,
  useTasksMock,
  useNotesMock,
  useAppStoreMock,
  updateIdeaMock,
  appendResearchMock,
  createTaskMock,
  createNoteMock,
  toastSuccessMock,
  toastErrorMock,
  setSelectedNoteMock,
  setSelectedTaskMock,
  findPromotedTaskMock,
  promotionAvailabilityMock,
  setSelectedIdeaMock,
  setCurrentViewMock,
  invokeMock,
  downloadFileMock,
} = vi.hoisted(() => ({
  invokeMock: vi.fn(),
  downloadFileMock: vi.fn(),
  useIdeasMock: vi.fn(),
  useTasksMock: vi.fn(),
  useNotesMock: vi.fn(),
  useAppStoreMock: vi.fn(),
  updateIdeaMock: vi.fn(),
  appendResearchMock: vi.fn(),
  createTaskMock: vi.fn(),
  createNoteMock: vi.fn(),
  toastSuccessMock: vi.fn(),
  toastErrorMock: vi.fn(),
  setSelectedNoteMock: vi.fn(),
  setSelectedTaskMock: vi.fn(),
  findPromotedTaskMock: vi.fn(),
  promotionAvailabilityMock: vi.fn(),
  setSelectedIdeaMock: vi.fn(),
  setCurrentViewMock: vi.fn(),
}));

vi.mock("../../store/appStore", () => ({
  useAppStore: useAppStoreMock,
}));

vi.mock("../../hooks/useIdeas", () => ({
  useIdeas: useIdeasMock,
}));

vi.mock("../../hooks/useTasks", () => ({
  useTasks: useTasksMock,
}));

vi.mock("../../lib/supabase", () => ({
  isDemoMode: false,
  supabase: {
    functions: { invoke: invokeMock },
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({ maybeSingle: findPromotedTaskMock }),
          limit: promotionAvailabilityMock,
        }),
      }),
    }),
  },
}));

vi.mock("../../hooks/useNotes", () => ({
  useNotes: useNotesMock,
}));

vi.mock("../../utils/export", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../utils/export")>()),
  downloadFile: downloadFileMock,
}));

vi.mock("sonner", () => ({
  toast: {
    success: toastSuccessMock,
    error: toastErrorMock,
    dismiss: vi.fn(),
  },
}));

vi.mock("../../components/topics/TopicSelector", () => ({
  TopicSelector: () => <div data-testid="topic-selector" />,
}));

const seedIdea: Idea = {
  id: "idea-1",
  user_id: "test-user-id",
  title: "Test Idea",
  description: "Test idea description",
  stage: "Seed",
  created_at: "2024-01-01T00:00:00Z",
  updated_at: "2024-01-01T00:00:00Z",
};


const mockTask = {
  id: "task-1",
  user_id: "test-user-id",
  title: "Test Idea",
  description: "Test idea description",
  priority: "medium" as const,
  category: "Research",
  completed: false,
  created_at: "2024-01-01T00:00:00Z",
  updated_at: "2024-01-01T00:00:00Z",
};

const mockNote = {
  id: "note-1",
  user_id: "test-user-id",
  title: "Mature Idea",
  markdown_body: "# Mature Idea\n",
  tags: ["draft"],
  created_at: "2024-01-01T00:00:00Z",
  updated_at: "2024-01-01T00:00:00Z",
};

const defaultStore = {
  ideas: [seedIdea],
  selectedIdea: null,
  setSelectedIdea: setSelectedIdeaMock,
  ideasLoading: false,
  user: { id: "test-user-id" },
  dataSyncErrors: {
    notes: null,
    papers: null,
    ideas: null,
  },
  tasks: [] as Task[],
  notes: [],
  papers: [],
  setSelectedNote: setSelectedNoteMock,
  setSelectedTask: setSelectedTaskMock,
  setCurrentView: setCurrentViewMock,
};

const setStore = (store: typeof defaultStore) => {
  useAppStoreMock.mockImplementation((selector: any) =>
    typeof selector === "function" ? selector(store) : store,
  );
  Object.assign(useAppStoreMock, {
    getState: () => store,
  });
};

setStore(defaultStore);

const promotePayload = {
  title: "Test Idea",
  description: seedIdea.description.slice(0, 1000),
  priority: "medium",
  category: "Research",
  completed: false,
  source_idea_id: seedIdea.id,
};

/** The list and the open idea both offer this as a menu item. */
function Promote() {
  const { byIdea, pendingIdeaId, promote } = useIdeaTaskPromotion(createTaskMock, updateIdeaMock);
  const [idea] = useAppStoreMock((state: typeof defaultStore) => state.ideas) as Idea[];
  return idea && (
    <button type="button" disabled={pendingIdeaId !== null} onClick={() => void promote(idea)}>
      {byIdea.has(idea.id) ? "Open task" : "Promote to task"}
    </button>
  );
}

describe("a task from an idea", () => {
  beforeEach(() => {
    updateIdeaMock.mockReset().mockResolvedValue(true);
    createTaskMock.mockReset().mockResolvedValue(mockTask);
    findPromotedTaskMock.mockReset().mockResolvedValue({ data: null });
    promotionAvailabilityMock.mockReset().mockResolvedValue({ error: null });
    setSelectedTaskMock.mockReset();
    createNoteMock.mockReset().mockResolvedValue(mockNote);
    toastSuccessMock.mockReset();
    toastErrorMock.mockReset();
    setSelectedNoteMock.mockReset();
    setSelectedIdeaMock.mockReset();
    setCurrentViewMock.mockReset();
    useIdeasMock.mockReturnValue({
      createIdea: vi.fn(),
      updateIdea: updateIdeaMock,
      appendResearch: appendResearchMock,
      deleteIdea: vi.fn(),
      restoreIdea: vi.fn(),
    });
    useTasksMock.mockReturnValue({ createTask: createTaskMock });
    useNotesMock.mockReturnValue({ createNote: createNoteMock });
    setStore(defaultStore);
    window.history.replaceState(null, "", "/");
  });

  it("creates a task and advances the idea one stage", async () => {
    render(<Promote />);

    fireEvent.click(
      screen.getByRole("button", { name: "Promote to task" }),
    );

    await waitFor(() => {
      expect(createTaskMock).toHaveBeenCalledWith(promotePayload);
      expect(updateIdeaMock).toHaveBeenCalledWith(
        "idea-1",
        { stage: "Developing" },
        "Seed",
      );
    });

    expect(setSelectedIdeaMock).not.toHaveBeenCalled();
  });

  it("truncates long descriptions to 1000 chars when promoting", async () => {
    const longDescription = "x".repeat(1500);
    const longIdea: Idea = {
      ...seedIdea,
      id: "idea-3",
      title: "Long Idea",
      description: longDescription,
    };
    setStore({ ...defaultStore, ideas: [longIdea] });
    render(<Promote />);

    fireEvent.click(
      screen.getByRole("button", { name: "Promote to task" }),
    );

    await waitFor(() => {
      expect(createTaskMock).toHaveBeenCalledWith({
        title: "Long Idea",
        description: longDescription.slice(0, 1000),
        priority: "medium",
        category: "Research",
        completed: false,
        source_idea_id: longIdea.id,
      });
    });
  });

  it("opens the currently linked task after reload without creating another", () => {
    const linkedTask = { ...mockTask, title: "Renamed task", source_idea_id: seedIdea.id };
    setStore({ ...defaultStore, tasks: [linkedTask] });
    render(<Promote />);
    fireEvent.click(screen.getByRole("button", { name: "Open task" }));
    expect(setSelectedTaskMock).toHaveBeenCalledWith(linkedTask);
    expect(window.location.pathname).toBe("/tasks/task-1");
    expect(createTaskMock).not.toHaveBeenCalled();
    expect(updateIdeaMock).not.toHaveBeenCalled();
  });

  it("asks about unsaved text before it leaves the idea for its task", () => {
    setStore({ ...defaultStore, tasks: [{ ...mockTask, source_idea_id: seedIdea.id }] });
    render(<><Promote /><UnsavedForm form={{ label: "idea", save: () => Promise.resolve() }} /></>);
    fireEvent.click(screen.getByRole("button", { name: "Open task" }));
    expect(leaveQuestion()?.forms.map(({ label }) => label)).toEqual(["idea"]);
    expect(setSelectedIdeaMock).not.toHaveBeenCalled();
    act(() => answerLeaving(true));
    expect(setSelectedIdeaMock).toHaveBeenCalledWith(null);
  });

  it("does not create an unlinked task or advance the idea when the schema is unavailable", async () => {
    promotionAvailabilityMock.mockResolvedValueOnce({ error: new Error("missing column") });
    render(<Promote />);
    fireEvent.click(screen.getByRole("button", { name: "Promote to task" }));
    await waitFor(() => expect(toastErrorMock).toHaveBeenCalledWith(expect.stringContaining("Idea promotion is unavailable")));
    expect(createTaskMock).not.toHaveBeenCalled();
    expect(updateIdeaMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Promote to task" }));
    await waitFor(() => expect(createTaskMock).toHaveBeenCalledTimes(1));
    expect(createTaskMock).toHaveBeenCalledWith(expect.objectContaining({ source_idea_id: seedIdea.id }));
  });

  it("opens the existing task when another browser wins the insert race", async () => {
    const linkedTask = { ...mockTask, source_idea_id: seedIdea.id };
    createTaskMock.mockResolvedValueOnce(null);
    findPromotedTaskMock.mockResolvedValueOnce({ data: linkedTask });
    render(<Promote />);
    fireEvent.click(screen.getByRole("button", { name: "Promote to task" }));
    await waitFor(() => expect(setSelectedTaskMock).toHaveBeenCalledWith(linkedTask));
    expect(updateIdeaMock).not.toHaveBeenCalled();
    expect(toastErrorMock).not.toHaveBeenCalled();
  });

  it("does not advance the stage when task creation fails", async () => {
    createTaskMock.mockResolvedValueOnce(null);
    render(<Promote />);

    fireEvent.click(
      screen.getByRole("button", { name: "Promote to task" }),
    );

    await waitFor(() => {
      expect(toastErrorMock).toHaveBeenCalled();
    });

    expect(updateIdeaMock).not.toHaveBeenCalled();
    expect(toastSuccessMock).not.toHaveBeenCalled();
  });

  it("disables the promote button while the operation is in flight", async () => {
    let resolveTask: ((value: unknown) => void) | undefined;
    createTaskMock.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveTask = resolve;
      }),
    );
    render(<Promote />);

    const promoteButton = screen.getByRole("button", {
      name: "Promote to task",
    });
    fireEvent.click(promoteButton);
    expect(promoteButton).toBeDisabled();

    resolveTask?.(mockTask);
    await waitFor(() => {
      expect(promoteButton).not.toBeDisabled();
    });
  });
});
