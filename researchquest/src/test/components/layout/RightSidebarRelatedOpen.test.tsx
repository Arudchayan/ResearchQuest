import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RightSidebar } from "../../../components/layout/RightSidebar";
import { TooltipProvider } from "../../../components/ui/tooltip";
import { useAppStore } from "../../../store/appStore";

const read = vi.hoisted(() => vi.fn());
vi.mock("../../../lib/libraryQueries", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../lib/libraryQueries")>()),
  selectLibraryItem: read,
}));
vi.mock("../../../hooks/useBacklinks", () => ({
  useBacklinks: () => ({ backlinks: [], loading: false }),
}));
vi.mock("../../../hooks/useRelatedItems", () => ({
  useRelatedItems: () => ({
    relatedItems: ["first", "second"].map((id) => ({ id, type: "idea", title: id, sharedTopics: 1, topics: [] })),
    loading: false,
    error: false,
    unavailableTypes: [],
    refresh: vi.fn(),
  }),
}));

type Result = { data: unknown; error: unknown; status?: number };

function deferred() {
  let resolve!: (result: Result) => void;
  const promise = new Promise<Result>((done) => { resolve = done; });
  return { promise, resolve: (result: Result) => act(async () => { resolve(result); }) };
}

const found = (id: string): Result => ({ data: { id, user_id: "user-1", title: id }, error: null, status: 200 });
const link = (title: string) => screen.getByRole("link", { name: `Navigate to idea ${title}` });

describe("RightSidebar related record links", () => {
  beforeEach(() => {
    read.mockReset();
    window.history.replaceState(null, "", "/papers/paper-1");
    useAppStore.setState({
      user: { id: "user-1" } as never,
      isRightSidebarOpen: true,
      currentView: "papers",
      selectedPaper: { id: "paper-1", title: "Origin" } as never,
      selectedNote: null,
      selectedIdea: null,
    });
    render(<TooltipProvider><RightSidebar /></TooltipProvider>);
  });

  it("points at the record and leaves modified clicks to the browser", () => {
    expect(link("first")).toHaveAttribute("href", "/ideas/first");
    for (const modifier of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }]) {
      // fireEvent returns false only when a handler called preventDefault.
      expect(fireEvent.click(link("first"), modifier)).toBe(true);
    }
    expect(read).not.toHaveBeenCalled();
  });

  it("keeps the latest choice when an earlier read finishes last", async () => {
    const first = deferred();
    const second = deferred();
    read.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    fireEvent.click(link("first"));
    fireEvent.click(link("second"));
    await second.resolve(found("second"));
    await first.resolve(found("first"));
    expect(window.location.pathname).toBe("/ideas/second");
    expect(useAppStore.getState().selectedIdea?.id).toBe("second");
  });

  it("drops a result after the reader has moved elsewhere", async () => {
    const pending = deferred();
    read.mockReturnValueOnce(pending.promise);
    fireEvent.click(link("first"));
    window.history.pushState(null, "", "/tasks");
    await pending.resolve(found("first"));
    expect(window.location.pathname).toBe("/tasks");
    expect(useAppStore.getState().selectedIdea).toBeNull();
  });

  it("announces a slow open and reports an inaccessible record without moving", async () => {
    const pending = deferred();
    read.mockReturnValueOnce(pending.promise);
    fireEvent.click(link("first"));
    expect(link("first")).toHaveAttribute("aria-busy", "true");
    expect(screen.getByText("Opening idea first…")).toHaveAttribute("role", "status");
    await pending.resolve({ data: null, error: null, status: 200 });
    expect(screen.getByRole("alert")).toHaveTextContent("removed or you don’t have access");
    expect(window.location.pathname).toBe("/papers/paper-1");
  });

  it("offers Retry after a transient failure", async () => {
    read
      .mockResolvedValueOnce({ data: null, error: { message: "Failed to fetch" }, status: 503 })
      .mockResolvedValueOnce(found("first"));
    await act(async () => { fireEvent.click(link("first")); });
    expect(screen.getByRole("alert")).toHaveTextContent("Couldn’t open this idea.");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Retry" })); });
    expect(window.location.pathname).toBe("/ideas/first");
  });
});
