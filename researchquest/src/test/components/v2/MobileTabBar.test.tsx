import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MobileTabBar } from "../../../components/layout/v2/MobileTabBar";
import { subscribeAddPaper } from "../../../lib/paperShareTarget";
import { useAppStore } from "../../../store/appStore";

const mocks = {
  createNote: vi.fn(),
  createIdea: vi.fn(),
  createTask: vi.fn(),
};

const hookArgs: {
  useNotes?: unknown[];
  useIdeas?: unknown[];
  useTasks?: unknown[];
} = {};

vi.mock("../../../hooks/useNotes", () => ({
  useNotes: (...args: unknown[]) => {
    hookArgs.useNotes = args;
    return { createNote: mocks.createNote };
  },
}));

vi.mock("../../../hooks/useIdeas", () => ({
  useIdeas: (...args: unknown[]) => {
    hookArgs.useIdeas = args;
    return { createIdea: mocks.createIdea };
  },
}));

vi.mock("../../../hooks/useTasks", () => ({
  useTasks: (...args: unknown[]) => {
    hookArgs.useTasks = args;
    return { createTask: mocks.createTask };
  },
}));

describe("MobileTabBar (v2)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.history.replaceState(null, "", "/");
    mocks.createNote.mockResolvedValue({ id: "note-new", title: "Untitled" });
    mocks.createIdea.mockResolvedValue({ id: "idea-new", title: "Untitled Idea" });
    mocks.createTask.mockResolvedValue({ id: "task-new", title: "Untitled Task" });
    useAppStore.setState({
      currentView: "notes",
      setSelectedNote: vi.fn(),
      setSelectedIdea: vi.fn(),
      setSelectedTask: vi.fn(),
      user: { id: "test-user" } as never,
    });
    vi.spyOn(window.history, "pushState");
  });

  const renderTabBar = () => render(<MobileTabBar />);

  it("renders Today, Tasks, Focus, Library, and a FAB", () => {
    renderTabBar();

    const nav = screen.getByRole("navigation", { name: "Primary" });
    expect(nav).toBeInTheDocument();

    const todayLink = screen.getByText("Today").closest("a");
    expect(todayLink).toHaveAttribute("href", "/");
    const tasksLink = screen.getByText("Tasks").closest("a");
    expect(tasksLink).toHaveAttribute("href", "/tasks");
    const focusLink = screen.getByText("Focus").closest("a");
    expect(focusLink).toHaveAttribute("href", "/focus");

    expect(screen.getByRole("button", { name: "Library" })).toBeInTheDocument();
    const fab = screen.getByRole("button", { name: "Quick add" });
    expect(fab).toHaveAttribute("aria-haspopup", "dialog");
  });

  it("marks the active tab with aria-current", () => {
    useAppStore.setState({ currentView: "tasks" });
    renderTabBar();

    const tasksLink = screen.getByText("Tasks").closest("a");
    expect(tasksLink).toHaveAttribute("aria-current", "page");

    const todayLink = screen.getByText("Today").closest("a");
    expect(todayLink).not.toHaveAttribute("aria-current");
  });

  it("navigates on tab click", () => {
    renderTabBar();

    const focusLink = screen.getByText("Focus").closest("a");
    expect(focusLink).toBeInTheDocument();

    fireEvent.click(focusLink!);

    expect(useAppStore.getState().currentView).toBe("focus");
    expect(window.history.pushState).toHaveBeenCalledWith(expect.anything(), "", "/focus");
  });

  it("allows default behavior when modifier keys are pressed (Ctrl+Click)", () => {
    renderTabBar();

    const tasksLink = screen.getByText("Tasks").closest("a");
    expect(tasksLink).toBeInTheDocument();

    fireEvent.click(tasksLink!, { ctrlKey: true });

    expect(useAppStore.getState().currentView).toBe("notes");
    expect(window.history.pushState).not.toHaveBeenCalled();
  });

  it("opens the library sheet and navigates to a library view", async () => {
    renderTabBar();

    fireEvent.click(screen.getByRole("button", { name: "Library" }));
    const dialog = await screen.findByRole("dialog", { name: "Library" });
    expect(dialog).toHaveAttribute("aria-modal", "true");

    const notes = screen.getByRole("link", { name: "Notes" });
    expect(notes).toHaveAttribute("aria-current", "page");
    fireEvent.click(notes);
    expect(useAppStore.getState().currentView).toBe("notes");
    expect(window.history.pushState).toHaveBeenCalledWith(expect.anything(), "", "/notes");
  });

  it("offers Feeds in the library sheet", async () => {
    renderTabBar();
    fireEvent.click(screen.getByRole("button", { name: "Library" }));
    await screen.findByRole("dialog", { name: "Library" });
    expect(screen.getByRole("link", { name: "Feeds" })).toHaveAttribute("href", "/feeds");
    expect(screen.getByRole("link", { name: "Topics" })).toHaveAttribute("href", "/topics");
  });

  it("opens the quick-add sheet and focuses the first item", async () => {
    renderTabBar();

    fireEvent.click(screen.getByRole("button", { name: "Quick add" }));

    const dialog = await screen.findByRole("dialog", { name: "Quick add" });
    expect(dialog).toHaveAttribute("aria-modal", "true");

    expect(within(dialog).getAllByRole("button").map((button) => button.textContent).filter(Boolean))
      .toEqual(["Add paper", "New note", "New idea", "New task"]);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Add paper" })).toHaveFocus(),
    );
  });

  it("asks Papers for its add form, even when Papers is not open yet", async () => {
    renderTabBar();
    fireEvent.click(screen.getByRole("button", { name: "Quick add" }));
    fireEvent.click(await screen.findByRole("button", { name: "Add paper" }));
    expect(useAppStore.getState().currentView).toBe("papers");
    const open = vi.fn();
    subscribeAddPaper(open)();
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("opens the task composer from the sheet without creating a placeholder task", async () => {
    renderTabBar();

    fireEvent.click(screen.getByRole("button", { name: "Quick add" }));
    await screen.findByRole("dialog", { name: "Quick add" });

    fireEvent.click(screen.getByRole("button", { name: "New task" }));

    expect(mocks.createTask).not.toHaveBeenCalled();
    expect(useAppStore.getState().setSelectedTask).not.toHaveBeenCalled();
    expect(useAppStore.getState().currentView).toBe("tasks");
    expect(window.history.pushState).toHaveBeenCalledWith(expect.anything(), "", "/tasks?new=1");
    expect(screen.queryByRole("dialog", { name: "Quick add" })).not.toBeInTheDocument();
  });

  it("creates a real note from the sheet and deep-links to it", async () => {
    renderTabBar();

    fireEvent.click(screen.getByRole("button", { name: "Quick add" }));
    await screen.findByRole("dialog", { name: "Quick add" });

    fireEvent.click(screen.getByRole("button", { name: "New note" }));

    await waitFor(() => {
      expect(mocks.createNote).toHaveBeenCalledWith({ markdown_body: "" });
    });
    expect(useAppStore.getState().setSelectedNote).toHaveBeenCalledWith(
      expect.objectContaining({ id: "note-new" }),
    );
    expect(useAppStore.getState().currentView).toBe("notes");
    expect(window.history.pushState).toHaveBeenCalledWith(
      expect.anything(),
      "",
      "/notes/note-new",
    );
  });

  it("opens the idea composer from the sheet without creating a placeholder idea", async () => {
    renderTabBar();

    fireEvent.click(screen.getByRole("button", { name: "Quick add" }));
    await screen.findByRole("dialog", { name: "Quick add" });

    fireEvent.click(screen.getByRole("button", { name: "New idea" }));

    expect(mocks.createIdea).not.toHaveBeenCalled();
    expect(useAppStore.getState().currentView).toBe("ideas");
    expect(window.history.pushState).toHaveBeenCalledWith(expect.anything(), "", "/ideas?new=1");
  });

  it("wires the note hook with the current user", () => {
    renderTabBar();

    expect(hookArgs.useNotes?.[0]).toBe("test-user");
  });

  it("keeps the sheet open for a retry when note creation fails", async () => {
    mocks.createNote.mockResolvedValueOnce(null);
    renderTabBar();

    fireEvent.click(screen.getByRole("button", { name: "Quick add" }));
    await screen.findByRole("dialog", { name: "Quick add" });

    fireEvent.click(screen.getByRole("button", { name: "New note" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Try again.");
    expect(useAppStore.getState().setSelectedNote).not.toHaveBeenCalled();
    expect(useAppStore.getState().currentView).toBe("notes");
    expect(window.history.pushState).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "New note" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(mocks.createNote).toHaveBeenCalledTimes(2);
    expect(window.history.pushState).toHaveBeenCalledWith(expect.anything(), "", "/notes/note-new");
  });

  it("closes the sheet with Escape and restores FAB focus", async () => {
    renderTabBar();

    fireEvent.click(screen.getByRole("button", { name: "Quick add" }));
    await screen.findByRole("dialog", { name: "Quick add" });

    fireEvent.keyDown(document, { key: "Escape" });

    expect(
      screen.queryByRole("dialog", { name: "Quick add" }),
    ).not.toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Quick add" })).toHaveFocus(),
    );
  });

  it("closes the sheet from the close button", async () => {
    renderTabBar();

    fireEvent.click(screen.getByRole("button", { name: "Quick add" }));
    await screen.findByRole("dialog", { name: "Quick add" });

    fireEvent.click(screen.getByRole("button", { name: "Close quick add" }));

    expect(
      screen.queryByRole("dialog", { name: "Quick add" }),
    ).not.toBeInTheDocument();
  });

  it("blocks duplicate submissions and hides background navigation while creating", async () => {
    let finishCreate!: (note: { id: string }) => void;
    mocks.createNote.mockReturnValueOnce(new Promise((resolve) => { finishCreate = resolve; }));
    renderTabBar();

    fireEvent.click(screen.getByRole("button", { name: "Quick add" }));
    await screen.findByRole("dialog", { name: "Quick add" });
    const createButton = screen.getByRole("button", { name: "New note" });

    fireEvent.click(createButton);
    expect(screen.getByRole("status")).toHaveTextContent("Creating…");
    fireEvent.click(createButton);
    expect(mocks.createNote).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("navigation", { name: "Primary" })).not.toBeInTheDocument();

    finishCreate({ id: "note-new" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
});
