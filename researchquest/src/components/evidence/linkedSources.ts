import { useEffect } from "react";
import { create } from "zustand";

import { resetOnAccountChange, sameAccount } from "../../lib/accountState";
import { abortable, withDeadline } from "../../lib/boundedRead";
import { supabase } from "../../lib/supabase";
import { useAppStore } from "../../store/appStore";
import type { Note, Paper } from "../../types/database";
import { logger } from "../../utils/logger";
import type { SourceRef } from "./sources";

/** Below the length at which a list of ids no longer fits in an address. */
const BATCH = 100;

/**
 * Papers and notes that evidence refers to and the lists have not loaded: they
 * hold only the most recent part of a large library. Null once looked for and
 * not found.
 */
export const useLinkedRows = create<{ papers: Record<string, Paper | null>; notes: Record<string, Note | null> }>(() => ({ papers: {}, notes: {} }));
resetOnAccountChange(useLinkedRows);

const idsOf = (refs: readonly SourceRef[], kind: SourceRef["kind"]) => {
  const loaded = new Set((kind === "paper" ? useAppStore.getState().papers : useAppStore.getState().notes).map(({ id }) => id));
  return [...new Set(refs.filter((ref) => ref.kind === kind && !loaded.has(ref.id)).map(({ id }) => id))];
};

async function read<T extends { id: string }>(table: "papers" | "notes", userId: string, ids: string[]) {
  const rows: Record<string, T | null> = Object.fromEntries(ids.map((id) => [id, null]));
  for (let start = 0; start < ids.length; start += BATCH) {
    const { data, error } = await withDeadline((signal) => abortable(
      supabase.from(table).select("*").eq("user_id", userId).in("id", ids.slice(start, start + BATCH)), signal));
    if (error) throw error;
    for (const row of (data ?? []) as unknown as T[]) rows[row.id] = row;
  }
  return rows;
}

/** Reads what the lists lack of these. False when it could not be found out. */
export async function loadSources(refs: readonly SourceRef[]): Promise<boolean> {
  const userId = useAppStore.getState().user?.id;
  const papers = idsOf(refs, "paper");
  const notes = idsOf(refs, "note");
  if (papers.length + notes.length === 0) return true;
  if (!userId) return false;
  const same = sameAccount();
  try {
    const [paperRows, noteRows] = await Promise.all([read<Paper>("papers", userId, papers), read<Note>("notes", userId, notes)]);
    if (!same()) return false;
    useLinkedRows.setState((state) => ({ papers: { ...state.papers, ...paperRows }, notes: { ...state.notes, ...noteRows } }));
    return true;
  } catch (error) {
    logger.error("Error reading the sources of an idea:", error);
    return false;
  }
}

/** Keeps the sources on screen known, also those outside the loaded lists. */
export function useLinkedSources(refs: readonly SourceRef[]): void {
  const papers = useAppStore((state) => state.papers);
  const notes = useAppStore((state) => state.notes);
  const known = new Set([...papers, ...notes].map(({ id }) => id));
  const wanted = refs.filter(({ id }) => !known.has(id)).map(({ kind, id }) => `${kind} ${id}`).join("\n");
  useEffect(() => {
    if (!wanted) return;
    void loadSources(wanted.split("\n").map((line) => {
      const [kind, id] = line.split(" ") as [SourceRef["kind"], string];
      return { kind, id };
    }));
  }, [wanted]);
}

/** Every paper and note known by now, from the lists and beside them. */
export function knownSources(): { papers: Paper[]; notes: Note[] } {
  const { papers, notes } = useAppStore.getState();
  const linked = useLinkedRows.getState();
  const beside = <T extends { id: string }>(rows: T[], more: Record<string, T | null>) => {
    const listed = new Set(rows.map(({ id }) => id));
    return [...rows, ...Object.values(more).filter((row): row is T => row !== null && !listed.has(row.id))];
  };
  return { papers: beside(papers, linked.papers), notes: beside(notes, linked.notes) };
}
