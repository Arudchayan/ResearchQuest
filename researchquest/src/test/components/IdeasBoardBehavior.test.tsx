import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildSearchIndex,
  filterAndSortIdeas,
  groupIdeasByStage,
  type IdeaSortOption,
} from "../../components/ideas/ideaBoardData";
import { IdeasBoard } from "../../components/ideas/IdeasBoard";
import type { Idea, Note, Paper } from "../../types/database";
import { comparisonPair, comparisonEvidence } from "../../components/ideas/ideaComparisonData";

const mocks = vi.hoisted(() => ({
  useAppStore: vi.fn(),
  createIdea: vi.fn(),
  updateIdea: vi.fn(),
  deleteIdea: vi.fn(),
  restoreIdea: vi.fn(),
  createTask: vi.fn(),
  downloadFile: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  toastDismiss: vi.fn(),
}));

vi.mock("../../lib/supabase", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/supabase")>()),
  isDemoMode: true,
}));
vi.mock("../../store/appStore", () => ({ useAppStore: mocks.useAppStore }));
vi.mock("../../hooks/useIdeas", () => ({
  useIdeas: () => ({
    createIdea: mocks.createIdea,
    updateIdea: mocks.updateIdea,
    deleteIdea: mocks.deleteIdea,
    restoreIdea: mocks.restoreIdea,
  }),
}));
vi.mock("../../hooks/useTasks", () => ({
  useTasks: () => ({ createTask: mocks.createTask }),
}));
vi.mock("../../components/entities/IdeaDetailView", () => ({
  IdeaDetailView: () => <div>Idea detail body</div>,
}));
vi.mock("../../utils/export", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../utils/export")>()),
  downloadFile: mocks.downloadFile,
}));
vi.mock("sonner", () => ({
  toast: {
    success: mocks.toastSuccess,
    error: mocks.toastError,
    dismiss: mocks.toastDismiss,
  },
}));

const newestCreation: Idea = {
  id: "zeta",
  user_id: "user",
  title: "Zeta observation",
  description: "Study one",
  stage: "Developing",
  created_at: "2026-03-01",
  updated_at: "2026-03-01",
};
const newestUpdate: Idea = {
  id: "alpha",
  user_id: "user",
  title: "Alpha Study",
  stage: "Seed",
  created_at: "2026-02-01",
  updated_at: "2026-04-01",
};
const unmatched: Idea = {
  id: "unmatched",
  user_id: "user",
  title: "Other project",
  stage: "Seed",
  created_at: "2026-01-01",
  updated_at: "2026-01-01",
};
const ideas = [newestCreation, unmatched, newestUpdate];

type TestStore = {
  ideas: Idea[];
  notes: Note[];
  papers: Paper[];
  selectedIdea: Idea | null;
  setSelectedIdea: (idea: Idea | null) => void;
  user: { id: string };
  ideasLoading: boolean;
};
let store: TestStore;

beforeEach(() => {
  vi.clearAllMocks();
  store = {
    ideas,
    notes: [],
    papers: [],
    selectedIdea: null,
    setSelectedIdea: vi.fn((idea: Idea | null) => {
      store.selectedIdea = idea;
    }),
    user: { id: "user" },
    ideasLoading: false,
  };
  mocks.useAppStore.mockImplementation(
    (selector: (state: TestStore) => unknown) => selector(store),
  );
  // Idea promotion re-reads the signed-in user after its awaits.
  Object.assign(mocks.useAppStore, { getState: () => store });
  mocks.createIdea.mockResolvedValue(newestUpdate);
  mocks.deleteIdea.mockImplementation(async (id: string) => ideas.find((idea) => idea.id === id) ?? null);
  mocks.restoreIdea.mockResolvedValue(true);
  mocks.createTask.mockResolvedValue({ id: "task" });
  mocks.toastSuccess.mockReturnValue("idea-toast");
});

describe("IdeasBoard data", () => {
  it("retains the store order and identity for the unfiltered default", () => {
    expect(
      filterAndSortIdeas(ideas, buildSearchIndex(ideas), "", "updated_desc"),
    ).toBe(ideas);
  });

  it.each<[IdeaSortOption, string[]]>([
    ["updated_desc", ["alpha", "zeta"]],
    ["updated_asc", ["zeta", "alpha"]],
    ["created_desc", ["zeta", "alpha"]],
    ["created_asc", ["alpha", "zeta"]],
    ["title_asc", ["alpha", "zeta"]],
    ["title_desc", ["zeta", "alpha"]],
  ])("sorts matching titles or descriptions in %s order", (sort, expected) => {
    expect(
      filterAndSortIdeas(ideas, buildSearchIndex(ideas), "sTuDy", sort).map(
        ({ id }) => id,
      ),
    ).toEqual(expected);
    expect(ideas.map(({ id }) => id)).toEqual(["zeta", "unmatched", "alpha"]);
  });

  it("keeps ties stable, sorts blank titles first, and retains order within each stage", () => {
    const tied = { ...newestUpdate, id: "tie" };
    const untitled = { ...unmatched, title: "" };
    const input = [tied, newestCreation, newestUpdate, untitled];
    const sorted = filterAndSortIdeas(
      input,
      buildSearchIndex(input),
      "",
      "title_asc",
    );

    expect(sorted.map(({ id }) => id)).toEqual([
      "unmatched",
      "tie",
      "alpha",
      "zeta",
    ]);
    expect(groupIdeasByStage(sorted)).toEqual({
      Seed: [untitled, tied, newestUpdate],
      Developing: [newestCreation],
      Supported: [],
      Mature: [],
    });
  });
});

describe("IdeasBoard interactions", () => {
  it.each([
    ["Markdown (.md)", "md", "text/markdown"],
    ["CSV (.csv)", "csv", "text/csv"],
    ["JSON (.json)", "json", "application/json"],
  ])(
    "exports only the matching ideas in selected order as %s",
    async (item, extension, mimeType) => {
      const user = userEvent.setup();
      render(<IdeasBoard />);
      fireEvent.change(screen.getByRole("textbox", { name: "Search ideas" }), {
        target: { value: "study" },
      });
      await user.selectOptions(
        screen.getByRole("combobox", { name: "Sort ideas" }),
        "title_desc",
      );

      screen.getByRole("button", { name: "Export" }).focus();
      await user.keyboard("{Enter}");
      await user.click(await screen.findByRole("menuitem", { name: item }));

      expect(mocks.downloadFile).toHaveBeenCalledTimes(1);
      expect(mocks.downloadFile).toHaveBeenCalledWith(
        expect.stringMatching(/Zeta observation[\s\S]*Alpha Study/),
        expect.stringMatching(
          new RegExp(`^research-ideas-\\d{4}-\\d{2}-\\d{2}\\.${extension}$`),
        ),
        mimeType,
      );
      expect(mocks.downloadFile.mock.calls[0]?.[0]).not.toContain(
        unmatched.title,
      );
    },
  );

  it("exports the current results or every active idea, with each count shown", async () => {
    const user = userEvent.setup();
    render(<IdeasBoard />);
    fireEvent.change(screen.getByRole("textbox", { name: "Search ideas" }), {
      target: { value: "study" },
    });
    const exportIds = async (scope?: RegExp) => {
      mocks.downloadFile.mockClear();
      screen.getByRole("button", { name: "Export" }).focus();
      await user.keyboard("{Enter}");
      if (scope) await user.click(await screen.findByRole("menuitemradio", { name: scope }));
      await user.click(await screen.findByRole("menuitem", { name: "JSON (.json)" }));
      const file = JSON.parse(String(mocks.downloadFile.mock.calls[0]?.[0]));
      return (file.ideas ?? file).map((row: { title: string }) => row.title).sort();
    };

    const current = await exportIds();
    const all = await exportIds(/^All active ideas: \d+ ideas?$/);
    expect(current).not.toContain(unmatched.title);
    expect(all).toContain(unmatched.title);
    expect(all).toEqual(expect.arrayContaining(current));
    // The menu reopens on the board's current results, and the filter is untouched.
    await expect(exportIds()).resolves.toEqual(current);
    expect(screen.getByRole("textbox", { name: "Search ideas" })).toHaveValue("study");

    screen.getByRole("button", { name: "Export" }).focus();
    await user.keyboard("{Enter}");
    expect(
      await screen.findByRole("menuitemradio", { name: `Current results: ${current.length} ideas` }),
    ).toBeChecked();
  });

  it("does not download an empty result and restores search focus when clearing", async () => {
    const user = userEvent.setup();
    render(<IdeasBoard />);
    const search = screen.getByRole("textbox", { name: "Search ideas" });
    fireEvent.change(search, { target: { value: "no matches" } });

    screen.getByRole("button", { name: "Export" }).focus();
    await user.keyboard("{Enter}");
    await user.click(
      await screen.findByRole("menuitem", { name: "JSON (.json)" }),
    );
    expect(mocks.downloadFile).not.toHaveBeenCalled();
    expect(mocks.toastError).toHaveBeenCalledWith("No ideas to export");

    await user.click(screen.getByRole("button", { name: "Clear search" }));
    expect(search).toHaveFocus();
    expect(search).toHaveValue("");
  });

  it("preserves the unsaved draft on cancel, then clears it after successful creation", async () => {
    const user = userEvent.setup();
    render(<IdeasBoard />);
    const open = screen.getByRole("button", { name: "Create a new idea" });
    await user.click(open);
    await user.type(
      screen.getByRole("textbox", { name: "Title" }),
      "New hypothesis",
    );
    await user.type(
      screen.getByRole("textbox", { name: "Description" }),
      "Draft description",
    );
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await user.click(open);
    expect(screen.getByRole("textbox", { name: "Title" })).toHaveValue(
      "New hypothesis",
    );
    await user.click(screen.getByRole("button", { name: "Create Idea" }));
    expect(mocks.createIdea).toHaveBeenCalledWith({
      title: "New hypothesis",
      description: "Draft description",
      stage: "Seed",
    });
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    await user.click(open);
    expect(screen.getByRole("textbox", { name: "Title" })).toHaveValue("");
  });

  it("updates the previous stage, promotes an idea, and restores it from the Undo toast", async () => {
    const user = userEvent.setup();
    render(<IdeasBoard />);
    const stage = screen.getByRole("combobox", {
      name: "Change stage for Zeta observation",
    });
    await user.selectOptions(stage, "Mature");
    // Moving into an evidence-backed stage is reviewed first, never blocked.
    expect(mocks.updateIdea).not.toHaveBeenCalled();
    await user.click(
      within(
        screen.getByRole("dialog", { name: "Review before moving to Mature" }),
      ).getByRole("button", { name: "Move to Mature anyway" }),
    );
    expect(mocks.updateIdea).toHaveBeenCalledWith(
      "zeta",
      { stage: "Mature" },
      "Developing",
    );

    const footer = screen.getByRole("combobox", {
      name: "Change stage for Alpha Study",
    }).parentElement!;
    await user.click(
      within(footer).getByRole("button", { name: "Promote to task" }),
    );
    expect(mocks.createTask).toHaveBeenCalledWith({
      title: newestUpdate.title,
      priority: "medium",
      category: "Research",
      completed: false,
      source_idea_id: "alpha",
    });
    expect(mocks.updateIdea).toHaveBeenCalledWith(
      "alpha",
      { stage: "Developing" },
      "Seed",
    );

    await user.click(
      screen.getByRole("button", { name: "Delete Zeta observation" }),
    );
    const deletedVersion = {
      ...newestCreation,
      title: "New title from another tab",
      stage: "Supported",
      linked_note_ids: ["new-note"],
      next_review_date: "2026-12-22",
    };
    mocks.deleteIdea.mockResolvedValueOnce(deletedVersion);
    const dialog = screen.getByRole("alertdialog");
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    try {
      await user.click(within(dialog).getByRole("button", { name: "Delete" }));
      expect(mocks.deleteIdea).toHaveBeenCalledWith("zeta");
      expect(mocks.toastSuccess).toHaveBeenCalledWith(
        "Idea deleted",
        expect.objectContaining({ duration: 6000 }),
      );
    } finally {
      now.mockRestore();
    }
    const toastOptions = mocks.toastSuccess.mock.calls[0]?.[1];
    mocks.restoreIdea.mockResolvedValueOnce(newestCreation);
    await toastOptions.action.onClick();
    expect(mocks.restoreIdea).toHaveBeenCalledWith(deletedVersion);
    expect(mocks.toastDismiss).toHaveBeenCalledWith("idea-toast");
  });

  it("binds each Undo toast to its own deleted idea and retries a failed restore", async () => {
    const user = userEvent.setup();
    mocks.toastSuccess.mockClear();
    render(<IdeasBoard />);
    for (const name of ["Zeta observation", "Alpha Study"]) {
      await user.click(screen.getByRole("button", { name: `Delete ${name}` }));
      await user.click(
        within(screen.getByRole("alertdialog")).getByRole("button", { name: "Delete" }),
      );
    }
    expect(mocks.deleteIdea.mock.calls.map((c) => c[0])).toEqual(
      expect.arrayContaining(["zeta", "alpha"]),
    );
    const [first, second] = mocks.toastSuccess.mock.calls.map((c) => c[1]);
    // Undo the first deletion (A) with a failing restore, then the second (B).
    mocks.restoreIdea.mockResolvedValueOnce(null);
    await first.action.onClick();
    expect(mocks.restoreIdea.mock.calls.at(-1)?.[0]).toMatchObject({ id: "zeta" });
    // The failure re-offers Undo for A.
    expect(mocks.toastSuccess).toHaveBeenCalledTimes(3);
    mocks.restoreIdea.mockResolvedValueOnce({ id: "alpha" });
    await second.action.onClick();
    expect(mocks.restoreIdea.mock.calls.at(-1)?.[0]).toMatchObject({ id: "alpha" });
    mocks.restoreIdea.mockResolvedValueOnce({ id: "zeta" });
    await mocks.toastSuccess.mock.calls[2]?.[1].action.onClick();
    expect(mocks.restoreIdea.mock.calls.at(-1)?.[0]).toMatchObject({ id: "zeta" });
  });

  it("returns focus to the idea opener when details close", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<IdeasBoard />);
    const opener = screen.getByRole("button", {
      name: "Open idea: Zeta observation",
    });
    await user.click(opener);
    rerender(<IdeasBoard />);
    expect(
      screen.getByRole("dialog", { name: "Idea Details" }),
    ).toBeInTheDocument();
    await user.keyboard("{Escape}");
    rerender(<IdeasBoard />);
    expect(store.setSelectedIdea).toHaveBeenLastCalledWith(null);
    expect(
      screen.queryByRole("dialog", { name: "Idea Details" }),
    ).not.toBeInTheDocument();
    await waitFor(() => expect(opener).toHaveFocus());
  });
});


describe("two-idea comparison", () => {
  const paper: Paper = { id: "shared-paper", user_id: "user", title: "Shared source", authors: [], status: "Read", created_at: "2026-01-01", updated_at: "2026-01-01" };
  const foreignPaper = { ...paper, id: "foreign-paper", user_id: "other", title: "Private other-owner source" };
  const first: Idea = { ...newestUpdate, description: "First hypothesis", linked_paper_ids: [paper.id, foreignPaper.id],
    evidence_annotations: { [paper.id]: { stance: "supports", rationale: "Supports first" } }, success_criteria: "Replicate the first result" };
  const second: Idea = { ...newestCreation, stage: "Supported", description: "Second hypothesis", linked_paper_ids: [paper.id],
    evidence_annotations: { [paper.id]: { stance: "challenges", rationale: "Conflicts with second" } }, falsification_criteria: "Find a counterexample" };
  it("rejects incomplete, excessive, missing, archived and cross-owner pairs", () => {
    const rows = [first, second, unmatched];
    for (const ids of [[], [first.id], [first.id, second.id, unmatched.id], [first.id, "missing"]]) {
      expect(comparisonPair("user", new Set(ids), rows)).toBeNull();
    }
    expect(comparisonPair("other", new Set([first.id, second.id]), rows)).toBeNull();
    expect(comparisonPair("user", new Set([first.id, second.id]), [first, { ...second, archived_at: "2026-01-01" }])).toBeNull();
    expect(comparisonPair("user", new Set([first.id, second.id]), rows)).toEqual([first, second]);
  });
  it("keeps evidence annotations per hypothesis and never resolves another owner's source", () => {
    expect(comparisonEvidence(first, "user", [], [paper, foreignPaper])).toEqual([
      { key: "paper:shared-paper", label: "Shared source", kind: "paper", stance: "Supports", rationale: "Supports first" },
      { key: "paper:foreign-paper", label: "Unavailable paper", kind: "paper", stance: "Unclassified", rationale: undefined },
    ]);
    expect(comparisonEvidence(second, "user", [], [paper, foreignPaper])).toMatchObject([{ label: "Shared source", stance: "Challenges" }]);
    expect(comparisonEvidence(first, "other", [], [paper, foreignPaper])).toEqual([]);
  });
  it("compares exactly two ideas without changing the board scope or writing records", async () => {
    const user = userEvent.setup();
    store.ideas = [first, second, unmatched];
    store.papers = [paper, foreignPaper];
    render(<IdeasBoard />);
    await user.click(screen.getByRole("button", { name: "Board", exact: true }));
    const search = screen.getByRole("textbox", { name: "Search ideas" });
    await user.clear(search);
    await user.selectOptions(screen.getByRole("combobox", { name: "Filter by topic" }), "");
    const compare = screen.getByRole("button", { name: "Compare selected ideas" });
    const select = (idea: Idea) => screen.getByRole("checkbox", { name: `Select ${idea.title} for bulk move` });
    expect(compare).toBeDisabled();
    await user.click(select(first));
    expect(compare).toBeDisabled();
    await user.click(select(second));
    expect(compare).toBeEnabled();
    await user.click(select(unmatched));
    expect(compare).toBeDisabled();
    await user.click(select(unmatched));
    await user.type(search, "hypothesis");
    await user.click(compare);
    const dialog = screen.getByRole("dialog", { name: "Compare ideas" });
    const a = within(dialog).getByRole("region", { name: first.title });
    const b = within(dialog).getByRole("region", { name: second.title });
    expect(a).toHaveTextContent("Seed");
    expect(a).toHaveTextContent("Shared source");
    expect(a).toHaveTextContent("Supports first");
    expect(a).toHaveTextContent("Replicate the first result");
    expect(b).toHaveTextContent("Supported");
    expect(b).toHaveTextContent("Conflicts with second");
    expect(b).toHaveTextContent("Find a counterexample");
    expect(dialog).not.toHaveTextContent(foreignPaper.title);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(compare).toHaveFocus());
    expect(search).toHaveValue("hypothesis");
    expect(select(first)).toBeChecked();
    expect(select(second)).toBeChecked();
    expect(mocks.updateIdea).not.toHaveBeenCalled();
  });
});
