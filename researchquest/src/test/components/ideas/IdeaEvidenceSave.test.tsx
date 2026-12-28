import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { useIdeas } from "../../../hooks/useIdeas";
import { DEMO_USER_ID } from "../../../lib/demoData";
import { demoSupabase } from "../../../lib/demoSupabase";
import { openClash } from "../../../lib/rowSaves";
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
/** This tab's copy: older, and without the annotations. */
const incomplete = { ...stored, linked_note_ids: ["note-b"], evidence_annotations: undefined, updated_at: at };

const read = async () =>
  (await demoSupabase.from("ideas").select("*").eq("id", stored.id).single()).data as unknown as Idea;

type Change = NonNullable<Parameters<ReturnType<typeof useIdeas>["updateIdea"]>[1]["evidence_change"]>;

/** Saves a change the way the evidence form and the ledger do. */
async function change(evidence_change: Change) {
  const { result } = renderHook(() => useIdeas(DEMO_USER_ID));
  await act(async () => { await result.current.updateIdea(stored.id, { evidence_change }, "Developing"); });
}
const annotate = (id: string, rationale: string) => change({ annotate: id, annotation: { stance: "supports", rationale } });

beforeEach(async () => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  await demoSupabase.from("ideas").delete().eq("id", stored.id);
  await demoSupabase.from("ideas").insert(structuredClone(stored));
  useAppStore.setState({
    user: { id: DEMO_USER_ID } as never,
    notes: [note("note-a"), note("note-b"), note("note-c")], papers: [paper("paper-a")],
    ideas: [incomplete], selectedIdea: null,
  });
});

it("keeps every other annotation and link when this tab's copy is incomplete", async () => {
  await annotate("note-b", "Mine");
  await waitFor(async () => expect((await read()).evidence_annotations).toEqual({
    ...stored.evidence_annotations, "note-b": { stance: "supports", rationale: "Mine" },
  }));
  expect((await read()).linked_note_ids).toEqual(["note-a", "note-b"]);
  // The tab now shows what was missing from its copy.
  expect(useAppStore.getState().ideas[0]!.evidence_annotations).toHaveProperty("note-a.rationale", "Written elsewhere");
});

it("reads an idea that the list lacks, and keeps the rest of its evidence", async () => {
  useAppStore.setState({ ideas: [] });
  const { result } = renderHook(() => useIdeas(DEMO_USER_ID));
  const annotation = { stance: "supports", rationale: "Mine" } as const;
  const save = (id: string, base?: Partial<Idea>) =>
    act(() => result.current.updateIdea(id, { evidence_change: { use: "note-c", kind: "note", annotation } }, undefined, base));

  expect(await save("deleted")).toBe(false);
  expect(toast.error).toHaveBeenCalledWith("The evidence was not saved, because its idea could not be read.");

  // What the form showed as recorded when typing began.
  expect(await save(stored.id, { evidence_annotations: stored.evidence_annotations })).toBe(true);
  expect(await read()).toMatchObject({
    linked_note_ids: ["note-a", "note-b", "note-c"], linked_paper_ids: ["paper-a"],
    evidence_annotations: { ...stored.evidence_annotations, "note-c": annotation },
  });
});

it("removes a link and its judgement from an idea that the list lacks", async () => {
  useAppStore.setState({ ideas: [] });
  await change({ unlink: "note-a" });
  await waitFor(async () => expect((await read()).linked_note_ids).toEqual(["note-b"]));
  expect((await read()).evidence_annotations).toEqual({ "paper-a": { stance: "challenges" } });
});

it("asks before it replaces what an idea that the list lacks records about the same source", async () => {
  useAppStore.setState({ ideas: [] });
  const { result } = renderHook(() => useIdeas(DEMO_USER_ID));
  const annotation = { rationale: "Mine" };
  expect(await act(() => result.current.updateIdea(stored.id, { evidence_change: { use: "note-a", kind: "note", annotation } }))).toBe(false);
  expect(openClash("ideas", stored.id)?.fields).toEqual(["evidence_annotations"]);
  expect((await read()).evidence_annotations).toEqual(stored.evidence_annotations);
});

it("adds and removes one link without undoing links made elsewhere", async () => {
  await change({ kind: "note", use: "note-c", annotation: {} });
  await waitFor(async () => expect((await read()).linked_note_ids).toEqual(["note-a", "note-b", "note-c"]));

  await change({ unlink: "paper-a" });
  await waitFor(async () => expect((await read()).linked_paper_ids).toEqual([]));
  expect(await read()).toMatchObject({
    linked_note_ids: ["note-a", "note-b", "note-c"],
    evidence_annotations: { "note-a": stored.evidence_annotations!["note-a"] },
  });
  expect((await read()).evidence_annotations).not.toHaveProperty("paper-a");
});

it("works the change out again when another device saves in between", async () => {
  // The other device's write lands after this tab read the row.
  const from = demoSupabase.from.bind(demoSupabase);
  let raced = false;
  vi.spyOn(demoSupabase, "from").mockImplementation((table) => {
    const query = from(table);
    const update = query.update.bind(query);
    vi.spyOn(query, "update").mockImplementation((values) => {
      const mine = update(values);
      if (raced) return mine;
      raced = true;
      const write = mine.then.bind(mine);
      vi.spyOn(mine, "then").mockImplementation((...then) => Promise.resolve(
        from("ideas").update({ evidence_annotations: { "paper-a": { rationale: "Raced" } } }).eq("id", stored.id),
      ).then(() => write(...then)) as never);
      return mine;
    });
    return query;
  });
  await annotate("note-b", "Mine");
  await waitFor(async () => expect((await read()).evidence_annotations).toEqual({
    "paper-a": { rationale: "Raced" }, "note-b": { stance: "supports", rationale: "Mine" },
  }));
});

it("says so when the evidence was unlinked elsewhere, and does not link it again", async () => {
  await demoSupabase.from("ideas").update({ linked_note_ids: ["note-a"] }).eq("id", stored.id);
  await annotate("note-b", "Mine");
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith(
    expect.stringContaining("no longer linked to the idea")));
  expect((await read()).linked_note_ids).toEqual(["note-a"]);
});

it("leaves stored links and annotations alone when another field is edited", async () => {
  const { result } = renderHook(() => useIdeas(DEMO_USER_ID));
  await act(async () => { await result.current.updateIdea(stored.id, { success_criteria: "Replicates" }); });
  await waitFor(async () => expect((await read()).success_criteria).toBe("Replicates"));
  expect(await read()).toMatchObject({
    linked_note_ids: stored.linked_note_ids, linked_paper_ids: stored.linked_paper_ids,
    evidence_annotations: stored.evidence_annotations,
  });
});
