import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { TopicDetailView } from "../../../components/topics/TopicDetailView";
import { useTopics } from "../../../hooks/useTopics";
import { mockSupabaseClient } from "../../mocks/supabase";

vi.mock("../../../hooks/useTopics");
vi.mock("../../../lib/softNavigation", () => ({ navigateToView: vi.fn() }));
vi.mock("../../../lib/supabase", async () => {
  const { mockSupabaseClient: client } = await import("../../mocks/supabase");
  return {
    isDemoMode: false,
    hasSupabaseConfig: true,
    supabaseConfigErrorMessage: "",
    DEMO_MODE_STORAGE_KEY: "rq_demo_mode",
    enableDemoModeAndReload: vi.fn(),
    disableDemoModeAndReload: vi.fn(),
    supabase: client,
  };
});
vi.mock("../../../components/ui/ConfirmDialog", () => ({
  ConfirmDialog: () => null,
  useConfirmDialog: () => ({ confirm: vi.fn(), isOpen: false, config: {} }),
}));

const topic = {
  id: "topic-1",
  name: "Linked topic",
  description: "",
  created_at: "2025-01-01T00:00:00Z",
  updated_at: "2025-01-02T00:00:00Z",
  note_count: 1,
  paper_count: 0,
  idea_count: 0,
};
const note = {
  id: "note-1",
  user_id: "user-1",
  title: "Linked note",
  markdown_body: "body",
  tags: [],
  linked_entity_ids: [],
  created_at: "2025-01-01T00:00:00Z",
  updated_at: "2025-01-01T00:00:00Z",
};

function mockTables(opts: { failNotes: () => boolean }) {
  mockSupabaseClient.from.mockImplementation((table: string) => {
    if (table === "topic_notes") {
      return {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockImplementation(async () =>
          opts.failNotes()
            ? { data: null, error: { message: "read failed" } }
            : { data: [{ note_id: note.id }], error: null },
        ),
      };
    }
    if (table === "notes") {
      return { select: vi.fn().mockReturnThis(), in: vi.fn().mockResolvedValue({ data: [note], error: null }) };
    }
    return {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockResolvedValue({ data: [], error: null }),
      in: vi.fn().mockResolvedValue({ data: [], error: null }),
    };
  });
}

const renderTopic = () =>
  render(<TopicDetailView topic={topic} onUpdate={vi.fn()} onDelete={vi.fn()} />);

describe("TopicDetailView Connected work loading", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (useTopics as any).mockReturnValue({
      quests: [],
      questsLoading: false,
      refreshQuests: vi.fn(),
      advanceQuest: vi.fn(),
    });
  });

  it("shows loading, not an empty zero state, while the account resolves", async () => {
    let resolveUser!: (value: unknown) => void;
    mockSupabaseClient.auth.getUser.mockReturnValue(new Promise((resolve) => { resolveUser = resolve; }));
    mockTables({ failNotes: () => false });
    renderTopic();

    expect(screen.getByRole("status", { name: "Loading linked notes" })).toBeInTheDocument();
    expect(screen.queryByText("No notes linked yet.")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /Notes \(1\)/ })).toBeInTheDocument();

    resolveUser({ data: { user: { id: "user-1" } }, error: null });
    expect(await screen.findByRole("button", { name: /Linked note/ })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /Notes \(1\)/ })).toBeInTheDocument();
  });

  it("keeps the last known link visible when a refresh fails", async () => {
    let fail = false;
    mockSupabaseClient.auth.getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
    mockTables({ failNotes: () => fail });
    renderTopic();
    expect(await screen.findByRole("button", { name: /Linked note/ })).toBeInTheDocument();

    fail = true;
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));

    await waitFor(() => expect(screen.getByText(/showing the last known links/i)).toBeInTheDocument());
    expect(screen.getByRole("button", { name: /Linked note/ })).toBeInTheDocument();
    expect(screen.queryByText("No notes linked yet.")).not.toBeInTheDocument();
  });
});
