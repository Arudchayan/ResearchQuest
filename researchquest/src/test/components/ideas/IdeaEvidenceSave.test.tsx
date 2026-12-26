import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { IdeaEvidenceSection } from "../../../components/ideas/IdeaEvidenceSection";
import { useIdeas } from "../../../hooks/useIdeas";
import { DEMO_USER_ID } from "../../../lib/demoData";
import { demoSupabase } from "../../../lib/demoSupabase";
import { useAppStore } from "../../../store/appStore";
import type { Idea, Note, Paper } from "../../../types/database";

const { toast } = vi.hoisted(() => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
vi.mock("sonner", () => ({ toast }));
vi.mock("../../../lib/supabase", async () => ({
  isDemoMode: false,
  supabase: (await import("../../../lib/demoSupabase")).demoSupabase,
}));

const at = "2026-01-01T00:00:00Z";
const note = (id: string) => ({ id, user_id: DEMO_USER_ID, title: id, markdown_body: "", tags: [], created_at: at, updated_at: at }) as Note;
const paper = (id: string) => ({ id, user_id: DEMO_USER_ID, title: id, authors: [], status: "to-read", created_at: at, updated_at: at }) as Paper;

const stored = {
  id: "idea-evidence", user_id: DEMO_USER_ID, title: "Idea", stage: "Developing",
  linked_note_ids: ["note-a", "note-b"], linked_paper_ids: ["paper-a"],
  evidence_annotations: { "note-a": { stance: "supports", rationale: "Written elsewhere" }, "paper-a": { stance: "challenges" } },
  created_at: at, updated_at: "2026-01-05T00:00:00.000Z",
} as Idea;
/** This tab's copy: older, and without the column at all. */
const { evidence_annotations: _annotations, ...incomplete } = { ...stored, linked_note_ids: ["note-b"], updated_at: at };

const read = async () =>
  (await demoSupabase.from("ideas").select("*").eq("id", stored.id).single()).data as unknown as Idea;

function Harness() {
  const { ideas, updateIdea } = useIdeas(DEMO_USER_ID);
  const idea = ideas.find(({ id }) => id === stored.id);
  return idea ? (
    <>
      <IdeaEvidenceSection idea={idea} onUpdate={updateIdea} />
      <button onClick={() => void updateIdea(idea.id, { success_criteria: "Replicates" })}>Edit criteria</button>
    </>
  ) : null;
}

async function annotate(id: string, rationale: string) {
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: `Edit evidence details for ${id}` }));
  await user.selectOptions(screen.getByLabelText(`Stance for ${id}`), "supports");
  await user.type(screen.getByLabelText(`Rationale for ${id}`), rationale);
  await user.click(screen.getByRole("button", { name: "Save evidence details" }));
}

beforeEach(async () => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  await demoSupabase.from("ideas").delete().eq("id", stored.id);
  await demoSupabase.from("ideas").insert(structuredClone(stored));
  useAppStore.setState({
    user: { id: DEMO_USER_ID } as never,
    notes: [note("note-a"), note("note-b"), note("note-c")], papers: [paper("paper-a")],
    ideas: [incomplete as Idea], selectedIdea: null,
  });
});

it("keeps every other annotation and link when this tab's copy is incomplete", async () => {
  render(<Harness />);
  await annotate("note-b", "Mine");
  await waitFor(async () => expect((await read()).evidence_annotations).toEqual({
    ...stored.evidence_annotations, "note-b": { stance: "supports", rationale: "Mine" },
  }));
  expect((await read()).linked_note_ids).toEqual(["note-a", "note-b"]);
  // The tab now shows what was missing from its copy.
  expect(await screen.findByText("Written elsewhere")).toBeInTheDocument();
});

it("adds and removes one link without undoing links made elsewhere", async () => {
  render(<Harness />);
  await userEvent.selectOptions(screen.getByRole("combobox", { name: "Link an existing note" }), "note-c");
  await waitFor(async () => expect((await read()).linked_note_ids).toEqual(["note-a", "note-b", "note-c"]));

  await userEvent.click(screen.getByRole("button", { name: "Remove paper-a from idea" }));
  await waitFor(async () => expect((await read()).linked_paper_ids).toEqual([]));
  expect(await read()).toMatchObject({
    linked_note_ids: ["note-a", "note-b", "note-c"],
    evidence_annotations: { "note-a": stored.evidence_annotations!["note-a"] },
  });
  expect((await read()).evidence_annotations).not.toHaveProperty("paper-a");
});

it("works the change out again when another device saves in between", async () => {
  render(<Harness />);
  const from = demoSupabase.from;
  let raced = false;
  vi.spyOn(demoSupabase, "from").mockImplementation(((table: string) => {
    const query = from(table as never) as any;
    const update = query.update.bind(query);
    query.update = (values: object) => {
      if (raced) return update(values);
      raced = true;
      // The other device's write lands after this tab read the row.
      const other = from("ideas" as never) as any;
      const won = other.update({ evidence_annotations: { "paper-a": { rationale: "Raced" } } }).eq("id", stored.id);
      const mine = update(values);
      const { maybeSingle } = mine;
      mine.maybeSingle = async () => { await won; return maybeSingle.call(mine); };
      return mine;
    };
    return query;
  }) as never);
  await annotate("note-b", "Mine");
  await waitFor(async () => expect((await read()).evidence_annotations).toEqual({
    "paper-a": { rationale: "Raced" }, "note-b": { stance: "supports", rationale: "Mine" },
  }));
});

it("says so when the evidence was unlinked elsewhere, and does not link it again", async () => {
  render(<Harness />);
  await demoSupabase.from("ideas").update({ linked_note_ids: ["note-a"] }).eq("id", stored.id);
  await annotate("note-b", "Mine");
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith(
    expect.stringContaining("no longer linked to the idea"), undefined));
  expect((await read()).linked_note_ids).toEqual(["note-a"]);
});

it("leaves stored links and annotations alone when another field is edited", async () => {
  render(<Harness />);
  await act(async () => { screen.getByRole("button", { name: "Edit criteria" }).click(); });
  await waitFor(async () => expect((await read()).success_criteria).toBe("Replicates"));
  expect(await read()).toMatchObject({
    linked_note_ids: stored.linked_note_ids, linked_paper_ids: stored.linked_paper_ids,
    evidence_annotations: stored.evidence_annotations,
  });
});
