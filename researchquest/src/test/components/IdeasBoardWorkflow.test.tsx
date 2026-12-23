import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildSearchIndex,
  filterAndSortIdeas,
  ideaPriorityScore,
  pinnedIdeas,
  rankIdeasByPriority,
} from "../../components/ideas/ideaBoardData";
import { IdeasBoard } from "../../components/ideas/IdeasBoard";
import type { Idea } from "../../types/database";
import { ideaBoardPlaces } from "../../components/ideas/useIdeaBoardRoute";

const mocks = vi.hoisted(() => ({
  useAppStore: vi.fn(),
  updateIdea: vi.fn(),
}));

vi.mock("../../lib/supabase", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/supabase")>()),
  isDemoMode: true,
}));
vi.mock("../../store/appStore", () => ({ useAppStore: mocks.useAppStore }));
vi.mock("../../hooks/useIdeas", () => ({
  useIdeas: () => ({
    createIdea: vi.fn(),
    updateIdea: mocks.updateIdea,
    deleteIdea: vi.fn(),
    restoreIdea: vi.fn(),
  }),
}));
vi.mock("../../hooks/useTasks", () => ({
  useTasks: () => ({ createTask: vi.fn() }),
}));
vi.mock("../../components/entities/IdeaDetailView", () => ({
  IdeaDetailView: () => <div>Idea detail body</div>,
}));

const make = (id: string, stage: Idea["stage"], extra: Partial<Idea> = {}): Idea => ({
  id,
  user_id: "user",
  title: `Idea ${id}`,
  stage,
  created_at: "2026-01-01",
  updated_at: "2026-01-01",
  ...extra,
});

const ideas = [
  make("a", "Seed"),
  make("b", "Seed"),
  make("c", "Developing"),
  make("d", "Supported"),
];

let store: Record<string, unknown>;

beforeEach(() => {
  vi.clearAllMocks();
  ideaBoardPlaces.clear();
  store = {
    ideas,
    selectedIdea: null,
    setSelectedIdea: vi.fn(),
    user: { id: "user" },
    ideasLoading: false,
  };
  mocks.useAppStore.mockImplementation((selector: (state: unknown) => unknown) => selector(store));
  Object.assign(mocks.useAppStore, { getState: () => store });
  mocks.updateIdea.mockResolvedValue(true);
});

describe("idea prioritization and topic data", () => {
  it("scores impact x confidence / effort and separates unscored ideas", () => {
    const high = make("high", "Seed", { priority_impact: 5, priority_effort: 1, priority_confidence: 4 });
    const mid = make("mid", "Seed", { priority_impact: 4, priority_effort: 2, priority_confidence: 3 });
    const costly = make("costly", "Seed", { priority_impact: 5, priority_effort: 5, priority_confidence: 2 });
    const legacy = make("legacy", "Seed", { priority_impact: 5 });
    expect(ideaPriorityScore(high)).toBe(20);
    expect(ideaPriorityScore(legacy)).toBeNull();
    const { scored, unscored } = rankIdeasByPriority([costly, legacy, high, mid]);
    expect(scored.map(({ idea }) => idea.id)).toEqual(["high", "mid", "costly"]);
    expect(unscored.map(({ id }) => id)).toEqual(["legacy"]);
  });

  it("combines the topic filter with search and returns the pinned order", () => {
    const set = [
      make("x", "Seed", { title: "Quantum alpha" }),
      make("y", "Developing", { title: "Quantum beta" }),
      make("z", "Seed", { title: "Quantum gamma" }),
    ];
    const index = buildSearchIndex(set);
    const topic = new Set(["x", "y"]);
    expect(filterAndSortIdeas(set, index, "", "updated_desc", topic).map(({ id }) => id)).toEqual(["x", "y"]);
    expect(filterAndSortIdeas(set, index, "beta", "updated_desc", topic).map(({ id }) => id)).toEqual(["y"]);
    expect(filterAndSortIdeas(set, index, "gamma", "updated_desc", topic)).toEqual([]);
    expect(filterAndSortIdeas(set, index, "gamma", "updated_desc", null).map(({ id }) => id)).toEqual(["z"]);
    const pins = [make("p2", "Seed", { pin_order: 1 }), make("p0", "Mature", { pin_order: 0 }), make("n", "Seed")];
    expect(pinnedIdeas(pins).map(({ id }) => id)).toEqual(["p0", "p2"]);
  });
});

describe("IdeasBoard stage movement", () => {
  it("lists every stage in the compact view with the same actions", async () => {
    render(<IdeasBoard />);
    await userEvent.click(screen.getByRole("button", { name: "Compact list" }));
    expect(screen.queryByRole("navigation", { name: "Jump to stage" })).toBeNull();
    for (const id of ["a", "c", "d"]) {
      expect(screen.getByRole("button", { name: `Open idea: Idea ${id}` })).toBeTruthy();
      expect(screen.getByLabelText(`Change stage for Idea ${id}`)).toBeTruthy();
    }
  });

  it("jumps to a stage and focuses its heading", async () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    render(<IdeasBoard />);
    const nav = screen.getByRole("navigation", { name: "Jump to stage" });
    await userEvent.click(within(nav).getByRole("button", { name: "Supported, 1 ideas" }));
    expect(scroll).toHaveBeenCalled();
    expect(document.activeElement?.id).toBe("idea-stage-heading-Supported");
  });

  it("moves with the keyboard, announces it once, and cancels with Escape", async () => {
    const user = userEvent.setup();
    render(<IdeasBoard />);
    const handle = screen.getByRole("button", { name: /Pick up Idea a/ });
    handle.focus();
    await user.keyboard("{Enter}");
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("status", { name: "Idea board announcements" }).textContent).toContain("Move to Developing");
    await user.keyboard("{Enter}");
    await waitFor(() =>
      expect(mocks.updateIdea).toHaveBeenCalledWith("a", { stage: "Developing" }, "Seed"),
    );
    await waitFor(() =>
      expect(screen.getAllByText("Idea a moved to Developing")).toHaveLength(1),
    );

    mocks.updateIdea.mockClear();
    const other = screen.getByRole("button", { name: /Pick up Idea b/ });
    other.focus();
    await user.keyboard("{Enter}{ArrowRight}{Escape}");
    expect(mocks.updateIdea).not.toHaveBeenCalled();
    expect(screen.getByText(/Move cancelled. Idea b stays in Seed/)).toBeTruthy();
  });

  it("drops a dragged card on another stage and explains a same-stage drop", async () => {
    render(<IdeasBoard />);
    const card = screen.getByRole("button", { name: "Open idea: Idea b" }).closest("[draggable]") as HTMLElement;
    const data = { setData: vi.fn(), effectAllowed: "" };
    fireEvent.dragStart(card, { dataTransfer: data });
    expect(screen.getAllByText(/Already in Seed/).length).toBeGreaterThan(0);
    const support = document.getElementById("idea-stage-Developing") as HTMLElement;
    fireEvent.dragOver(support, { dataTransfer: data });
    fireEvent.drop(support, { dataTransfer: data });
    await waitFor(() =>
      expect(mocks.updateIdea).toHaveBeenCalledWith("b", { stage: "Developing" }, "Seed"),
    );
  });

  it("bulk moves selected ideas, keeps successes, and retries only the failure", async () => {
    const user = userEvent.setup();
    mocks.updateIdea.mockImplementation(async (id: string) => id !== "c");
    render(<IdeasBoard />);
    for (const id of ["a", "c", "d"]) {
      await user.click(screen.getByLabelText(`Select Idea ${id} for bulk move`));
    }
    const bar = screen.getByRole("region", { name: "Bulk move" });
    await user.selectOptions(within(bar).getByLabelText("Move to"), "Mature");
    await user.click(within(bar).getByRole("button", { name: "Move selected" }));
    await waitFor(() => expect(within(bar).getByText(/Moved 2 to Mature/)).toBeTruthy());
    expect(within(bar).getByText(/Idea c/)).toBeTruthy();
    expect(within(bar).getByText("1 selected")).toBeTruthy();

    mocks.updateIdea.mockClear();
    mocks.updateIdea.mockResolvedValue(true);
    await user.click(within(bar).getByRole("button", { name: "Retry failed" }));
    await waitFor(() => expect(mocks.updateIdea).toHaveBeenCalledTimes(1));
    expect(mocks.updateIdea).toHaveBeenCalledWith("c", { stage: "Mature" }, "Developing");
  });

  it("pins ideas into a shortlist and reorders it", async () => {
    const user = userEvent.setup();
    store.ideas = [make("a", "Seed", { pin_order: 0 }), make("d", "Supported", { pin_order: 1 }), make("c", "Developing")];
    render(<IdeasBoard />);
    const list = screen.getByRole("region", { name: "Pinned ideas" });
    expect(within(list).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      expect.stringContaining("Idea a"),
      expect.stringContaining("Idea d"),
    ]);
    await user.click(within(list).getByRole("button", { name: "Move Idea d earlier in pinned list" }));
    expect(mocks.updateIdea).toHaveBeenCalledWith("d", { pin_order: 0 }, "Supported");
    expect(mocks.updateIdea).toHaveBeenCalledWith("a", { pin_order: 1 }, "Seed");
    await user.click(screen.getByRole("button", { name: "Pin Idea c" }));
    expect(mocks.updateIdea).toHaveBeenCalledWith("c", { pin_order: 2 }, "Developing");
  });

  it("shows the priority view with every factor and an unscored section", async () => {
    store.ideas = [
      make("s1", "Seed", { priority_impact: 4, priority_effort: 2, priority_confidence: 5 }),
      make("old", "Seed"),
    ];
    render(<IdeasBoard />);
    await userEvent.click(screen.getByRole("button", { name: "Priority" }));
    const ranked = screen.getByRole("region", { name: "Ranked ideas" });
    expect(within(ranked).getByText(/Score 10.00/)).toBeTruthy();
    expect(within(ranked).getByText("Impact 4")).toBeTruthy();
    expect(within(ranked).getByText("Effort 2")).toBeTruthy();
    expect(within(ranked).getByText("Confidence 5")).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "Unscored ideas" })).getByText("Idea old")).toBeTruthy();
  });
});
