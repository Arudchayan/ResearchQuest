import { create } from "zustand";
import type { Note, Paper, Idea } from "../types/database";
import { resetOnAccountChange } from "../lib/accountState";

/**
 * Library slice: the notes / papers / ideas collections (global cache),
 * their selection and loading flags.
 */
export interface LibrarySlice {
  // Entity collections (Global Cache)
  notes: Note[];
  papers: Paper[];
  ideas: Idea[];
  notesLoading: boolean;
  papersLoading: boolean;
  ideasLoading: boolean;
  setNotes: (notes: Note[]) => void;
  setPapers: (papers: Paper[]) => void;
  setIdeas: (ideas: Idea[]) => void;
  setNotesLoading: (loading: boolean) => void;
  setPapersLoading: (loading: boolean) => void;
  setIdeasLoading: (loading: boolean) => void;

  // Selected entities
  selectedNote: Note | null;
  selectedPaper: Paper | null;
  selectedIdea: Idea | null;
  setSelectedNote: (note: Note | null) => void;
  setSelectedPaper: (paper: Paper | null) => void;
  setSelectedIdea: (idea: Idea | null) => void;
}

export const useLibraryStore = create<LibrarySlice>()((set) => ({
  // Entity collections (Global Cache)
  notes: [],
  papers: [],
  ideas: [],
  notesLoading: false,
  papersLoading: false,
  ideasLoading: false,
  setNotes: (notes) => set({ notes }),
  setPapers: (papers) => set({ papers }),
  setIdeas: (ideas) => set({ ideas }),
  setNotesLoading: (notesLoading) => set({ notesLoading }),
  setPapersLoading: (papersLoading) => set({ papersLoading }),
  setIdeasLoading: (ideasLoading) => set({ ideasLoading }),

  // Selected entities
  selectedNote: null,
  selectedPaper: null,
  selectedIdea: null,
  setSelectedNote: (selectedNote) => set({ selectedNote }),
  setSelectedPaper: (selectedPaper) => set({ selectedPaper }),
  setSelectedIdea: (selectedIdea) => set({ selectedIdea }),
}));

resetOnAccountChange(useLibraryStore);
