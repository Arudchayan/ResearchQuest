import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { keepIdeaEdit, keptIdeaEdit } from "../../../components/ideas/ideaEdit";
import { IdeaInspector } from "../../../components/ideas/IdeaInspector";
import { forgetAccount, leaveAccount } from "../../../lib/accountState";
import { buildDemoTables, DEMO_USER_ID } from "../../../lib/demoData";
import { demoSupabase, resetDemoTablesToSeed } from "../../../lib/demoSupabase";
import { answerLeaving, askBeforeLeaving, leaveQuestion } from "../../../lib/unsavedText";
import { openClash } from "../../../lib/rowSaves";
import { useAppStore } from "../../../store/appStore";
import { TooltipProvider } from "../../../components/ui/tooltip";
import type { Idea, Note, Paper } from "../../../types/database";
import { downloadFile } from "../../../utils/export";

vi.mock("../../../lib/supabase", async () => ({
  supabase: (await import("../../../lib/demoSupabase")).demoSupabase,
  isDemoMode: true,
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn(), dismiss: vi.fn() } }));
vi.mock("../../../components/topics/TopicSelector", () => ({ TopicSelector: () => null }));
vi.mock("../../../utils/export", async (original) => ({ ...(await original<object>()), downloadFile: vi.fn() }));

/** For: Izacard 2021. Against: Liu 2024. Not yet judged: a note. */
const ID = "idea-0003";
const NOTE = "Attention mechanisms literature map";
const LIU = "Lost in the Middle: How Language Models Use Long Contexts";
const IZACARD = "Leveraging Passage Retrieval with Generative Models for Open Domain Question Answering";

const current = () => useAppStore.getState().ideas.find(({ id }) => id === ID)!;
/** Changes the idea on the server, and here unless another device did it. */
const change = async (updates: Partial<Idea>, elsewhere = false) => {
  await demoSupabase.from("ideas").update(updates).eq("id", ID);
  const { data } = await demoSupabase.from("ideas").select("*").eq("id", ID).single();
  if (!elsewhere) act(() => useAppStore.setState({ ideas: useAppStore.getState().ideas.map((idea) => (idea.id === ID ? data as unknown as Idea : idea)) }));
};

const onDelete = vi.fn();
function Page() {
  const idea = useAppStore((state) => state.ideas.find(({ id }) => id === ID));
  return <TooltipProvider>{idea && <IdeaInspector idea={idea} onClose={vi.fn()} onDelete={onDelete} />}</TooltipProvider>;
}
const show = () => {
  const view = render(<Page />);
  return { ...view, user: userEvent.setup() };
};
const entries = (side: string) => within(screen.getByRole("list", { name: side }));
const choose = async (user: ReturnType<typeof userEvent.setup>, item: string, menu = `More actions: ${current().title}`) => {
  await user.click(screen.getByRole("button", { name: menu }));
  await user.click(await screen.findByRole("menuitem", { name: item }));
};

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  forgetAccount();
  resetDemoTablesToSeed();
  window.history.replaceState(null, "", `/ideas/${ID}`);
  const { ideas, papers, notes } = buildDemoTables();
  useAppStore.setState({
    user: { id: DEMO_USER_ID } as never, tasks: [],
    ideas: ideas as unknown as Idea[], papers: papers as unknown as Paper[], notes: notes as unknown as Note[],
  });
});

describe("the evidence of an open idea", () => {
  it("puts what speaks for it beside what speaks against it, with the source, the reason, the place and the passage", async () => {
    await change({ evidence_annotations: { ...current().evidence_annotations, "paper-0002": { stance: "challenges", rationale: "Only 1.5% better.", locator: "p. 9", quote: "Performance saturates." } } });
    show();
    expect(screen.getByText("1 for, 1 against. 1 not yet judged.")).toBeInTheDocument();
    expect(entries("For").getByRole("link", { name: "Izacard 2021" })).toHaveAttribute("href", "/papers/paper-0014");
    const against = entries("Against");
    expect(against.getByRole("listitem")).toHaveTextContent(`Liu 2024, p. 9${LIU}`);
    expect(against.getByText("Only 1.5% better.")).toBeInTheDocument();
    expect(against.getByText("Performance saturates.").closest("blockquote")).not.toBeNull();
    expect(entries("Not yet judged").getByRole("link", { name: NOTE })).toHaveAttribute("href", "/notes/note-0004");
  });

  it("says what is missing and never concludes", async () => {
    await change({ linked_note_ids: [], linked_paper_ids: ["paper-0014", "paper-gone"], evidence_annotations: { "paper-0014": { stance: "supports" }, "paper-gone": { stance: "supports", rationale: "Why" } } });
    show();
    expect(screen.getByText("2 for, 0 against. You have not recorded any counter-evidence.")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Against" })).getByText("Nothing recorded yet.")).toBeInTheDocument();
    // An entry without a reason asks for one; a source that was deleted can still be taken away.
    expect(entries("For").getByRole("button", { name: `Add reason: ${IZACARD}` })).toBeInTheDocument();
    expect(await entries("For").findByText("Paper not in your library")).toBeInTheDocument();
    expect(entries("For").getByRole("button", { name: "More actions: Paper not in your library" })).toBeInTheDocument();
  });

  it("tells an idea without any what to do, and shows no empty columns", async () => {
    await change({ linked_note_ids: [], linked_paper_ids: [], evidence_annotations: {} });
    const { user } = show();
    expect(screen.getByText("No evidence yet.")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "For" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Add evidence" }));
    expect(screen.getByRole("combobox", { name: "Paper or note" })).toBeInTheDocument();
  });

  it("judges one source after another from the keyboard, then goes to the last one in its new place", async () => {
    await change({ linked_paper_ids: ["paper-0002", "paper-0014"], linked_note_ids: [], evidence_annotations: {} });
    const { user } = show();
    screen.getByRole("button", { name: `Supports: ${LIU}` }).focus();
    await user.keyboard("{Tab}{Enter}");
    await waitFor(() => expect(screen.getByRole("button", { name: `Supports: ${IZACARD}` })).toHaveFocus());
    expect(screen.getByText(`${LIU}: Challenges`)).toHaveAttribute("role", "status");
    await user.keyboard("{Enter}");
    await waitFor(() => expect(entries("For").getByRole("link", { name: "Izacard 2021" })).toHaveFocus());
    expect(current().evidence_annotations).toEqual({ "paper-0002": { stance: "challenges" }, "paper-0014": { stance: "supports" } });
  });

  it("changes a judgement without losing the reason, and undoes a removal", async () => {
    const before = current().evidence_annotations!["paper-0002"]!;
    const { user } = show();
    await choose(user, "Change to Supports", `More actions: ${LIU}`);
    await waitFor(() => expect(entries("For").getByRole("link", { name: "Liu 2024" })).toHaveFocus());
    expect(current().evidence_annotations!["paper-0002"]).toEqual({ ...before, stance: "supports" });

    await choose(user, "Remove from this idea", `More actions: ${LIU}`);
    await waitFor(() => expect(current().linked_paper_ids).not.toContain("paper-0002"));
    const { action } = vi.mocked(toast.success).mock.calls.at(-1)![1] as unknown as { action: { onClick: () => void } };
    act(() => action.onClick());
    await waitFor(() => expect(entries("For").getByText(before.rationale!)).toBeInTheDocument());
  });

  it("does not bring back a source that was removed on another device while its reason was edited", async () => {
    const { user } = show();
    await choose(user, "Edit evidence", `More actions: ${LIU}`);
    await user.type(screen.getByRole("textbox", { name: "Reason" }), " More.");
    await change({ linked_paper_ids: ["paper-0014"], evidence_annotations: { "paper-0014": current().evidence_annotations!["paper-0014"]! } }, true);
    await user.click(screen.getByRole("button", { name: "Save" }));
    // The notice above the page asks what to do with it; until then nothing is lost and nothing is linked again.
    await waitFor(() => expect(openClash("ideas", ID)?.reason).toBe("changed"));
    const { data } = await demoSupabase.from("ideas").select("*").eq("id", ID).single();
    expect((data as unknown as Idea).linked_paper_ids).toEqual(["paper-0014"]);
  });
});

describe("an edit of the idea's own words", () => {
  const description = () => screen.getByRole("textbox", { name: "Description" });

  it("holds the tab open while it is not saved, and not a moment longer", async () => {
    /** True when the browser would ask first. */
    const asks = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
    const { user } = show();
    await user.click(screen.getByRole("button", { name: "Edit idea" }));
    expect(asks()).toBe(false);
    await user.type(description(), " More.");
    expect(asks()).toBe(true);
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Save changes" })).not.toBeInTheDocument());
    expect(asks()).toBe(false);
  });

  it("is there again after a session that ended by itself", async () => {
    const first = show();
    await first.user.click(screen.getByRole("button", { name: "Edit idea" }));
    await first.user.type(description(), " Typed last.");
    act(() => leaveAccount());
    first.unmount();

    const { user } = show();
    const edit = screen.queryByRole("button", { name: "Edit idea" });
    if (edit) await user.click(edit);
    expect((description() as HTMLTextAreaElement).value).toMatch(/ Typed last\.$/);
  });
});

describe("drafting from the evidence", () => {
  it("starts a cited note from what is recorded and opens it", async () => {
    const { user } = show();
    await user.click(screen.getByRole("button", { name: "Draft from evidence" }));
    const form = within(screen.getByRole("dialog"));
    expect(form.getByText("1 for, 1 against. 1 not yet judged.")).toBeInTheDocument();
    await user.selectOptions(form.getByRole("combobox", { name: "Citation style" }), "harvard");
    await user.click(form.getByRole("button", { name: "Create note" }));
    await waitFor(() => expect(window.location.pathname).toMatch(/^\/notes\//));
    const note = useAppStore.getState().selectedNote!;
    expect(note.tags).toEqual(["draft"]);
    expect(note.linked_entity_ids).toEqual(expect.arrayContaining([ID, "paper-0002", "paper-0014"]));
    const headings = note.markdown_body.match(/^## .+$/gm);
    expect(headings).toEqual(["## The case for", "## The case against", "## What would change my mind", "## References"]);
    expect(note.markdown_body).toContain("(Liu *et al.*, 2024)");
  });
});

describe("what surrounds the evidence", () => {
  it("asks why before a stage that claims evidence, and keeps the answer in the history", async () => {
    const { user } = show();
    const stage = screen.getByRole("combobox", { name: "Stage" });
    await user.selectOptions(stage, "Supported");
    expect(screen.getByRole("dialog")).toHaveTextContent("Recorded so far: 1 for, 1 against. 1 not yet judged.");
    await user.click(screen.getByRole("button", { name: "Keep in Developing" }));
    expect(stage).toHaveValue("Developing");

    await user.selectOptions(stage, "Supported");
    await user.type(screen.getByRole("textbox", { name: "Why now?" }), " Two replications ");
    await user.click(screen.getByRole("button", { name: "Move to Supported" }));
    await waitFor(() => expect(stage).toHaveValue("Supported"));
    const history = screen.getByRole("list", { name: "History" });
    expect(within(history).getAllByRole("listitem")[0]).toHaveTextContent(/Developing to Supported\s*Two replications/);
    expect(within(history).getAllByRole("listitem").at(-1)).toHaveTextContent("Added");
  });

  it("does not ask before a stage that claims nothing", async () => {
    const { user } = show();
    await user.selectOptions(screen.getByRole("combobox", { name: "Stage" }), "Seed");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await waitFor(() => expect(current().stage).toBe("Seed"));
  });

  it("says when a review is due, and clears it when it is done", async () => {
    await change({ next_review_date: "2020-02-03" });
    const { user } = show();
    expect(screen.getByText("Due")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Mark reviewed" }));
    await waitFor(() => expect(current().next_review_date).toBeNull());
    expect(screen.queryByText("Due")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Next review date")).toHaveFocus();
  });

  it("does not store the years a date passes through while it is typed", async () => {
    await change({ next_review_date: null });
    show();
    const field = screen.getByLabelText("Next review date");
    fireEvent.change(field, { target: { value: "0202-05-01" } });
    fireEvent.blur(field);
    expect(field).toHaveValue("");
    fireEvent.change(field, { target: { value: "2099-05-01" } });
    fireEvent.blur(field);
    await waitFor(() => expect(current().next_review_date).toBe("2099-05-01"));
  });

  it("shows the description as safe Markdown", async () => {
    await change({ description: "1. First\n2. Second\n\n[Docs](https://example.com)\n\n<script>alert(1)</script><b>raw</b>" });
    const { container } = show();
    expect(container.querySelectorAll("ol:not([aria-label]) > li")).toHaveLength(2);
    expect(screen.getByRole("link", { name: "Docs" })).toHaveAttribute("href", "https://example.com");
    expect(container.querySelector("script, b")).toBeNull();
  });

  it("keeps deleting, archiving, exporting and a task within reach", async () => {
    const { user } = show();
    await user.click(screen.getByRole("button", { name: `More actions: ${current().title}` }));
    (await screen.findByRole("menuitem", { name: "Export idea" })).focus();
    await user.keyboard("{ArrowRight}");
    await user.click(await screen.findByRole("menuitem", { name: "CSV" }));
    expect(downloadFile).toHaveBeenCalledWith(expect.stringContaining(current().title), expect.stringMatching(/^idea-retrieving-more.*\.csv$/), "text/csv");
    await choose(user, "Archive idea");
    await waitFor(() => expect(current().archived_at).toBeTruthy());
    expect(screen.getByText("Archived")).toBeInTheDocument();
    await choose(user, "Restore from archive");
    await waitFor(() => expect(current().archived_at).toBeNull());
    await choose(user, "Delete idea");
    expect(onDelete).toHaveBeenCalledWith(expect.objectContaining({ id: ID }));
    await choose(user, "Make a task");
    await waitFor(() => expect(useAppStore.getState().tasks).toHaveLength(1));
    // Planning work is not evidence: the idea does not become Supported by it.
    expect(current().stage).toBe("Developing");
    await choose(user, "Open task");
    expect(window.location.pathname).toMatch(/^\/tasks\//);
  });
});

describe("editing the idea's own words", () => {
  const field = (name: string) => screen.getByRole("textbox", { name });

  it("begins at the criteria when that is what was asked for, and gives the focus back", async () => {
    const { user } = show();
    await user.click(screen.getByRole("button", { name: "Edit criteria" }));
    expect(field("Success criterion")).toHaveFocus();
    await user.clear(field("Success criterion"));
    await user.type(field("Success criterion"), "Three replications");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Edit idea" })).toHaveFocus());
    expect(current().success_criteria).toBe("Three replications");
  });

  it("refuses text that is too long and says by how much, but lets older long text be", async () => {
    await change({ description: "d".repeat(6000) });
    const { user } = show();
    await user.click(screen.getByRole("button", { name: "Edit idea" }));
    fireEvent.change(field("Idea"), { target: { value: "t".repeat(258) } });
    expect(field("Idea")).toHaveAccessibleDescription("3 characters over the limit of 255.");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(current().title).not.toMatch(/^t+$/);
    fireEvent.change(field("Idea"), { target: { value: "Renamed" } });
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(current().title).toBe("Renamed"));
  });

  it("asks before typed text is left behind", async () => {
    const { user } = show();
    await user.click(screen.getByRole("button", { name: "Edit idea" }));
    const leave = vi.fn();
    act(() => { askBeforeLeaving(leave); });
    expect(leave).toHaveBeenCalledOnce();
    await user.type(field("Description"), " More.");
    act(() => { askBeforeLeaving(leave); });
    expect(leaveQuestion()?.forms.map(({ label }) => label)).toEqual([`idea “${current().title}”`]);
    act(() => answerLeaving(false));
    expect(leave).toHaveBeenCalledOnce();
  });

  it("goes on with an edit that the session ended on, over the values it was typed on", async () => {
    const base = { title: current().title, description: "Old", stage: "Developing" as const, success: "", falsification: "", reviewDate: "" };
    keepIdeaEdit(DEMO_USER_ID, ID, { base, edit: { ...base, title: "Typed before" } });
    const { user } = show();
    expect(field("Idea")).toHaveValue("Typed before");
    expect(keptIdeaEdit(DEMO_USER_ID, ID)).toBeNull();
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(current().title).toBe("Typed before"));
    // Only what was typed is sent: the rest of the page keeps its newer values.
    expect(current().description).not.toBe("Old");
  });
});
