import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { TopicDetailView } from "../../../components/topics/TopicDetailView";
import { useTopics } from "../../../hooks/useTopics";
import { resetDemoTablesToSeed } from "../../../lib/demoSupabase";

vi.mock("../../../hooks/useTopics");
vi.mock("../../../lib/softNavigation", () => ({ navigateToView: vi.fn() }));
vi.mock("../../../lib/supabase", async () => {
  const { demoSupabase: client } = await import("../../../lib/demoSupabase");
  return {
    isDemoMode: false,
    hasSupabaseConfig: true,
    supabaseConfigErrorMessage: "demo",
    DEMO_MODE_STORAGE_KEY: "rq_demo_mode",
    enableDemoModeAndReload: vi.fn(),
    disableDemoModeAndReload: vi.fn(),
    supabase: client,
  };
});
vi.mock("../../../components/ui/ConfirmDialog", () => ({
  ConfirmDialog: () => null,
  useConfirmDialog: () => ({ confirm: vi.fn().mockResolvedValue(true), isOpen: false, config: {} }),
}));

const topic = {
  id: "topic-edit",
  name: "Original name",
  description: "Original description",
  created_at: "2025-01-01T00:00:00Z",
  updated_at: "2025-01-02T00:00:00Z",
  note_count: 0,
  paper_count: 0,
  idea_count: 0,
};

function renderEditor() {
  const onUpdate = vi.fn().mockResolvedValue(true);
  const view = render(
    <TopicDetailView topic={topic} onUpdate={onUpdate} onDelete={vi.fn().mockResolvedValue(true)} />,
  );
  return { onUpdate, view };
}

const rerenderWith = (
  view: ReturnType<typeof render>,
  patch: Partial<typeof topic>,
  onUpdate = vi.fn().mockResolvedValue(true),
) =>
  view.rerender(
    <TopicDetailView
      topic={{ ...topic, ...patch }}
      onUpdate={onUpdate}
      onDelete={vi.fn().mockResolvedValue(true)}
    />,
  );

describe("TopicDetailView editing", () => {
  beforeEach(() => {
    resetDemoTablesToSeed();
    vi.mocked(useTopics).mockReturnValue({
      quests: [],
      questsLoading: false,
      refreshQuests: vi.fn(),
      advanceQuest: vi.fn(),
    } as unknown as ReturnType<typeof useTopics>);
  });

  it("keeps a dirty name draft when another session saves the description, and saves only the name", async () => {
    const { onUpdate, view } = renderEditor();
    fireEvent.click(screen.getByRole("button", { name: /^edit/i }));
    fireEvent.change(screen.getByLabelText("Topic name"), { target: { value: "My new name" } });

    rerenderWith(view, { description: "Description from another tab" }, onUpdate);

    expect(screen.getByLabelText("Topic name")).toHaveValue("My new name");
    expect(screen.getByLabelText("Topic description")).toHaveValue("Description from another tab");

    fireEvent.click(screen.getByRole("button", { name: /^save/i }));
    expect(onUpdate).toHaveBeenCalledWith("topic-edit", { name: "My new name" });
  });

  it("flags a field that changed elsewhere while it has a draft", () => {
    const { view } = renderEditor();
    fireEvent.click(screen.getByRole("button", { name: /^edit/i }));
    fireEvent.change(screen.getByLabelText("Topic description"), { target: { value: "Mine" } });

    rerenderWith(view, { description: "Theirs" });

    expect(screen.getByLabelText("Topic description")).toHaveValue("Mine");
    expect(screen.getByText(/saved description changed elsewhere/i)).toBeInTheDocument();
  });

  it("still resets the editor when a different topic is selected", () => {
    const { view } = renderEditor();
    fireEvent.click(screen.getByRole("button", { name: /^edit/i }));
    fireEvent.change(screen.getByLabelText("Topic name"), { target: { value: "Draft" } });

    rerenderWith(view, { id: "other", name: "Other topic", description: "" });

    expect(screen.queryByLabelText("Topic name")).not.toBeInTheDocument();
    expect(screen.getByText("Other topic")).toBeInTheDocument();
  });
});
