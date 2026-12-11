import { beforeEach, describe, expect, it } from "vitest";
import { useLibraryStore as store } from "../../store/libraryStore";
import { idea, note, paper } from "./storeFixtures";

const state = store.getState;
const empty = {
  notes: [], papers: [], ideas: [], notesLoading: false, papersLoading: false, ideasLoading: false,
  selectedNote: null, selectedPaper: null, selectedIdea: null,
};

describe("libraryStore", () => {
  beforeEach(() => store.setState(store.getInitialState(), true));

  it("starts with empty collections and no selections or loads", () => {
    expect(state()).toMatchObject(empty);
  });

  it("preserves the note owner's ordering", () => {
    const rows = [note("B"), note("A")];
    state().setNotes(rows);
    expect(state().notes).toEqual(rows);
  });

  it("replaces the paper collection without appending the same id", () => {
    const original = paper("A");
    state().setPapers([original]);
    const revised = { ...original, title: "Revised" };
    state().setPapers([revised]);
    expect(state().papers).toEqual([revised]);
  });

  it("accepts an idea rollback without affecting another collection", () => {
    const saved = idea("A");
    state().setNotes([note("A")]);
    state().setIdeas([{ ...saved, title: "draft" }]);
    state().setIdeas([saved]);
    expect(state()).toMatchObject({ ideas: [saved], notes: [note("A")] });
  });

  it("keeps the three loading flags independent", () => {
    state().setNotesLoading(true);
    state().setPapersLoading(true);
    state().setIdeasLoading(true);
    state().setPapersLoading(false);
    expect(state()).toMatchObject({ notesLoading: true, papersLoading: false, ideasLoading: true });
  });

  it("keeps each selection independent even when different record types share an id", () => {
    const selectedNote = note("shared");
    const selectedPaper = paper("shared");
    const selectedIdea = idea("shared");
    state().setSelectedNote(selectedNote);
    state().setSelectedPaper(selectedPaper);
    state().setSelectedIdea(selectedIdea);
    state().setSelectedNote(null);
    expect(state()).toMatchObject({ selectedNote: null, selectedPaper, selectedIdea });
  });

  it("does not turn a selected record into a collection entry", () => {
    state().setSelectedPaper(paper("A"));
    expect(state().papers).toEqual([]);
  });

  it("clears all rows, flags and selections for the next session", () => {
    store.setState({
      notes: [note("A")], papers: [paper("A")], ideas: [idea("A")],
      notesLoading: true, papersLoading: true, ideasLoading: true,
      selectedNote: note("A"), selectedPaper: paper("A"), selectedIdea: idea("A"),
    });
    store.setState(store.getInitialState(), true);
    expect(state()).toMatchObject(empty);
  });
});
