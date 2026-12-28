import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { IdeasBoard } from "../../components/ideas/IdeasBoard";
import { IdeaDetailView } from "../../components/entities/IdeaDetailView";
import { TooltipProvider } from "../../components/ui/tooltip";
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

vi.mock("lucide-react", () => {
  const iconStub = () => null;
  const icons = [
    "GripVertical",
    "Pin",
    "ArrowUp",
    "ArrowDown",
    "Plus",
    "Trash2",
    "Lightbulb",
    "X",
    "Search",
    "Download",
    "FileText",
    "Table",
    "FileJson",
    "ArrowUpDown",
    "ArrowLeft",
    "ArrowRight",
    "ListTodo",
    "Calendar",
    "TrendingUp",
    "Edit2",
    "Save",
    "Trash",
    "Loader",
    "PenLine",
    "AlertTriangle",
    "Database",
    "Archive",
    "ArchiveRestore",
    "CalendarClock",
    "BookOpen",
    "Link2",
    "Link2Off",
    "Pencil",
    "CheckCircle2",
  ];
  return Object.fromEntries(icons.map((name) => [name, iconStub]));
});

vi.mock("../../components/topics/TopicSelector", () => ({
  TopicSelector: () => <div data-testid="topic-selector" />,
}));

vi.mock("../../components/layout/OnboardingGuide", () => ({
  OnboardingGuide: () => <div data-testid="onboarding-guide" />,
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

const matureIdea: Idea = {
  ...seedIdea,
  id: "idea-2",
  title: "Mature Idea",
  description: "Mature idea description",
  stage: "Mature",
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

describe("Idea pipeline: promote to task (idea cards)", () => {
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
    render(<IdeasBoard />);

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
    render(<IdeasBoard />);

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
    render(<IdeasBoard />);
    fireEvent.click(screen.getByRole("button", { name: "Open task" }));
    expect(setSelectedTaskMock).toHaveBeenCalledWith(linkedTask);
    expect(window.location.pathname).toBe("/tasks/task-1");
    expect(createTaskMock).not.toHaveBeenCalled();
    expect(updateIdeaMock).not.toHaveBeenCalled();
  });

  it("does not create an unlinked task or advance the idea when the schema is unavailable", async () => {
    promotionAvailabilityMock.mockResolvedValueOnce({ error: new Error("missing column") });
    render(<IdeasBoard />);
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
    render(<IdeasBoard />);
    fireEvent.click(screen.getByRole("button", { name: "Promote to task" }));
    await waitFor(() => expect(setSelectedTaskMock).toHaveBeenCalledWith(linkedTask));
    expect(updateIdeaMock).not.toHaveBeenCalled();
    expect(toastErrorMock).not.toHaveBeenCalled();
  });

  it("does not advance the stage when task creation fails", async () => {
    createTaskMock.mockResolvedValueOnce(null);
    render(<IdeasBoard />);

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
    render(<IdeasBoard />);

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

describe("Idea pipeline: IdeaDetailView actions", () => {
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

  it("promotes from the detail view (task + stage advance)", async () => {
    render(
      <TooltipProvider delayDuration={0}>
        <IdeaDetailView idea={seedIdea} onUpdate={updateIdeaMock} />
      </TooltipProvider>,
    );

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
  });

  it("does not advance the stage in the detail view when task creation fails", async () => {
    createTaskMock.mockResolvedValueOnce(null);
    render(
      <TooltipProvider delayDuration={0}>
        <IdeaDetailView idea={seedIdea} onUpdate={updateIdeaMock} />
      </TooltipProvider>,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Promote to task" }),
    );

    await waitFor(() => {
      expect(toastErrorMock).toHaveBeenCalled();
    });
    expect(updateIdeaMock).not.toHaveBeenCalled();
  });

  it("hides Start writing for non-Mature ideas", () => {
    render(
      <TooltipProvider delayDuration={0}>
        <IdeaDetailView idea={seedIdea} onUpdate={updateIdeaMock} />
      </TooltipProvider>,
    );

    expect(
      screen.queryByRole("button", { name: "Start writing" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Promote to task" }),
    ).toBeInTheDocument();
  });

  it("shows Start writing only for Mature ideas", () => {
    render(
      <TooltipProvider delayDuration={0}>
        <IdeaDetailView idea={matureIdea} onUpdate={updateIdeaMock} />
      </TooltipProvider>,
    );

    expect(
      screen.getByRole("button", { name: "Start writing" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Promote to task" }),
    ).toBeInTheDocument();
  });

  it("start writing creates a draft note and writing task, then navigates", async () => {
    render(
      <TooltipProvider delayDuration={0}>
        <IdeaDetailView idea={matureIdea} onUpdate={updateIdeaMock} />
      </TooltipProvider>,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Start writing" }),
    );

    await waitFor(() => {
      expect(createNoteMock).toHaveBeenCalledWith({
        title: "Mature Idea",
        markdown_body: "# Mature Idea\n\n> Mature idea description\n",
        tags: ["draft"],
        linked_entity_ids: ["idea-2"],
      });
      expect(createTaskMock).toHaveBeenCalledWith({
        title: "Draft: Mature Idea",
        priority: "medium",
        category: "Writing",
        completed: false,
      });
      expect(setSelectedNoteMock).toHaveBeenCalledWith(mockNote);
      expect(setSelectedIdeaMock).toHaveBeenCalledWith(null);
      expect(window.location.pathname).toBe("/notes/note-1");
    });
  });

  it("does not create the writing task or navigate when note creation fails", async () => {
    createNoteMock.mockResolvedValueOnce(null);
    render(
      <TooltipProvider delayDuration={0}>
        <IdeaDetailView idea={matureIdea} onUpdate={updateIdeaMock} />
      </TooltipProvider>,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Start writing" }),
    );

    await waitFor(() => {
      expect(toastErrorMock).toHaveBeenCalled();
    });

    expect(createTaskMock).not.toHaveBeenCalled();
    expect(setSelectedNoteMock).not.toHaveBeenCalled();
    expect(window.location.pathname).toBe("/");
  });
});


describe("IdeaDetailView details", () => {
  beforeEach(() => {
    updateIdeaMock.mockReset().mockResolvedValue(true);
    createTaskMock.mockReset().mockResolvedValue(mockTask);
    createNoteMock.mockReset().mockResolvedValue(mockNote);
    invokeMock.mockReset();
    appendResearchMock.mockReset().mockResolvedValue(undefined);
    downloadFileMock.mockReset();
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
  });

  const renderDetail = (idea: Idea) =>
    render(
      <TooltipProvider delayDuration={0}>
        <IdeaDetailView idea={idea} onUpdate={updateIdeaMock} />
      </TooltipProvider>,
    );

  it("names the development stage selector and links its label", () => {
    renderDetail(seedIdea);
    fireEvent.click(screen.getByRole("button", { name: "Edit idea" }));
    const select = screen.getByRole("combobox", { name: "Development Stage" });
    expect(screen.getByText("Development Stage")).toHaveAttribute("for", select.id);
  });

  it("renders the description as safe Markdown and keeps literal text when editing", () => {
    const markdown = "# Plan\n\n1. First\n2. Second\n\n[Docs](https://example.com)\n\n<script>alert(1)</script><b>raw</b>";
    const { container } = renderDetail({ ...seedIdea, description: markdown });
    expect(screen.getByRole("heading", { name: "Plan" })).toBeInTheDocument();
    expect(container.querySelectorAll("ol > li")).toHaveLength(2);
    expect(screen.getByRole("link", { name: "Docs" })).toHaveAttribute("href", "https://example.com");
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("b")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Edit idea" }));
    expect(screen.getByRole("textbox", { name: "Idea description" })).toHaveValue(markdown);
  });

  it("keeps a typed title when the stage changes elsewhere", () => {
    const view = renderDetail(seedIdea);
    fireEvent.click(screen.getByRole("button", { name: "Edit idea" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Idea title" }), { target: { value: "Typed" } });
    view.rerender(
      <TooltipProvider delayDuration={0}>
        <IdeaDetailView idea={{ ...seedIdea, stage: "Developing" }} onUpdate={updateIdeaMock} />
      </TooltipProvider>,
    );
    expect(screen.getByRole("textbox", { name: "Idea title" })).toHaveValue("Typed");
    expect(screen.getByRole("combobox", { name: "Development Stage" })).toHaveValue("Developing");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  });

  it("downloads each export with a matching MIME type and extension", async () => {
    renderDetail(seedIdea);
    const cases = [
      ["Markdown", "text/markdown", ".md"],
      ["CSV", "text/csv", ".csv"],
      ["JSON", "application/json", ".json"],
    ] as const;
    for (const [label, mime, ext] of cases) {
      fireEvent.pointerDown(screen.getByRole("button", { name: "Export idea" }), {
        button: 0,
        ctrlKey: false,
      });
      fireEvent.click(await screen.findByRole("menuitem", { name: new RegExp(label, "i") }));
      const call = downloadFileMock.mock.calls.at(-1)!;
      expect(call[2]).toBe(mime);
      expect(call[1]).toMatch(new RegExp(`${ext.replace(".", "\\.")}$`));
    }
  });

  it("downloads the research brief only while the rendered idea owner is active", async () => {
    renderDetail(seedIdea);
    const open = () => fireEvent.pointerDown(screen.getByRole("button", { name: "Export idea" }), {
      button: 0, ctrlKey: false,
    });
    open();
    fireEvent.click(await screen.findByRole("menuitem", { name: "Research brief (.md)" }));
    expect(downloadFileMock).toHaveBeenCalledWith(
      expect.stringContaining("## Linked evidence"),
      expect.stringMatching(/-brief-.*\.md$/),
      "text/markdown",
    );
    open();
    Object.assign(useAppStoreMock, { getState: () => ({ ...defaultStore, user: { id: "new-owner" } }) });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Research brief (.md)" }));
    expect(downloadFileMock).toHaveBeenCalledTimes(1);
    expect(updateIdeaMock).not.toHaveBeenCalled();
  });

  it("sends only the research text to the guarded append after the provider replies", async () => {
    let resolveInvoke!: (value: unknown) => void;
    invokeMock.mockReturnValue(new Promise((resolve) => (resolveInvoke = resolve)));
    renderDetail(seedIdea);
    fireEvent.click(screen.getByRole("button", { name: "Deep research" }));
    fireEvent.click(await screen.findByRole("button", { name: "Search sources" }));
    // The author saves a new paragraph before the response arrives.
    setStore({
      ...defaultStore,
      ideas: [{ ...seedIdea, description: "Test idea description\n\nNew authored paragraph" }],
    });
    resolveInvoke({
      data: { data: { query: "q", summary: "s", suggestedKeywords: ["a"], reasoningSteps: ["s1"], papers: [
        { id: "S1", title: "Findings", year: 2024, citationCount: 1, authors: [], abstract: null },
      ] } },
      error: null,
    });
    fireEvent.click(await screen.findByRole("button", { name: "Save source list" }));
    await waitFor(() => expect(appendResearchMock).toHaveBeenCalledTimes(1));
    expect(appendResearchMock).toHaveBeenCalledWith(seedIdea.id, expect.stringContaining("Findings"));
    expect(appendResearchMock.mock.calls[0]?.[1]).not.toContain("New authored paragraph");
    expect(updateIdeaMock).not.toHaveBeenCalled();
  });
});
