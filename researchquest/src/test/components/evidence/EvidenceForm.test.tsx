import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { EvidenceForm } from "../../../components/evidence/EvidenceForm";
import { IdeaDraftDialog } from "../../../components/ideas/IdeaDraftDialog";
import { EvidenceUses } from "../../../components/evidence/EvidenceUses";
import type { EvidenceRequest } from "../../../components/evidence/evidenceEntry";
import { EMPTY_EVIDENCE } from "../../../components/evidence/keptEvidence";
import { forgetAccount, leaveAccount } from "../../../lib/accountState";
import { buildDemoTables, DEMO_USER_ID } from "../../../lib/demoData";
import { demoSupabase, resetDemoTablesToSeed } from "../../../lib/demoSupabase";
import { keepEntry, keptEntries } from "../../../lib/keptEntry";
import { leaveQuestion, answerLeaving } from "../../../lib/unsavedText";
import { isHeldBack, openClash } from "../../../lib/rowSaves";
import { storedKeys } from "../../../utils/storageKeys";
import { useAppStore } from "../../../store/appStore";
import { useLibraryPagingStore } from "../../../store/libraryPagingStore";
import type { Idea, Note, Paper } from "../../../types/database";

vi.mock("../../../lib/supabase", async () => ({
  supabase: (await import("../../../lib/demoSupabase")).demoSupabase,
  isDemoMode: true,
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn(), dismiss: vi.fn() } }));

const paper = { kind: "paper", id: "paper-0009" } as const;
/** Uses paper-0009 as support already. */
const CITATIONS = "A citation in an AI answer is not evidence that the source says it";
/** Does not use it. */
const PASSAGES = "Retrieving more passages makes an answer more accurate";

const ideaCalled = (title: string) => useAppStore.getState().ideas.find((idea) => idea.title === title);

function open(request: EvidenceRequest) {
  const onClose = vi.fn();
  render(<EvidenceForm request={request} onClose={onClose} />);
  return { onClose, user: userEvent.setup(), form: screen.getByRole("dialog") };
}

type Rpc = typeof demoSupabase.rpc;
/** The next save goes through `change` on its way to the database. */
const nextSave = (change: (send: () => ReturnType<Rpc>, args: Record<string, unknown>) => unknown) => {
  const { rpc } = demoSupabase;
  vi.spyOn(demoSupabase, "rpc").mockImplementationOnce(((name: string, args: Record<string, unknown>) =>
    change(() => rpc.call(demoSupabase, name as never, args as never) as never, args)) as never);
};
const reason = (form: HTMLElement) => within(form).getByRole("textbox", { name: "Reason" });
const judgedElsewhere = (title: string, rationale: string) => act(() => {
  useAppStore.setState({
    ideas: useAppStore.getState().ideas.map((idea) => (idea.title === title
      ? { ...idea, evidence_annotations: { ...idea.evidence_annotations, "paper-0009": { stance: "supports" as const, rationale } } }
      : idea)),
  });
});

beforeEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  localStorage.clear();
  forgetAccount();
  resetDemoTablesToSeed();
  const { ideas, papers, notes } = buildDemoTables();
  useAppStore.setState({
    user: { id: DEMO_USER_ID } as never,
    ideas: ideas as unknown as Idea[], papers: papers as unknown as Paper[], notes: notes as unknown as Note[],
  });
});

describe("the evidence form", () => {
  it("records a selected passage, a judgement, a reason and a place, and says where it went", async () => {
    const { user, form, onClose } = open({ source: paper, quote: "Only half of the sentences were supported.", place: "abstract" });
    await user.type(within(form).getByRole("combobox", { name: "Idea" }), "more passages");
    await user.keyboard("{Enter}");
    // Enter chose the idea and did not send the form.
    expect(onClose).not.toHaveBeenCalled();
    expect(within(form).getByRole("textbox", { name: "Quotation" })).toHaveValue("Only half of the sentences were supported.");
    await user.click(within(form).getByRole("radio", { name: "Challenges" }));
    await user.type(within(form).getByRole("textbox", { name: "Reason" }), "More to cite is not better cited.");
    await user.click(within(form).getByRole("button", { name: "Add evidence" }));

    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    const idea = ideaCalled(PASSAGES)!;
    expect(idea.linked_paper_ids).toEqual(["paper-0014", "paper-0002", "paper-0009"]);
    expect(idea.evidence_annotations?.["paper-0009"]).toEqual({
      stance: "challenges", rationale: "More to cite is not better cited.", locator: "abstract", quote: "Only half of the sentences were supported.",
    });
    expect(toast.success).toHaveBeenCalledWith(`Used as evidence in “${PASSAGES}”`, expect.objectContaining({ action: expect.anything() }));
  });

  it("shows what an idea says about the source already, and adds a passage to it instead of replacing it", async () => {
    const ideas = useAppStore.getState().ideas.map((idea) => (idea.title === CITATIONS
      ? { ...idea, evidence_annotations: { ...idea.evidence_annotations, "paper-0009": { stance: "supports" as const, rationale: "Measured.", quote: "First passage.", locator: "p. 2" } } }
      : idea));
    useAppStore.setState({ ideas });
    const { user, form } = open({ source: paper, quote: "Second passage.", place: "abstract" });
    const option = within(form).getByRole("option", { name: new RegExp(CITATIONS) });
    expect(option).toHaveTextContent("Uses this paper");
    await user.click(option);
    expect(within(form).getByRole("radio", { name: "Supports" })).toBeChecked();
    expect(within(form).getByRole("textbox", { name: "Reason" })).toHaveValue("Measured.");
    expect(within(form).getByRole("textbox", { name: "Quotation" })).toHaveValue("First passage.\n\nSecond passage.");
    expect(within(form).getByRole("textbox", { name: "Place in the source" })).toHaveValue("p. 2; abstract");
  });

  it("starts from the idea that was last given evidence, and lets it be changed", async () => {
    const first = open({ source: paper });
    await first.user.click(within(first.form).getByRole("option", { name: new RegExp(PASSAGES) }));
    await first.user.click(within(first.form).getByRole("button", { name: "Add evidence" }));
    await waitFor(() => expect(first.onClose).toHaveBeenCalledOnce());
    cleanup();

    const { user, form } = open({ source: { kind: "paper", id: "paper-0010" } });
    expect(within(form).queryByRole("combobox")).not.toBeInTheDocument();
    expect(form).toHaveTextContent(PASSAGES);
    await user.click(within(form).getByRole("button", { name: "Change idea" }));
    expect(within(form).getByRole("combobox", { name: "Idea" })).toHaveFocus();
  });

  it("starts a new idea from what was searched for", async () => {
    const { user, form, onClose } = open({ source: paper });
    await user.type(within(form).getByRole("combobox", { name: "Idea" }), "Readers rarely open the source");
    await user.click(within(form).getByRole("option", { name: "New idea: “Readers rarely open the source”" }));
    expect(within(form).getByRole("textbox", { name: "New idea" })).toHaveValue("Readers rarely open the source");
    await user.click(within(form).getByRole("radio", { name: "Supports" }));
    await user.click(within(form).getByRole("button", { name: "Add evidence" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(ideaCalled("Readers rarely open the source")).toMatchObject({
      linked_paper_ids: ["paper-0009"], evidence_annotations: { "paper-0009": { stance: "supports" } },
    });
  });

  it("offers the papers and notes an open idea does not use yet, by author as well as title", async () => {
    const { user, form, onClose } = open({ ideaId: ideaCalled(PASSAGES)!.id });
    const field = within(form).getByRole("combobox", { name: "Paper or note" });
    await user.type(field, "liu");
    // Liu 2024 is evidence here already; Liu 2023 is not.
    expect(within(form).getAllByRole("option")).toHaveLength(1);
    expect(within(form).getByRole("option")).toHaveTextContent("Liu 2023");
    await user.keyboard("{Enter}");
    await user.click(within(form).getByRole("button", { name: "Add evidence" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(ideaCalled(PASSAGES)!.linked_paper_ids).toContain("paper-0009");
    // It is on the page the form was opened from.
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("does not cut a passage that is too long, and says by how much", async () => {
    const { user, form } = open({ source: paper, ideaId: ideaCalled(PASSAGES)!.id, quote: "x".repeat(2010) });
    expect(within(form).getByRole("textbox", { name: "Quotation" })).toHaveValue("x".repeat(2010));
    expect(within(form).getByRole("alert")).toHaveTextContent("10 characters over the limit of 2000.");
    expect(within(form).getByRole("button", { name: "Add evidence" })).toBeDisabled();
    await user.type(within(form).getByRole("textbox", { name: "Quotation" }), "{Backspace>10/}");
    expect(within(form).queryByRole("alert")).not.toBeInTheDocument();
    expect(within(form).getByRole("button", { name: "Add evidence" })).toBeEnabled();
  });

  it("asks before Escape throws a typed reason away, and not when nothing was typed", async () => {
    const request = { source: paper, ideaId: ideaCalled(PASSAGES)!.id };
    const first = open(request);
    await first.user.type(within(first.form).getByRole("textbox", { name: "Reason" }), "Because");
    await first.user.keyboard("{Escape}");
    expect(first.onClose).not.toHaveBeenCalled();
    expect(leaveQuestion()).not.toBeNull();
    act(() => answerLeaving(true));
    expect(first.onClose).toHaveBeenCalledOnce();
  });

  it("holds still while it saves, and gives the field back when that fails", async () => {
    const { user, form, onClose } = open({ source: paper });
    await user.type(within(form).getByRole("combobox", { name: "Idea" }), "Held");
    await user.click(within(form).getByRole("option", { name: "New idea: “Held”" }));
    await user.type(reason(form), "Because");
    let answer: ((reply: unknown) => void) | undefined;
    nextSave(() => new Promise((resolve) => { answer = resolve; }));
    act(() => reason(form).closest("form")!.requestSubmit());
    await waitFor(() => expect(reason(form)).toBeDisabled());
    await waitFor(() => expect(answer).toBeDefined());
    await act(async () => answer!({ data: null, error: { message: "rejected", code: "23514" }, status: 400 }));
    await waitFor(() => expect(reason(form)).toBeEnabled());
    expect(reason(form)).toHaveFocus();
    expect(reason(form)).toHaveValue("Because");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("can still be given up when a save never answers", async () => {
    const { user, form, onClose } = open({ source: paper });
    await user.type(within(form).getByRole("combobox", { name: "Idea" }), "Stuck");
    await user.click(within(form).getByRole("option", { name: "New idea: “Stuck”" }));
    await user.type(reason(form), "Because");
    nextSave(() => new Promise(() => {}));
    await user.click(within(form).getByRole("button", { name: "Add evidence" }));
    await waitFor(() => expect(reason(form)).toBeDisabled());
    await user.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
    act(() => answerLeaving(true));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("leaves the next form alone when that answer comes after all", async () => {
    const first = open({ source: paper });
    await first.user.type(within(first.form).getByRole("combobox", { name: "Idea" }), "Slow");
    await first.user.click(within(first.form).getByRole("option", { name: "New idea: “Slow”" }));
    let answer: (() => void) | undefined;
    nextSave((send) => new Promise((resolve) => { answer = () => resolve(send()); }));
    await first.user.click(within(first.form).getByRole("button", { name: "Add evidence" }));
    await waitFor(() => expect(answer).toBeDefined());
    cleanup();
    await act(async () => answer!());
    await waitFor(() => expect(ideaCalled("Slow")).toBeDefined());
    expect(first.onClose).not.toHaveBeenCalled();
  });

  it("stays open when a new idea was stored without its evidence, and the next save adds it to that idea", async () => {
    const { user, form, onClose } = open({ source: paper, quote: "A passage.", place: "p. 3" });
    await user.type(within(form).getByRole("combobox", { name: "Idea" }), "Stored bare");
    await user.click(within(form).getByRole("option", { name: "New idea: “Stored bare”" }));
    await user.type(reason(form), "Why");
    // As when the paper was deleted on another device a moment ago.
    nextSave((send, args) => {
      Object.assign(args, { p_linked_paper_ids: [], p_details: { ...(args["p_details"] as object), evidence_annotations: {} } });
      return send();
    });
    await user.click(within(form).getByRole("button", { name: "Add evidence" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("not all of the evidence was stored"), expect.anything()));
    expect(onClose).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalledWith(expect.stringContaining("Used as evidence"), expect.anything());
    expect(reason(form)).toHaveValue("Why");

    await user.click(within(form).getByRole("button", { name: "Add evidence" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(useAppStore.getState().ideas.filter(({ title }) => title === "Stored bare")).toHaveLength(1);
    expect(ideaCalled("Stored bare")!.evidence_annotations).toEqual({ "paper-0009": { rationale: "Why", quote: "A passage.", locator: "p. 3" } });
    // Takes the place of the message that asked to save again.
    expect(toast.success).toHaveBeenLastCalledWith("Used as evidence in “Stored bare”", expect.objectContaining({ id: vi.mocked(toast.error).mock.calls.at(-1)![1]!.id }));
  });

  it("does not replace a reason that was changed elsewhere while another was typed over it", async () => {
    const id = ideaCalled(CITATIONS)!.id;
    const { user, form } = open({ source: paper, ideaId: id });
    await user.type(reason(form), " And mine.");
    await demoSupabase.from("ideas").update({ evidence_annotations: { "paper-0009": { stance: "supports", rationale: "Theirs." } } }).eq("id", id);
    judgedElsewhere(CITATIONS, "Theirs.");
    await user.click(within(form).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(openClash("ideas", id)).toBeDefined());
    const { data } = await demoSupabase.from("ideas").select("*").eq("id", id).maybeSingle();
    expect((data as unknown as Idea).evidence_annotations).toMatchObject({ "paper-0009": { rationale: "Theirs." } });
  });

  it("adds what was typed to what the idea chosen next records already", async () => {
    const { user, form } = open({ source: paper });
    await user.click(within(form).getByRole("option", { name: new RegExp(PASSAGES) }));
    await user.type(reason(form), "Typed first.");
    judgedElsewhere(CITATIONS, "Recorded.");
    await user.click(within(form).getByRole("button", { name: "Change idea" }));
    await user.click(within(form).getByRole("option", { name: new RegExp(CITATIONS) }));
    expect(reason(form)).toHaveValue("Recorded.\n\nTyped first.");
  });

  it("takes only what was typed along, however often the idea is changed", async () => {
    const { user, form } = open({ source: paper });
    const choose = async (title: string) => {
      const change = within(form).queryByRole("button", { name: "Change idea" });
      if (change) await user.click(change);
      await user.click(within(form).getByRole("option", { name: new RegExp(title) }));
    };
    judgedElsewhere(CITATIONS, "Recorded.");
    await choose(PASSAGES);
    await user.type(reason(form), "Mine.");
    for (let round = 0; round < 2; round += 1) {
      await choose(CITATIONS);
      expect(reason(form)).toHaveValue("Recorded.\n\nMine.");
      await choose(PASSAGES);
      expect(reason(form)).toHaveValue("Mine.");
    }
    await choose(CITATIONS);
    await user.click(within(form).getByRole("button", { name: "Change idea" }));
    await user.click(within(form).getByRole("option", { name: "New idea" }));
    expect(reason(form)).toHaveValue("Mine.");
  });

  it("takes all of a text along that only starts with the same letters as the recorded one", async () => {
    judgedElsewhere(CITATIONS, "No");
    const { user, form } = open({ source: paper });
    await user.click(within(form).getByRole("option", { name: new RegExp(CITATIONS) }));
    await user.clear(reason(form));
    await user.type(reason(form), "Not one of them held up.");
    await user.click(within(form).getByRole("button", { name: "Change idea" }));
    await user.click(within(form).getByRole("option", { name: new RegExp(PASSAGES) }));
    expect(reason(form)).toHaveValue("Not one of them held up.");
  });

  it("does not call a reason changed elsewhere a clash when nothing was typed over the old one", async () => {
    const { user, form, onClose } = open({ source: paper });
    await user.click(within(form).getByRole("option", { name: new RegExp(CITATIONS) }));
    const { id } = ideaCalled(CITATIONS)!;
    judgedElsewhere(CITATIONS, "Newer.");
    await demoSupabase.from("ideas").update({ evidence_annotations: ideaCalled(CITATIONS)!.evidence_annotations! }).eq("id", id);
    await user.type(reason(form), " Mine.");
    await user.click(within(form).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(openClash("ideas", id)).toBeUndefined();
    expect(ideaCalled(CITATIONS)!.evidence_annotations!["paper-0009"]!.rationale).toBe("Newer. Mine.");
  });

  it("keeps the fields, and asks for another idea, when the idea is deleted elsewhere", async () => {
    const { user, form } = open({ source: paper, ideaId: ideaCalled(PASSAGES)!.id });
    await user.type(reason(form), "Because");
    act(() => useAppStore.setState({ ideas: useAppStore.getState().ideas.filter(({ title }) => title !== PASSAGES) }));
    expect(reason(form)).toHaveValue("Because");
    await user.click(within(form).getByRole("option", { name: new RegExp(CITATIONS) }));
    expect((reason(form) as HTMLTextAreaElement).value).toMatch(/Because$/);
    await user.click(within(form).getByRole("button", { name: "Save" }));
    // This page is not that idea's, so it says where the evidence went.
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith(`Used as evidence in “${CITATIONS}”`, expect.anything()));
  });

  it("does not say it is used while the save still waits for a connection", async () => {
    const { user, form, onClose } = open({ source: paper });
    await user.click(within(form).getByRole("option", { name: new RegExp(PASSAGES) }));
    const offline = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    await user.click(within(form).getByRole("button", { name: "Add evidence" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(isHeldBack("ideas", ideaCalled(PASSAGES)!.id)).toBe(true);
    expect(toast.success).not.toHaveBeenCalled();
    offline.mockRestore();
  });

  it("has the text again after a session that ended by itself, in the form it was typed in", async () => {
    const id = ideaCalled(PASSAGES)!.id;
    const first = open({ source: paper, ideaId: id });
    await first.user.type(reason(first.form), "Because");
    await first.user.click(within(first.form).getByRole("radio", { name: "Challenges" }));
    act(() => leaveAccount());
    cleanup();

    const other = open({ source: { kind: "paper", id: "paper-0010" }, ideaId: id });
    expect(reason(other.form)).toHaveValue("");
    cleanup();

    const { form } = open({ source: paper, ideaId: id });
    expect(reason(form)).toHaveValue("Because");
    expect(within(form).getByRole("radio", { name: "Challenges" })).toBeChecked();
    expect(storedKeys("rq:new-entry")).toEqual([]);
  });

  it("shows and keeps what was recorded when its idea is no longer loaded", async () => {
    const recorded = { stance: "supports", rationale: "Old", locator: "p. 4", quote: "Recorded." } as const;
    const change = { annotate: paper.id, annotation: { ...recorded, rationale: "Old, and better" } };
    const id = "an-older-idea";
    keepEntry(DEMO_USER_ID, "evidence", {
      typed: { rationale: "Old, and better" }, change, source: paper, ideaId: id, newTitle: null, typedOver: { id, annotations: { [paper.id]: recorded } },
    });
    const { user, form } = open({ source: paper });
    expect(within(form).getByRole("textbox", { name: "Quotation" })).toHaveValue("Recorded.");
    expect(within(form).getByRole("radio", { name: "Supports" })).toBeChecked();
    await user.type(reason(form), " still");
    act(() => leaveAccount());
    cleanup();
    expect(keptEntries(DEMO_USER_ID, "evidence", EMPTY_EVIDENCE).map(({ entry }) => entry.change))
      .toEqual([{ ...change, annotation: { ...recorded, rationale: "Old, and better still" } }]);
  });

  it("names an idea that is no longer loaded as an older one, and stores the text there", async () => {
    const idea = ideaCalled(PASSAGES)!;
    const first = open({ source: paper, ideaId: idea.id });
    await first.user.type(reason(first.form), "Because");
    act(() => leaveAccount());
    cleanup();
    act(() => useAppStore.setState({ ideas: useAppStore.getState().ideas.filter(({ id }) => id !== idea.id) }));

    const { user, form, onClose } = open({ source: paper });
    expect(within(form).getByText("An older idea that is not loaded")).toBeVisible();
    await user.clear(reason(form));
    await user.type(reason(form), "Because");
    await user.click(within(form).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const { data } = await demoSupabase.from("ideas").select("*").eq("id", idea.id).single();
    expect((data as unknown as Idea).evidence_annotations?.[paper.id]).toEqual({ rationale: "Because" });
    expect(toast.success).toHaveBeenCalledWith("Used as evidence in an older idea", expect.anything());
  });

  it("has the selected passage again too, and each entry of its own", async () => {
    const id = ideaCalled(PASSAGES)!.id;
    const typed = [[paper, "First"], [{ kind: "paper", id: "paper-0010" }, "Second"]] as const;
    for (const [source, text] of typed) {
      const { user, form } = open({ source, ideaId: id, quote: `Passage ${text}`, place: "abstract" });
      await user.type(reason(form), text);
      act(() => leaveAccount());
      cleanup();
    }
    expect(storedKeys("rq:new-entry")).toHaveLength(2);
    for (const [source, text] of typed) {
      const { form } = open({ source, ideaId: id });
      expect(reason(form)).toHaveValue(text);
      expect(within(form).getByRole("textbox", { name: "Quotation" })).toHaveValue(`Passage ${text}`);
      expect(within(form).getByRole("textbox", { name: "Place in the source" })).toHaveValue("abstract");
      cleanup();
    }
    expect(storedKeys("rq:new-entry")).toEqual([]);
  });
});

describe("sources outside the loaded part of the library", () => {
  const unload = () => act(() => useAppStore.setState({ papers: useAppStore.getState().papers.filter(({ id }) => id !== "paper-0009") }));

  it("are read by their id, and only called missing once they were looked for", async () => {
    unload();
    const { form } = open({ source: paper, ideaId: ideaCalled(PASSAGES)!.id });
    expect(form).toHaveTextContent("Paper not loaded yet");
    expect(await within(form).findByText(/Liu 2023/)).toBeInTheDocument();
    cleanup();
    const gone = open({ source: { kind: "paper", id: "paper-gone" }, ideaId: ideaCalled(PASSAGES)!.id });
    expect(await within(gone.form).findByText(/Paper not in your library/)).toBeInTheDocument();
  });

  it("are in the draft, which waits when they cannot be read", async () => {
    unload();
    const rows = () => useAppStore.getState().notes.length;
    const before = rows();
    const user = userEvent.setup();
    const { from } = demoSupabase;
    const offline = vi.spyOn(demoSupabase, "from").mockImplementation(((table: string) => {
      if (table === "papers") throw new Error("Failed to fetch");
      return from.call(demoSupabase, table as never);
    }) as never);
    render(<IdeaDraftDialog idea={ideaCalled(CITATIONS)!} onClose={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: "Create note" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("couldn’t be loaded")));
    expect(rows()).toBe(before);

    offline.mockRestore();
    await user.click(screen.getByRole("button", { name: "Create note" }));
    await waitFor(() => expect(rows()).toBe(before + 1));
    const draft = useAppStore.getState().notes.find(({ tags }) => tags?.includes("draft"))!;
    expect(draft.markdown_body).toContain("Liu");
    expect(draft.markdown_body).not.toContain("not found in your library");
  });
});

describe("where a source is used", () => {
  it("lists the ideas with the judgement and the reason, and can undo taking one away", async () => {
    const user = userEvent.setup();
    render(<EvidenceUses source={paper} ask={vi.fn()} />);
    const uses = within(screen.getByRole("list", { name: "Ideas" }));
    expect(uses.getAllByRole("listitem")).toHaveLength(2);
    const row = uses.getByRole("link", { name: CITATIONS }).closest("li")!;
    expect(row).toHaveTextContent("Supports");
    expect(row).toHaveTextContent("About a quarter of citations");

    const before = ideaCalled(CITATIONS)!.evidence_annotations!["paper-0009"];
    await user.click(within(row).getByRole("button", { name: `More actions: ${CITATIONS}` }));
    await user.click(screen.getByRole("menuitem", { name: "Remove from this idea" }));
    await waitFor(() => expect(uses.getAllByRole("listitem")).toHaveLength(1));
    expect(ideaCalled(CITATIONS)!.linked_paper_ids).not.toContain("paper-0009");

    const { action } = vi.mocked(toast.success).mock.calls.at(-1)![1] as unknown as { action: { onClick: () => void } };
    act(() => action.onClick());
    await waitFor(() => expect(uses.getAllByRole("listitem")).toHaveLength(2));
    expect(ideaCalled(CITATIONS)!.evidence_annotations!["paper-0009"]).toEqual(before);
  });
});

it("says that older ideas are left out of the count while some are not loaded", () => {
  const hint = "Older ideas that are not loaded are left out.";
  render(<EvidenceUses source={paper} ask={vi.fn()} />);
  expect(screen.queryByText(hint)).toBeNull();
  act(() => useLibraryPagingStore.getState().setPage("ideas", { loadOlder: vi.fn(), loading: false, done: false, error: null }));
  expect(screen.getByText(hint)).toBeVisible();
});
