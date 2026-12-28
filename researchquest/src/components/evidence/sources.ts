import { useMemo } from "react";

import { pathForView } from "../../lib/softNavigation";
import { useAppStore } from "../../store/appStore";
import type { Note, Paper, SourceKind } from "../../types/database";
import { displayAuthors } from "../../utils/authorName";
import { citationKey } from "../../utils/citationKey";
import { displayNoteTitle } from "../../utils/text";
import { useLinkedRows } from "./linkedSources";

export interface SourceRef {
  kind: SourceKind;
  id: string;
}

/** A paper or note as evidence shows it. */
export interface Source extends SourceRef {
  /** What it is cited by: "Yao 2022", or "Note". */
  cite: string;
  title: string;
  href: string;
  /** What a search for it looks through. */
  text: string;
  updated: string;
}

const paperSource = (paper: Paper): Source => {
  const title = paper.title || "Untitled";
  return {
    kind: "paper", id: paper.id, cite: citationKey(paper), title, href: pathForView("papers", paper.id),
    text: `${title} ${displayAuthors(paper.authors ?? [])} ${paper.publication_date ?? ""}`, updated: paper.updated_at,
  };
};

const noteSource = (note: Note): Source => {
  const title = displayNoteTitle(note);
  return { kind: "note", id: note.id, cite: "Note", title, href: pathForView("notes", note.id), text: title, updated: note.updated_at };
};

/** Finds the paper or note behind a piece of evidence; null when it is deleted or not read yet. */
export function useSourceLookup(): (ref: SourceRef) => Source | null {
  const papers = useAppStore((state) => state.papers);
  const notes = useAppStore((state) => state.notes);
  const linked = useLinkedRows();
  return useMemo(() => {
    const paperOf = new Map(papers.map((paper) => [paper.id, paper]));
    const noteOf = new Map(notes.map((note) => [note.id, note]));
    return ({ kind, id }) => {
      const paper = kind === "paper" && (paperOf.get(id) ?? linked.papers[id]);
      const note = kind === "note" && (noteOf.get(id) ?? linked.notes[id]);
      return paper ? paperSource(paper) : note ? noteSource(note) : null;
    };
  }, [papers, notes, linked]);
}

/** Everything that can be used as evidence, last changed first. */
export function useAllSources(): Source[] {
  const papers = useAppStore((state) => state.papers);
  const notes = useAppStore((state) => state.notes);
  return useMemo(
    () => [...papers.map(paperSource), ...notes.filter((note) => !note.archived_at).map(noteSource)]
      .sort((a, b) => (a.updated < b.updated ? 1 : a.updated > b.updated ? -1 : 0)),
    [papers, notes],
  );
}

/** What to call a source that `useSourceLookup` did not find. */
export const missingSource = ({ kind, id }: SourceRef) =>
  `${kind === "paper" ? "Paper" : "Note"} ${useLinkedRows.getState()[`${kind}s`][id] === null ? "not in your library" : "not loaded yet"}`;
