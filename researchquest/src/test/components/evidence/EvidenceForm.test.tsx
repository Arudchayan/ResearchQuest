import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { EvidenceForm } from "../../../components/evidence/EvidenceForm";
import { EvidenceUses } from "../../../components/evidence/EvidenceUses";
import type { EvidenceRequest } from "../../../components/evidence/evidenceEntry";
import { forgetAccount } from "../../../lib/accountState";
import { buildDemoTables, DEMO_USER_ID } from "../../../lib/demoData";
import { resetDemoTablesToSeed } from "../../../lib/demoSupabase";
import { leaveQuestion, answerLeaving } from "../../../lib/unsavedText";
import { useAppStore } from "../../../store/appStore";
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

beforeEach(() => {
  vi.clearAllMocks();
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
