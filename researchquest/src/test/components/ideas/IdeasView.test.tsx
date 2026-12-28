import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { IdeasView } from "../../../components/ideas/IdeasView";
import { forgetAccount, leaveAccount } from "../../../lib/accountState";
import { buildDemoTables, DEMO_USER_ID } from "../../../lib/demoData";
import { demoSupabase, resetDemoTablesToSeed } from "../../../lib/demoSupabase";
import { answerLeaving, leaveQuestion } from "../../../lib/unsavedText";
import { useAppStore } from "../../../store/appStore";
import { TooltipProvider } from "../../../components/ui/tooltip";
import type { Idea } from "../../../types/database";
import { downloadFile } from "../../../utils/export";

vi.mock("../../../lib/supabase", async () => ({
  supabase: (await import("../../../lib/demoSupabase")).demoSupabase,
  isDemoMode: true,
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn(), dismiss: vi.fn() } }));
vi.mock("../../../components/topics/TopicSelector", () => ({ TopicSelector: () => null }));
vi.mock("../../../utils/export", async (original) => ({ ...(await original<object>()), downloadFile: vi.fn() }));

const base = buildDemoTables().ideas[0] as unknown as Idea;
const idea = (id: string, title: string, fields: Partial<Idea> = {}): Idea => ({
  ...base, id, title, user_id: DEMO_USER_ID, description: "", stage: "Seed", linked_paper_ids: [], linked_note_ids: [], evidence_annotations: {},
  stage_history: [], next_review_date: null, updated_at: `2026-05-0${id}T00:00:00Z`, created_at: `2026-05-0${id}T00:00:00Z`, ...fields,
});
const PAPERS = { "paper-0002": "supports", "paper-0014": "challenges" } as const;
const judged = (...ids: (keyof typeof PAPERS)[]) => ({
  linked_paper_ids: ids, evidence_annotations: Object.fromEntries(ids.map((id) => [id, { stance: PAPERS[id] }])),
});

/** Newest first: Delta, Gamma, Beta, Alpha. */
const IDEAS = [
  idea("4", "Delta", { stage: "Developing", ...judged("paper-0002", "paper-0014") }),
  idea("3", "Gamma", { stage: "Developing", ...judged("paper-0002"), next_review_date: "2020-01-02" }),
  idea("2", "Beta", { stage: "Supported", linked_paper_ids: ["paper-0002"], next_review_date: "2999-01-02" }),
  idea("1", "Alpha", { description: "About **sleep**\nand memory" }),
];

const stored = (id: string) => useAppStore.getState().ideas.find((one) => one.id === id)!;
const rows = (list = "Ideas") => within(screen.getByRole("list", { name: list })).getAllByRole("listitem").map((row) =>
  row.querySelector("[data-row-main]")!.getAttribute("aria-label")!.replace("Open idea: ", ""));
const headings = () => within(screen.getByRole("list", { name: "Ideas" })).queryAllByRole("heading").map(({ textContent }) => textContent);

const show = async (ideas = IDEAS) => {
  await demoSupabase.from("ideas").delete().eq("user_id", DEMO_USER_ID);
  await demoSupabase.from("ideas").insert(ideas);
  useAppStore.setState({ user: { id: DEMO_USER_ID } as never, tasks: [], ideas, selectedIdea: null, ideasLoading: false, dataSyncErrors: { ...useAppStore.getState().dataSyncErrors, ideas: null } });
  render(<TooltipProvider><IdeasView /></TooltipProvider>);
  return userEvent.setup();
};
type User = Awaited<ReturnType<typeof show>>;
const menu = async (user: User, title: string, ...path: string[]) => {
  await user.click(screen.getByRole("button", { name: `More actions: ${title}` }));
  for (const [index, item] of path.entries()) {
    const role = path[0] === "Move to" && index === 1 ? "menuitemradio" : "menuitem";
    const target = await screen.findByRole(role, { name: item });
    if (index < path.length - 1) {
      target.focus();
      await user.keyboard("{ArrowRight}");
    } else await user.click(target);
  }
};
const filter = async (user: User, field: string, choice: string) => {
  await user.click(screen.getByRole("button", { name: /^Filter/ }));
  await user.selectOptions(screen.getByRole("combobox", { name: field }), choice);
  await user.click(screen.getByRole("button", { name: "Done" }));
};

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  forgetAccount();
  resetDemoTablesToSeed();
  window.history.replaceState(null, "", "/ideas");
});

describe("the list of ideas", () => {
  it("says for each idea its stage, how the evidence stands and whether a review is due", async () => {
    await show();
    expect(screen.getByRole("heading", { level: 1, name: "Ideas" })).toBeInTheDocument();
    expect(rows()).toEqual(["Delta", "Gamma", "Beta", "Alpha"]);
    const [delta, gamma, beta, alpha] = within(screen.getByRole("list", { name: "Ideas" })).getAllByRole("listitem");
    expect(delta).toHaveTextContent("Developing");
    expect(delta).toHaveTextContent("1 for, 1 against");
    expect(gamma).toHaveTextContent("Review due");
    expect(beta).toHaveTextContent("1 not yet judged");
    expect(beta).not.toHaveTextContent("Review");
    expect(alpha).toHaveTextContent("No evidence");
    expect(alpha).toHaveTextContent("About sleep and memory");
  });

  it("finds the ideas whose evidence needs work", async () => {
    const user = await show();
    await filter(user, "Evidence", "Nothing against it");
    expect(rows()).toEqual(["Gamma"]);
    await filter(user, "Evidence", "No evidence yet");
    expect(rows()).toEqual(["Alpha"]);
    await filter(user, "Evidence", "Sources not yet judged");
    expect(rows()).toEqual(["Beta"]);
    await user.click(screen.getByRole("button", { name: "Remove filter: Sources not yet judged" }));
    await filter(user, "Stage", "Developing");
    expect(rows()).toEqual(["Delta", "Gamma"]);
  });

  it("orders by stage, priority and review date, with a heading for each group", async () => {
    const user = await show(IDEAS.map((one) => (one.title === "Beta" ? { ...one, priority_impact: 4, priority_effort: 2, priority_confidence: 5 }
      : one.title === "Alpha" ? { ...one, priority_impact: 5, priority_effort: 1, priority_confidence: 5 } : one)));
    expect(headings()).toEqual([]);
    const sort = screen.getByRole("combobox", { name: "Sort ideas" });
    await user.selectOptions(sort, "Priority");
    expect(rows()).toEqual(["Alpha", "Beta", "Delta", "Gamma"]);
    expect(headings()).toEqual(["Highest priority first (2)", "Not rated (2)"]);
    expect(screen.getByText("Priority 10.0")).toBeInTheDocument();
    await user.selectOptions(sort, "Next review");
    expect(rows()).toEqual(["Gamma", "Beta", "Delta", "Alpha"]);
    expect(headings()).toEqual(["Review due (1)", "Review later (1)", "No review date (2)"]);
    await user.selectOptions(sort, "Stage");
    expect(headings()).toEqual(["Seed (1)", "Developing (2)", "Supported (1)"]);
  });

  it("offers a way out when nothing matches, and starts an empty library with a new idea", async () => {
    const user = await show();
    await user.type(screen.getByRole("searchbox", { name: "Search ideas" }), "zebra");
    expect(await screen.findByRole("heading", { name: "No ideas match" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Clear search and filters" }));
    expect(screen.getByRole("searchbox", { name: "Search ideas" })).toHaveFocus();
    await waitFor(() => expect(rows()).toHaveLength(4));
    act(() => useAppStore.setState({ ideas: [] }));
    expect(screen.getByRole("heading", { name: "No ideas yet" })).toBeInTheDocument();
  });

  it("shows that it is loading, and says when that failed instead of looking empty", async () => {
    await show([]);
    act(() => useAppStore.setState({ ideasLoading: true }));
    expect(screen.getByRole("status", { name: "Loading ideas" })).toBeInTheDocument();
    act(() => useAppStore.setState({ ideasLoading: false, dataSyncErrors: { ...useAppStore.getState().dataSyncErrors, ideas: { resource: "ideas", message: "offline" } } as never }));
    expect(screen.queryByRole("heading", { name: "No ideas yet" })).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });
});

describe("what a row can do", () => {
  it("pins ideas above the rest, in an order that can be changed", async () => {
    const user = await show();
    await menu(user, "Alpha", "Pin to the top");
    await waitFor(() => expect(headings()).toEqual(["Pinned (1)", "Other ideas (3)"]));
    await menu(user, "Gamma", "Pin to the top");
    await waitFor(() => expect(rows()).toEqual(["Alpha", "Gamma", "Delta", "Beta"]));
    await menu(user, "Gamma", "Move up");
    await waitFor(() => expect(rows()).toEqual(["Gamma", "Alpha", "Delta", "Beta"]));
    await menu(user, "Alpha", "Unpin");
    await waitFor(() => expect(headings()).toEqual(["Pinned (1)", "Other ideas (3)"]));
    expect(rows()[0]).toBe("Gamma");
  });

  it("moves an idea, says so once, and asks first when the stage claims evidence", async () => {
    const user = await show();
    await menu(user, "Alpha", "Move to", "Developing");
    expect(await screen.findByText("Alpha moved to Developing")).toBeInTheDocument();
    await menu(user, "Alpha", "Move to", "Supported");
    const dialog = await screen.findByRole("dialog", { name: "Move to Supported" });
    expect(dialog).toHaveTextContent("No evidence yet.");
    await user.type(within(dialog).getByRole("textbox", { name: "Why now?" }), "Pilot data");
    await user.click(within(dialog).getByRole("button", { name: "Move to Supported" }));
    await waitFor(() => expect(stored("1").stage).toBe("Supported"));
    expect(stored("1").stage_history?.map(({ to, reason }) => [to, reason])).toEqual([["Developing", undefined], ["Supported", "Pilot data"]]);
  });

  it("archives with a way back, and keeps archived ideas in a list of their own", async () => {
    const user = await show();
    await menu(user, "Beta", "Archive idea");
    await waitFor(() => expect(rows()).toEqual(["Delta", "Gamma", "Alpha"]));
    await user.click(screen.getByRole("button", { name: /^Filter/ }));
    await user.click(screen.getByRole("radio", { name: "Archived" }));
    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(rows()).toEqual(["Beta"]);
    const [, options] = vi.mocked(toast.success).mock.calls.find(([text]) => text === "Idea archived")!;
    await act(async () => (options!.action as { onClick: (event: never) => void }).onClick({} as never));
    await waitFor(() => expect(stored("2").archived_at).toBeNull());
  });

  it("deletes with Undo, and moves the focus to the next idea", async () => {
    const user = await show();
    await menu(user, "Gamma", "Delete idea");
    await waitFor(() => expect(rows()).toEqual(["Delta", "Beta", "Alpha"]));
    await waitFor(() => expect(screen.getByRole("button", { name: "Open idea: Beta" })).toHaveFocus());
    const [, options] = vi.mocked(toast.success).mock.calls.find(([text]) => text === "Idea deleted")!;
    await act(async () => (options!.action as { onClick: (event: never) => void }).onClick(new MouseEvent("click") as never));
    await waitFor(() => expect(rows()).toHaveLength(4));
  });
});

describe("several ideas at once", () => {
  it("moves the picked ideas, and keeps the ones that could not be moved picked", async () => {
    const user = await show();
    await user.click(screen.getByRole("button", { name: "More" }));
    await user.click(await screen.findByRole("menuitem", { name: "Select ideas" }));
    await user.click(screen.getByRole("checkbox", { name: "Select idea: Delta" }));
    await user.click(screen.getByRole("checkbox", { name: "Select idea: Alpha" }));
    const bar = within(screen.getByRole("region", { name: "Selected ideas" }));
    await user.selectOptions(bar.getByRole("combobox", { name: "New stage" }), "Supported");

    const from = vi.spyOn(demoSupabase, "from").mockImplementationOnce(() => { throw new Error("offline"); });
    await user.click(bar.getByRole("button", { name: "Apply" }));
    expect(await bar.findByText(/^1 idea moved to Supported\. Not moved, and still selected: \w+\.$/)).toBeInTheDocument();
    expect(bar.getByText("1 selected")).toBeInTheDocument();
    from.mockRestore();
    await user.click(bar.getByRole("button", { name: "Apply" }));
    await waitFor(() => expect([stored("4").stage, stored("1").stage]).toEqual(["Supported", "Supported"]));
  });

  it("exports what is shown or every active idea, with the number of each", async () => {
    const user = await show([...IDEAS, idea("5", "Old", { archived_at: "2026-05-05T00:00:00Z" })]);
    await user.type(screen.getByRole("searchbox", { name: "Search ideas" }), "eta");
    await waitFor(() => expect(rows()).toEqual(["Beta"]));
    const exported = async (scope: string) => {
      await user.click(screen.getByRole("button", { name: "More" }));
      (await screen.findByRole("menuitem", { name: "Export" })).focus();
      await user.keyboard("{ArrowRight}");
      await user.click(await screen.findByRole("menuitemradio", { name: scope }));
      await user.click(screen.getByRole("menuitem", { name: "JSON (.json)" }));
      const file = JSON.parse(vi.mocked(downloadFile).mock.lastCall![0]);
      return (file.ideas ?? file).map(({ title }: Idea) => title).sort();
    };
    expect(await exported("Current results: 1 idea")).toEqual(["Beta"]);
    expect(await exported("All active ideas: 4 ideas")).toEqual(["Alpha", "Beta", "Delta", "Gamma"]);
  });
});

describe("a new idea", () => {
  it("keeps text that is too long, or not yet saved, and lands on the new row", async () => {
    const user = await show();
    await user.click(screen.getByRole("button", { name: "New idea" }));
    const field = () => screen.getByRole("textbox", { name: "Idea" });
    fireEvent.change(field(), { target: { value: "t".repeat(258) } });
    expect(field()).toHaveValue("t".repeat(258));
    expect(field()).toHaveAccessibleDescription("3 characters over the limit of 255.");
    expect(screen.getByRole("button", { name: "Create idea" })).toBeDisabled();
    fireEvent.change(field(), { target: { value: "Epsilon" } });
    // Neither Cancel nor Escape drops it without a question.
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(leaveQuestion()?.forms.map(({ label }) => label)).toEqual(["new idea “Epsilon”"]);
    act(() => answerLeaving(false));
    await user.keyboard("{Escape}");
    act(() => answerLeaving(false));
    expect(field()).toHaveValue("Epsilon");
    await user.selectOptions(screen.getByRole("combobox", { name: "Stage" }), "Supported");
    await user.click(screen.getByRole("button", { name: "Create idea" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Open idea: Epsilon" })).toHaveFocus());
    expect(useAppStore.getState().ideas.find(({ title }) => title === "Epsilon")).toMatchObject({ stage: "Supported" });
    await user.click(screen.getByRole("button", { name: "New idea" }));
    expect(field()).toHaveValue("");

    // What was given up does not come back.
    fireEvent.change(field(), { target: { value: "Zeta" } });
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    act(() => answerLeaving(true));
    await user.click(await screen.findByRole("button", { name: "New idea" }));
    expect(field()).toHaveValue("");
  });

  it("starts empty and stays open after one was given up whose save has no answer yet", async () => {
    const user = await show();
    const field = () => screen.getByRole("textbox", { name: "Idea" });
    const { rpc } = demoSupabase;
    let answer: (() => void) | undefined;
    vi.spyOn(demoSupabase, "rpc").mockImplementationOnce(((name: never, args: never) =>
      new Promise((resolve) => { answer = () => resolve(rpc.call(demoSupabase, name, args)); })) as never);
    await user.click(screen.getByRole("button", { name: "New idea" }));
    await user.type(field(), "Slow");
    await user.click(screen.getByRole("button", { name: "Create idea" }));
    await waitFor(() => expect(answer).toBeDefined());
    await user.keyboard("{Escape}");
    act(() => answerLeaving(true));

    await user.click(await screen.findByRole("button", { name: "New idea" }));
    await user.type(field(), "Next");
    await act(async () => answer!());
    await screen.findByText("Slow");
    expect(field()).toHaveValue("Next");
  });

  it("cannot be typed in while it is being saved, and is there again after a session that ended by itself", async () => {
    const user = await show();
    await user.click(screen.getByRole("button", { name: "New idea" }));
    const field = () => screen.getByRole("textbox", { name: "Idea" });
    await user.type(field(), "Eta");
    act(() => leaveAccount());
    cleanup();

    await show();
    await user.click(screen.getByRole("button", { name: "New idea" }));
    expect(field()).toHaveValue("Eta");
    let answer!: () => void;
    const { rpc } = demoSupabase;
    vi.spyOn(demoSupabase, "rpc").mockImplementationOnce(((...args: Parameters<typeof rpc>) =>
      new Promise<void>((resolve) => { answer = resolve; }).then(() => rpc.apply(demoSupabase, args))) as never);
    await user.keyboard("{Enter}");
    expect(field()).toBeDisabled();
    await act(async () => answer());
    expect(await screen.findByRole("button", { name: "Open idea: Eta" })).toBeInTheDocument();
  });

  it("opens from an address that asks for one", async () => {
    window.history.replaceState(null, "", "/ideas?new=1");
    await show();
    expect(await screen.findByRole("dialog", { name: "New idea" })).toBeInTheDocument();
  });
});

describe("the board", () => {
  it("has a column for each stage, and moves an idea by dragging or by its menu", async () => {
    const user = await show();
    await user.click(screen.getByRole("radio", { name: "Board" }));
    expect(rows("Developing")).toEqual(["Delta", "Gamma"]);
    expect(within(screen.getByRole("region", { name: /^Mature/ })).getByText("No ideas at this stage.")).toBeInTheDocument();

    const dataTransfer = { effectAllowed: "", setDragImage: vi.fn() };
    fireEvent.dragStart(screen.getByRole("link", { name: "Open idea: Alpha" }), { dataTransfer });
    fireEvent.drop(screen.getByRole("region", { name: /^Developing/ }), { dataTransfer });
    await waitFor(() => expect(rows("Developing")).toContain("Alpha"));
    await waitFor(() => expect(screen.getByRole("link", { name: "Open idea: Alpha" })).toHaveFocus());

    await menu(user, "Delta", "Move to", "Seed");
    await waitFor(() => expect(rows("Seed")).toEqual(["Delta"]));
    await waitFor(() => expect(screen.getByRole("link", { name: "Open idea: Delta" })).toHaveFocus());
  });

  it("is what the account finds again after a reload, unlike its search", async () => {
    const user = await show();
    await user.click(screen.getByRole("radio", { name: "Board" }));
    forgetAccount();
    const { ideaPlace } = await import("../../../components/ideas/ideaPlace");
    expect(ideaPlace(DEMO_USER_ID)).toMatchObject({ layout: "board", query: "" });
    expect(ideaPlace("someone-else")).toMatchObject({ layout: "list" });
  });
});
