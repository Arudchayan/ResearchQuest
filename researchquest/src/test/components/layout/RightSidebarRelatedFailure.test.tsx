import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RightSidebar } from "../../../components/layout/RightSidebar";
import { TooltipProvider } from "../../../components/ui/tooltip";
import { useAppStore } from "../../../store/appStore";
import { supabase } from "../../../lib/supabase";
import type { Note } from "../../../types/database";

vi.mock("../../../lib/supabase", () => ({
  isDemoMode: false,
  supabase: { from: vi.fn(), auth: { getUser: vi.fn() } },
}));

const stamp = "2026-01-01T00:00:00.000Z";
const note = (id: string, title: string): Note => ({
  id,
  user_id: "user-1",
  title,
  markdown_body: "",
  tags: [],
  linked_entity_ids: [],
  created_at: stamp,
  updated_at: stamp,
});

type Reply = { data: unknown; error: unknown };
const ok = (data: unknown): Reply => ({ data, error: null });
const fail: Reply = { data: null, error: { message: "boom" } };

/** Replies per table; the first topic_notes read is the record's own topic lookup. */
function mockReads(replies: {
  ownTopics: () => Reply;
  topic_notes: () => Reply;
  topic_papers: () => Reply;
  topic_ideas: () => Reply;
  papers?: () => Reply;
}) {
  vi.mocked(supabase.from).mockImplementation(((table: string) => {
    let selected = "";
    const chain: Record<string, unknown> = {
      select: (columns: string) => {
        selected = columns;
        return chain;
      },
      eq: () => chain,
      neq: () => chain,
      in: () => chain,
      then: (resolve: (value: Reply) => unknown) => {
        if (table === "topic_notes" && selected === "topic_id") {
          return resolve(replies.ownTopics());
        }
        if (table === "papers") return resolve(replies.papers?.() ?? ok([]));
        return resolve(
          replies[table as "topic_notes" | "topic_papers" | "topic_ideas"](),
        );
      },
    };
    return chain;
  }) as never);
}

function seed() {
  useAppStore.setState({
    user: { id: "user-1" } as never,
    isRightSidebarOpen: true,
    currentView: "notes",
    selectedNote: note("note-1", "Current"),
    selectedPaper: null,
    selectedIdea: null,
    notes: [note("note-1", "Current"), note("note-2", "Sibling note")],
    papers: [],
    ideas: [],
    notesLoading: false,
    ideasLoading: false,
  });
}

function renderSidebar() {
  return render(
    <TooltipProvider>
      <RightSidebar />
    </TooltipProvider>,
  );
}

describe("RightSidebar related items failures", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    seed();
  });

  it("shows a retryable failure, not the empty state, when the first query fails", async () => {
    const user = userEvent.setup();
    let healthy = false;
    mockReads({
      ownTopics: () => (healthy ? ok([{ topic_id: "t1" }]) : fail),
      topic_notes: () => ok([{ note_id: "note-2", topic_id: "t1" }]),
      topic_papers: () => ok([]),
      topic_ideas: () => ok([]),
    });
    renderSidebar();

    const alert = await screen.findByText("Related items could not be loaded.");
    expect(
      screen.queryByText(/No related items found/i),
    ).not.toBeInTheDocument();

    healthy = true;
    await user.click(
      within(alert.closest('[role="alert"]') as HTMLElement).getByRole(
        "button",
        { name: "Retry" },
      ),
    );

    expect(
      await screen.findByRole("link", {
        name: "Navigate to note Sibling note",
      }),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("Related items could not be loaded."),
    ).not.toBeInTheDocument();
  });

  it("keeps the notes that loaded and marks papers unavailable on a partial failure", async () => {
    const user = userEvent.setup();
    let papersHealthy = false;
    mockReads({
      ownTopics: () => ok([{ topic_id: "t1" }]),
      topic_notes: () => ok([{ note_id: "note-2", topic_id: "t1" }]),
      topic_papers: () =>
        papersHealthy ? ok([{ paper_id: "p-1", topic_id: "t1" }]) : fail,
      topic_ideas: () => ok([]),
      papers: () => ok([{ id: "p-1", user_id: "user-1", title: "Uncached paper", updated_at: stamp }]),
    });
    renderSidebar();

    expect(
      await screen.findByRole("link", {
        name: "Navigate to note Sibling note",
      }),
    ).toBeInTheDocument();
    const notice = screen.getByText("Papers unavailable.");
    expect(notice).toBeInTheDocument();
    expect(
      screen.queryByText(/No related items found/i),
    ).not.toBeInTheDocument();

    papersHealthy = true;
    await user.click(
      within(notice.closest('[role="alert"]') as HTMLElement).getByRole(
        "button",
        { name: "Retry" },
      ),
    );
    await waitFor(() =>
      expect(screen.queryByText("Papers unavailable.")).not.toBeInTheDocument(),
    );
    expect(
      screen.getByRole("link", { name: "Navigate to note Sibling note" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Navigate to paper Uncached paper" })).toHaveAttribute("href", "/papers/p-1");
  });

  it("still shows the empty state for a record with no topic connections", async () => {
    mockReads({
      ownTopics: () => ok([]),
      topic_notes: () => ok([]),
      topic_papers: () => ok([]),
      topic_ideas: () => ok([]),
    });
    renderSidebar();
    expect(
      await screen.findByText(/No related items found/i),
    ).toBeInTheDocument();
    expect(screen.queryByText(/unavailable/i)).not.toBeInTheDocument();
  });
});
