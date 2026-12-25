import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EditorView } from "@codemirror/view";
import type { Paper, Note } from "../../types/database";
import { useCitationClusterInsert } from "../../components/editor/hooks/useCitationClusterInsert";

type State = { user: { id: string }; selectedNote: Pick<Note, "id" | "user_id" | "linked_entity_ids">; papers: Paper[] };
const seam = vi.hoisted(() => ({
  state: {} as State,
  listeners: new Set<(state: State) => void>(),
}));
vi.mock("../../store/appStore", () => ({
  useAppStore: {
    getState: () => seam.state,
    subscribe: (listener: (state: State) => void) => {
      seam.listeners.add(listener);
      return () => seam.listeners.delete(listener);
    },
  },
}));
vi.mock("../../hooks/useNotes", () => ({ NOTE_BODY_MAX_LENGTH: 100000 }));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

const paper = (id: string, name: string) => ({
  id, user_id: "owner", title: id, authors: [name], publication_date: "2024", source_url: `https://example.com/${id}`,
}) as Paper;
const a = paper("a", "Alpha, Ann"), b = paper("b", "Beta, Ben"), c = paper("c", "Gamma, Gail");
const doc = (text: string) => ({ length: text.length, toString: () => text });
function changeState(state: State) {
  seam.state = state;
  [...seam.listeners].forEach(listener => listener(state));
}
function fixture(text = "claim here", from = 0, to = 5) {
  const view = {
    state: { doc: doc(text), selection: { main: { from, to } } },
    dispatch: vi.fn(({ changes }: { changes: { from: number; to: number; insert: string } }) => {
      const old = view.state.doc.toString();
      view.state.doc = doc(old.slice(0, changes.from) + changes.insert + old.slice(changes.to));
    }),
    focus: vi.fn(),
  };
  const editor = { current: view as unknown as EditorView };
  const setVisible = vi.fn();
  const updateNote = vi.fn().mockResolvedValue(true);
  const hook = renderHook(() => useCitationClusterInsert(editor, setVisible, updateNote));
  act(() => hook.result.current.setOpen(true));
  return { ...hook, view, editor, setVisible, updateNote };
}
describe("confirmed citation cluster insertion", () => {
  beforeEach(() => {
    seam.listeners.clear();
    seam.state = { user: { id: "owner" }, selectedNote: { id: "note", user_id: "owner", linked_entity_ids: ["idea-keep"] }, papers: [a, b, c] };
  });
  it("uses the originally captured range and links only confirmed IDs in one update", () => {
    const f = fixture();
    f.view.state.selection.main = { from: 10, to: 10 };
    let inserted = false;
    act(() => { inserted = f.result.current.insertCluster([a, c, a]); });
    expect(inserted).toBe(true);
    expect(f.view.dispatch).toHaveBeenCalledTimes(1);
    expect(f.view.state.doc.toString()).toBe("claim ([Alpha, 2024](https://example.com/a); [Gamma, 2024](https://example.com/c)) here");
    expect(f.updateNote).toHaveBeenCalledTimes(1);
    expect(f.updateNote).toHaveBeenCalledWith("note", { linked_entity_ids: ["idea-keep", "a", "c"] });
    expect(f.result.current.insertCluster([b])).toBe(false);
  });
  it("does not duplicate already-linked papers or overwrite other associations", () => {
    seam.state.selectedNote.linked_entity_ids = ["idea-keep", "a"];
    const f = fixture();
    act(() => { f.result.current.insertCluster([a, c], true); });
    expect(f.view.state.doc.toString()).toBe("([Alpha, 2024](https://example.com/a); [Gamma, 2024](https://example.com/c)) here");
    expect(f.updateNote).toHaveBeenCalledWith("note", { linked_entity_ids: ["idea-keep", "a", "c"] });
  });
  it("does not write or insert after cancel", () => {
    const f = fixture();
    act(() => f.result.current.setOpen(false));
    expect(f.result.current.insertCluster([a,c])).toBe(false);
    expect(f.view.dispatch).not.toHaveBeenCalled();
    expect(f.updateNote).not.toHaveBeenCalled();
  });
  it("permanently retires a receipt across an owner ABA or note switch", () => {
    const f = fixture();
    const original = seam.state;
    act(() => { changeState({ ...original, user: { id: "other" } }); changeState(original); });
    expect(f.result.current.insertCluster([a,c])).toBe(false);
    expect(f.view.dispatch).not.toHaveBeenCalled();
    expect(f.updateNote).not.toHaveBeenCalled();
  });
  it("does not insert or link when an original document revision changed", () => {
    const f = fixture();
    f.view.state.doc = doc("newer note");
    expect(f.result.current.insertCluster([a,c])).toBe(false);
    expect(f.view.dispatch).not.toHaveBeenCalled();
    expect(f.updateNote).not.toHaveBeenCalled();
  });
  it("rejects deleted or foreign library rows before insertion", () => {
    const f = fixture();
    seam.state.papers = [a, { ...c, user_id: "other" }];
    expect(f.result.current.insertCluster([a,c])).toBe(false);
    expect(f.view.dispatch).not.toHaveBeenCalled();
    expect(f.updateNote).not.toHaveBeenCalled();
  });
  it("keeps the entire note unchanged if a cluster would exceed its cap", () => {
    const f = fixture("x".repeat(100000), 0, 0);
    expect(f.result.current.insertCluster([a,c])).toBe(false);
    expect(f.view.dispatch).not.toHaveBeenCalled();
    expect(f.updateNote).not.toHaveBeenCalled();
  });
  it("retires a receipt across a same-owner note ABA", () => {
    const f = fixture();
    const original = seam.state;
    act(() => { changeState({ ...original, selectedNote: { ...original.selectedNote, id: "different-note" } }); changeState(original); });
    expect(f.result.current.insertCluster([a, c])).toBe(false);
    expect(f.view.dispatch).not.toHaveBeenCalled();
    expect(f.updateNote).not.toHaveBeenCalled();
  });
  it("does not link confirmed papers when the editor filters the dispatch", () => {
    const f = fixture();
    f.view.dispatch.mockImplementationOnce(() => {});
    act(() => { expect(f.result.current.insertCluster([a, c])).toBe(false); });
    expect(f.view.dispatch).toHaveBeenCalledTimes(1);
    expect(f.updateNote).not.toHaveBeenCalled();
  });

});
