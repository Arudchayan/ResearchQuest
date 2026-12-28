import { useAppStore } from "../../store/appStore";
import type { Paper } from "../../types/database";
import { storeText } from "../../lib/signedOut";
import { paperEditPrefix } from "../../lib/unsavedText";
import { accessLinksText, cleanLocator, parseAccessLinks } from "../../utils/paperFields";
import { checkPaperIdentifierEdit } from "../../utils/paperIdentifierEdit";
import { parseManualAuthors } from "../../utils/paperUtils";
import { storedKeys } from "../../utils/storageKeys";

/** A paper's fields as the form shows them. */
export const draftOf = (paper: Paper) => ({
  title: paper.title,
  authors: paper.authors.join("; "),
  doi: paper.doi ?? "",
  url: paper.source_url ?? "",
  volume: paper.volume ?? "",
  issue: paper.issue ?? "",
  pages: paper.pages ?? "",
  links: accessLinksText(paper.access_links),
  abstract: paper.abstract ?? "",
});
export type PaperDraft = ReturnType<typeof draftOf>;

export interface PaperEdit {
  /** The row as it was opened, so a save can tell what changed elsewhere since. */
  opened: Paper;
  draft: PaperDraft;
}

const isDraft = (draft: unknown, like: PaperDraft): draft is PaperDraft =>
  Object.keys(like).every((field) => typeof (draft as Record<string, unknown> | undefined)?.[field] === "string");

/** The fields that were edited, checked, as an update; or what is wrong with them. */
export function paperUpdates({ opened, draft }: PaperEdit) {
  const saved = draftOf(opened);
  const changed = (field: keyof PaperDraft) => draft[field] !== saved[field];
  const identifiers = checkPaperIdentifierEdit(
    { id: opened.id, doi: saved.doi, source_url: saved.url },
    draft.doi,
    draft.url,
    useAppStore.getState().papers,
  );
  const links = parseAccessLinks(draft.links);
  const errors: Partial<Record<"title" | "doi" | "url" | "links", string | undefined>> = {
    ...identifiers.errors,
    title: draft.title.trim() ? undefined : "A paper needs a title.",
    links: links.error,
  };
  const updates: Partial<Paper> = {
    ...(changed("title") && { title: draft.title }),
    ...(changed("authors") && { authors: parseManualAuthors(draft.authors) }),
    ...(changed("abstract") && { abstract: draft.abstract || null }),
    ...(changed("volume") && { volume: cleanLocator(draft.volume) ?? null }),
    ...(changed("issue") && { issue: cleanLocator(draft.issue) ?? null }),
    ...(changed("pages") && { pages: cleanLocator(draft.pages) ?? null }),
    ...(changed("links") && { access_links: links.links }),
    ...identifiers.updates,
  };
  return { updates, errors };
}

const keyFor = (userId: string, paperId: string) => `${paperEditPrefix(userId)}${paperId}`;

/** Kept when the session ends under an open form, until the paper is opened again. */
export function keepPaperEdit(edit: PaperEdit): void {
  try {
    storeText(edit.opened.user_id, keyFor(edit.opened.user_id, edit.opened.id), JSON.stringify(edit));
  } catch {
    // Storage is full or unavailable: the session is over either way.
  }
}

export function keptPaperEdit(userId: string, paperId: string): PaperEdit | null {
  try {
    const edit = JSON.parse(localStorage.getItem(keyFor(userId, paperId)) ?? "null") as PaperEdit | null;
    return edit?.opened?.id === paperId && Array.isArray(edit.opened.authors) && isDraft(edit.draft, draftOf(edit.opened)) ? edit : null;
  } catch {
    return null;
  }
}

export const dropPaperEdit = (userId: string, paperId: string) => localStorage.removeItem(keyFor(userId, paperId));

export const keptPaperEdits = (userId: string): PaperEdit[] =>
  storedKeys(paperEditPrefix(userId)).flatMap((key) => keptPaperEdit(userId, key.slice(paperEditPrefix(userId).length)) ?? []);
