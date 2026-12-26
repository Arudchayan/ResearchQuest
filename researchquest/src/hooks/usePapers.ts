import { useCallback, useRef } from "react";
import { supabase } from "../lib/supabase";
import { removeReadingQueueForUndo, restoreReadingQueuePosition, type ReadingQueuePosition } from "../lib/readingQueue";
import {
  awardXP,
  notifyGamificationResult,
  XP_REWARDS,
  type GamificationResult,
} from "../utils/gamification";
import { sortByUpdatedAt } from "../utils/sort";
import { dedupeById } from "../utils/collections";
import { isValidUrl } from "../utils/security";
import { toast } from "sonner";
import type { Paper, CrossrefPaper, PaperDraft } from "../types/database";
import {
  DOI_PATTERN,
  doisMatch,
  findLibraryPaperByDoi,
  normalizeDoi,
  PAPER_DOI_ALREADY_IN_LIBRARY,
} from "../utils/paperUtils";
import { normalizePaperWorkType } from "../utils/paperWorkType";
import { displayAuthors } from "../utils/authorName";
import { LOOKUP_UNAVAILABLE } from "../utils/paperLookupError";
import {
  cleanAccessLinks,
  cleanLaterFields,
  cleanLocator,
  PAPER_DETAILS_UNAVAILABLE,
  parseReadingPosition,
  withoutLaterColumns,
} from "../utils/paperFields";
import { isMissingColumn } from "../store/topicKindStore";
import { logger } from "../utils/logger";
import { useAppStore } from "../store/appStore";
import { captureCreateOwnerLifetime, useCreateOwnerEpoch } from "../lib/createOwnerLifetime";
import { completeOnboardingCreate } from "../store/onboardingTipsStore";
import {
  useEntityCrud,
  awardXPAndNotify,
  type AppStoreState,
  type CrudError,
} from "./useEntityCrud";

const PAPER_TITLE_MAX_LENGTH = 255;
const PAPER_ABSTRACT_MAX_LENGTH = 5000;

const DOI_TRAILING_JUNK_PATTERN = /[.,;)\]}>]+$/;

/** Normalize a raw DOI input and strip trailing pasted punctuation. */
export function sanitizeDoiInput(raw: string): string {
  return normalizeDoi(raw).replace(DOI_TRAILING_JUNK_PATTERN, "");
}

/** Warn-and-keep copy for single creates that drop an unsafe source URL. */
export const PAPER_SOURCE_URL_WARNING_SINGLE =
  "Paper saved without its source link — the URL looked unsafe. You can paste an http(s) link via Edit.";
/** Warn-and-keep copy for edits that drop an unsafe replacement link. */
export const PAPER_SOURCE_URL_WARNING_EDIT =
  "Changes saved, but the new source link looked unsafe so the previous link was kept.";

type PaperInsertPayload = Pick<Paper, "user_id" | "title" | "authors" | "status"> &
  Partial<
    Pick<
      Paper,
      | "id"
      | "doi"
      | "source_url"
      | "abstract"
      | "publication_date"
      | "topic_ids"
      | "venue"
      | "publisher"
      | "work_type"
      | "volume"
      | "issue"
      | "pages"
      | "citation_key"
      | "reading_position"
      | "captured_from"
      | "access_links"
    >
  >;

export const PAPER_VENUE_MAX_LENGTH = 500;
export const PAPER_PUBLISHER_MAX_LENGTH = 500;

/** Trim optional bibliographic text; blank or oversized values are not stored. */
function cleanBibliographicText(
  value: string | null | undefined,
  maxLength: number,
): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed.slice(0, maxLength) : undefined;
}

interface FunctionErrorPayload<T> {
  error?: {
    message?: string;
    code?: string;
  };
  data?: T;
  nextOffset?: number | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function getFunctionPayload<T>(value: unknown): FunctionErrorPayload<T> | null {
  return isRecord(value) ? (value as FunctionErrorPayload<T>) : null;
}

/** The `{ code, message }` an Edge function sent with a non-2xx status. */
async function readFunctionError(error: unknown) {
  const context = isRecord(error) ? error.context : null;
  if (!(context instanceof Response)) return undefined;
  const body: unknown = await context.json().catch(() => null);
  return getFunctionPayload(body)?.error;
}

/**
 * Null means the provider matched nothing. Every other failure throws with a
 * message safe to show, so an outage is never presented as an empty result.
 */
async function invokeFetchPaper<T>(
  body: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<FunctionErrorPayload<T> | null> {
  const response = await supabase.functions.invoke("fetch-paper", { body, signal });
  const payload = getFunctionPayload<T>(response.data);
  const failure = response.error
    ? await readFunctionError(response.error)
    : payload?.error;
  if (failure?.code === "NOT_FOUND") return null;
  if (response.error || failure) {
    throw new Error(failure?.message || LOOKUP_UNAVAILABLE);
  }
  return payload;
}

const selectPapers = (state: AppStoreState) => state.papers;
const selectSetPapers = (state: AppStoreState) => state.setPapers;
const selectPapersLoading = (state: AppStoreState) => state.papersLoading;
const selectSelectedPaper = (state: AppStoreState) => state.selectedPaper;
const selectSetSelectedPaper = (state: AppStoreState) => state.setSelectedPaper;

// Helper function to create a reading task for a newly added paper
async function createReadingTaskForPaper(
  userId: string,
  paper: Paper,
): Promise<void> {
  try {
    const { data: profile } = await supabase
      .from("user_profiles")
      .select("auto_create_reading_tasks")
      .eq("id", userId)
      .single();

    const autoCreateEnabled = profile?.auto_create_reading_tasks !== false;

    if (!autoCreateEnabled) {
      return;
    }

    const dueDate = new Date();
    dueDate.setDate(dueDate.getDate() + 7);
    const dueDateString = dueDate.toISOString().split("T")[0];

    const paperTitle =
      paper.title.length > 50
        ? `${paper.title.substring(0, 47)}...`
        : paper.title;

    const { error } = await supabase.from("tasks").insert({
      user_id: userId,
      title: `Read: ${paperTitle}`,
      description: `Review and take notes on this paper. ${paper.authors.length > 0 ? `Authors: ${displayAuthors(paper.authors.slice(0, 3))}${paper.authors.length > 3 ? ", et al." : ""}` : ""}`,
      priority: "medium",
      category: "Reading",
      due_date: dueDateString,
      completed: false,
    });

    if (error) {
      // 🛡️ Security: Log only the message, not the full error object
      logger.error("Failed to create reading task", error);
    } else {
      toast.success("Reading task created", {
        description: `Due in 7 days - check your Tasks`,
        duration: 2000,
      });
    }
  } catch (error: unknown) {
    // 🛡️ Security: Log only the message, not the full error object
    logger.error(
      "Error creating reading task",
      error,
    );
  }
}

export interface PaperSearchOptions {
  rows?: number;
  sort?: "score" | "published" | "created" | "updated" | "indexed";
  order?: "asc" | "desc";
  /** Results already received; continues the same search. */
  offset?: number;
  /** Inclusive publication years. */
  fromYear?: number;
  toYear?: number;
}

export interface PaperSearchPage {
  papers: CrossrefPaper[];
  /** Null once the provider has nothing further. */
  nextOffset: number | null;
}

// 🛡️ Security: Expose only the error message or code, not internal details/hints
const paperErrorMessage = (error: CrudError | null): string =>
  error?.message ||
  (error?.code ? `Error ${error.code}` : "Unknown error occurred");

function applyBibliographicFields(
  paperData: PaperDraft,
  cleanData: PaperInsertPayload,
): void {
  const venue = cleanBibliographicText(paperData.venue, PAPER_VENUE_MAX_LENGTH);
  if (venue) cleanData.venue = venue;
  const publisher = cleanBibliographicText(
    paperData.publisher,
    PAPER_PUBLISHER_MAX_LENGTH,
  );
  if (publisher) cleanData.publisher = publisher;
  const workType = normalizePaperWorkType(paperData.work_type);
  if (workType) cleanData.work_type = workType;
}

function cleanPaperDraft(
  paperData: PaperDraft,
  userId: string,
):
  | { ok: true; payload: PaperInsertPayload; urlDropped: boolean }
  | {
      ok: false;
      reason:
        | "title-required"
        | "title-too-long"
        | "abstract-too-long"
        | "doi-invalid";
    } {
  if (!paperData.title || !paperData.title.trim()) {
    return { ok: false, reason: "title-required" };
  }
  if (paperData.title.length > PAPER_TITLE_MAX_LENGTH) {
    return { ok: false, reason: "title-too-long" };
  }
  if (
    paperData.abstract &&
    paperData.abstract.length > PAPER_ABSTRACT_MAX_LENGTH
  ) {
    return { ok: false, reason: "abstract-too-long" };
  }

  const cleanData: PaperInsertPayload = {
    user_id: userId,
    title: paperData.title.trim(),
    authors: Array.isArray(paperData.authors) ? paperData.authors : [],
    status: paperData.status || "To Read",
  };

  if (paperData.doi && paperData.doi.trim()) {
    const normalizedDoi = sanitizeDoiInput(paperData.doi);
    if (!normalizedDoi || !DOI_PATTERN.test(normalizedDoi)) {
      return { ok: false, reason: "doi-invalid" };
    }
    cleanData.doi = normalizedDoi;
  }
  let urlDropped = false;
  if (paperData.source_url && paperData.source_url.trim()) {
    const url = paperData.source_url.trim();
    if (isValidUrl(url)) {
      cleanData.source_url = url;
    } else {
      // Never fail/abort on a bad URL: drop the link, report the drop.
      urlDropped = true;
    }
  }
  if (paperData.abstract && paperData.abstract.trim())
    cleanData.abstract = paperData.abstract.trim();

  if (
    paperData.publication_date &&
    paperData.publication_date.trim() &&
    paperData.publication_date !== "null"
  ) {
    // Stored as supplied: a year-only date stays a year (no invented day).
    cleanData.publication_date = paperData.publication_date.trim();
  }

  applyBibliographicFields(paperData, cleanData);
  Object.assign(cleanData, cleanLaterFields(paperData));

  if (
    paperData.topic_ids &&
    Array.isArray(paperData.topic_ids) &&
    paperData.topic_ids.length > 0
  ) {
    cleanData.topic_ids = paperData.topic_ids;
  }

  return { ok: true, payload: cleanData, urlDropped };
}

export { DOI_PATTERN, normalizeDoi } from "../utils/paperUtils";

// ARU-657: returns the set of NORMALIZED DOIs that this user already has
// in their library among the given candidates. Fails open (empty set +
// logged error) so a transient query failure never blocks paper creation.
async function fetchExistingDois(
  dois: string[],
  userId: string,
): Promise<Set<string>> {
  const existing = new Set<string>();
  // Normalize (trim/lowercase/strip doi: prefix + resolver) and dedupe the
  // candidates so spelling variants of the same DOI query correctly.
  const normalized = [...new Set(dois.map((d) => normalizeDoi(d)).filter(Boolean))];
  if (normalized.length === 0) return existing;

  try {
    const { data, error } = await supabase
      .from("papers")
      .select("doi")
      .eq("user_id", userId)
      .in("doi", normalized);

    if (error) {
      logger.error("DOI duplicate check failed", error);
      return existing;
    }

    for (const row of data ?? []) {
      if (row?.doi) existing.add(normalizeDoi(row.doi as string));
    }
  } catch (error) {
    logger.error("DOI duplicate check failed", error);
  }
  return existing;
}

// Another saved paper (not `paperId`) that already uses this normalized DOI.
// Fails open like fetchExistingDois: a transient query failure never blocks an edit.
async function hasOtherPaperWithDoi(
  doi: string,
  paperId: string,
  userId: string,
): Promise<boolean> {
  try {
    const { data, error } = await supabase
      .from("papers")
      .select("id")
      .eq("user_id", userId)
      .eq("doi", doi)
      .neq("id", paperId);
    if (error) {
      logger.error("DOI duplicate check failed", error);
      return false;
    }
    return (data ?? []).length > 0;
  } catch (error) {
    logger.error("DOI duplicate check failed", error);
    return false;
  }
}

const CREATE_FAIL_REASON_MESSAGE: Record<
  "title-required" | "title-too-long" | "abstract-too-long" | "doi-invalid",
  string
> = {
  "title-required": "Paper title is required",
  "title-too-long": `Paper title exceeds ${PAPER_TITLE_MAX_LENGTH} characters`,
  "abstract-too-long": `Paper abstract exceeds ${PAPER_ABSTRACT_MAX_LENGTH} characters`,
  "doi-invalid": "Invalid DOI format. Expected e.g. 10.1038/nature12373.",
};

/** Why `createPapers` would refuse this draft, or null when it can be saved. */
export function paperDraftProblem(draft: PaperDraft): string | null {
  const cleaned = cleanPaperDraft(draft, "");
  return cleaned.ok ? null : CREATE_FAIL_REASON_MESSAGE[cleaned.reason];
}

/** What happened to one draft of a batch. */
export interface PaperRowResult {
  outcome: "imported" | "existing" | "invalid" | "failed";
  paperId?: string;
}

export interface CreatePapersOptions {
  /** One id per draft, kept across retries so a committed row is never added twice. */
  ids?: string[];
  onRow?: (index: number, result: PaperRowResult) => void;
}

/**
 * A failed batch saved nothing it reported. Adopt the rows that did commit,
 * and when a row's own data was refused (SQLSTATE class 22 or 23) insert the
 * rest one at a time so one bad row does not sink the others.
 */
async function recoverBatch(
  payloads: PaperInsertPayload[],
  badRow: boolean,
  userId: string,
  isCurrent: () => boolean,
): Promise<Paper[]> {
  const saved: Paper[] = [];
  const ids = payloads.flatMap((payload) => payload.id ?? []);
  if (!isCurrent()) return saved;
  if (ids.length > 0) {
    const found = await supabase
      .from("papers")
      .select()
      .eq("user_id", userId)
      .in("id", ids);
    saved.push(...((found.data ?? []) as Paper[]));
  }
  if (!badRow) return saved;
  for (const payload of payloads) {
    if (!isCurrent()) return saved;
    if (saved.some((paper) => paper.id === payload.id)) continue;
    const { data } = await insertPaper(payload, isCurrent);
    if (data) saved.push(data as Paper);
  }
  return saved;
}

/**
 * Run a write; a database without the later paper columns gets it again
 * without them, and the reader is told when that dropped something.
 */
async function writePaperRows<R extends { error: { code?: string } | null }>(
  rows: PaperInsertPayload[],
  write: (rows: PaperInsertPayload[]) => PromiseLike<R>,
  isCurrent: () => boolean = () => true,
): Promise<R> {
  const result = await write(rows);
  if (!isCurrent() || !isMissingColumn(result.error)) return result;
  const stripped = rows.map(withoutLaterColumns);
  if (!stripped.some(Boolean)) return result;
  const retried = await write(stripped.map((item, i) => item?.row ?? rows[i]!));
  if (isCurrent() && !retried.error && stripped.some((item) => item?.lost)) {
    toast.warning(`Saved without some details. ${PAPER_DETAILS_UNAVAILABLE}`);
  }
  return retried;
}

const insertPaper = (payload: PaperInsertPayload, isCurrent: () => boolean) =>
  writePaperRows([payload], ([row]) => supabase.from("papers").insert(row!).select().single(), isCurrent);

/** `silent`: the caller reports the outcome itself (a change to many papers). */
export interface PaperUpdateOptions {
  silent?: boolean;
}

// Undo receives the exact deleted snapshot. A weak key avoids retaining a
// permanent archive of deleted IDs or applying an older receipt to a new paper.
const queueUndoPositions = new WeakMap<Paper, ReadingQueuePosition>();

export function usePapers(userId: string | undefined) {
  const ownerRef = useRef(userId);
  ownerRef.current = userId;
  const observedOwner = useAppStore.getState().user?.id;
  const canCreateBatch = useCreateOwnerEpoch(userId);

  const crud = useEntityCrud<Paper, PaperDraft, PaperUpdateOptions>({
    userId,
    items: selectPapers,
    setItems: selectSetPapers,
    loading: selectPapersLoading,
    selected: selectSelectedPaper,
    setSelected: selectSetSelectedPaper,
    entityLabel: "Paper",
    entityPlural: "papers",
    createVerb: "add",
    tableName: "papers",
    updateReturnsData: true,
    clientAssignedId: true,
    resyncSelectedOnDeleteRevert: true,
    onError: (op, err, setError, toastOptions, options) => {
      if (
        op === "create" &&
        err?.message === "This paper (DOI) is already in your library"
      ) {
        setError(err.message);
        toast.warning(err.message);
        return;
      }
      if (op === "create") {
        const message = paperErrorMessage(err);
        setError(`Failed to create paper: ${message}`);
        toast.error(`Failed to add paper: ${message}`, { duration: 5000 });
      } else if (op === "update") {
        setError(err?.message ?? null);
        if (options?.silent) return;
        if (err?.message === PAPER_DOI_ALREADY_IN_LIBRARY) {
          toast.warning(err.message);
        } else {
          toast.error("Failed to update paper", toastOptions);
        }
      } else if (op === "delete") {
        setError(err?.message ?? null);
        toast.error("Failed to delete paper");
      }
    },
    prepareCreate: (paperData, uid, fail) => {
      const cleaned = cleanPaperDraft(paperData, uid);
      if (!cleaned.ok) {
        fail(CREATE_FAIL_REASON_MESSAGE[cleaned.reason]);
        return null;
      }
      if (cleaned.urlDropped) {
        return {
          payload: cleaned.payload,
          warning: PAPER_SOURCE_URL_WARNING_SINGLE,
        };
      }
      return cleaned.payload;
    },
    insert: async (payload, isCurrent) => {
      const doi =
        typeof payload.doi === "string" && payload.doi.trim()
          ? normalizeDoi(payload.doi)
          : undefined;
      if (doi && userId) {
        const existingDois = await fetchExistingDois([doi], userId);
        if (!isCurrent()) return { data: null, error: null };
        if (existingDois.has(doi)) {
          return {
            data: null,
            error: { message: "This paper (DOI) is already in your library" },
          };
        }
      }
      if (!isCurrent()) return { data: null, error: null };
      const res = await insertPaper(payload as PaperInsertPayload, isCurrent);
      return { data: res.data ?? null, error: res.error };
    },
    update: async (id, payload) => {
      if (typeof payload.doi === "string" && userId) {
        if (await hasOtherPaperWithDoi(normalizeDoi(payload.doi), id, userId)) {
          return { data: null, error: { message: PAPER_DOI_ALREADY_IN_LIBRARY } };
        }
      }
      const write = (values: Partial<Paper>) =>
        supabase
          .from("papers")
          .update(values as Paper)
          .eq("id", id)
          .eq("user_id", userId)
          .select()
          .single();
      let res = await write(payload as Partial<Paper>);
      if (isMissingColumn(res.error)) {
        const rest = withoutLaterColumns(payload as Partial<Paper>);
        if (rest && Object.keys(rest.row).length === 0) {
          toast.error(PAPER_DETAILS_UNAVAILABLE);
          return { data: null, error: res.error };
        }
        if (rest) {
          res = await write(rest.row);
          if (!res.error && rest.lost) toast.warning(`Saved without some details. ${PAPER_DETAILS_UNAVAILABLE}`);
        }
      }
      return { data: res.data ?? null, error: res.error };
    },
    prepareUpdate: (current, updates, fail) => {
      if (updates.title && updates.title.length > PAPER_TITLE_MAX_LENGTH) {
        fail(`Paper title exceeds ${PAPER_TITLE_MAX_LENGTH} characters`);
        return null;
      }

      if (
        updates.abstract &&
        updates.abstract.length > PAPER_ABSTRACT_MAX_LENGTH
      ) {
        fail(`Paper abstract exceeds ${PAPER_ABSTRACT_MAX_LENGTH} characters`);
        return null;
      }

      const sanitized: Partial<Paper> = { ...updates };
      // Where a record came from is set once, when it is captured.
      delete sanitized.captured_from;
      for (const field of ["volume", "issue", "pages"] as const) {
        if (sanitized[field] !== undefined) sanitized[field] = cleanLocator(sanitized[field]) ?? null;
      }
      if (sanitized.access_links !== undefined) {
        sanitized.access_links = cleanAccessLinks(sanitized.access_links);
      }
      if (sanitized.reading_position !== undefined) {
        const position = parseReadingPosition(sanitized.reading_position ?? "");
        if (position === undefined) {
          fail("Enter a page, such as 14 of 32, or a percentage, such as 45%.");
          return null;
        }
        sanitized.reading_position = position;
      }
      if (sanitized.doi !== undefined) {
        const raw = (sanitized.doi ?? "").trim();
        if (!raw) {
          // Clear intent: an empty DOI removes the stored one.
          sanitized.doi = null;
        } else {
          const normalized = sanitizeDoiInput(raw);
          if (!DOI_PATTERN.test(normalized)) {
            fail(CREATE_FAIL_REASON_MESSAGE["doi-invalid"]);
            return null;
          }
          const others = useAppStore
            .getState()
            .papers.filter((paper) => paper.id !== current?.id);
          if (findLibraryPaperByDoi(others, normalized)) {
            fail(PAPER_DOI_ALREADY_IN_LIBRARY);
            return null;
          }
          sanitized.doi = normalized;
        }
      }
      if (sanitized.source_url !== undefined) {
        const raw = (sanitized.source_url ?? "").trim();
        if (!raw) {
          // Clear intent: whitespace-only/empty clears the stored link, no warning.
          sanitized.source_url = null;
        } else if (isValidUrl(raw)) {
          sanitized.source_url = raw;
        } else {
          // Invalid replacement: keep the previous link, warn on success.
          delete sanitized.source_url;
          return { payload: sanitized, warning: PAPER_SOURCE_URL_WARNING_EDIT };
        }
      }

      return sanitized;
    },
    afterCreate: (uid, paper) => {
      void createReadingTaskForPaper(uid, paper);
    },
    afterUpdateSuccess: (uid, payload, _before, options) => {
      if (payload.status) {
        if (!options?.silent) toast.success(`Paper marked as ${payload.status}`);
        awardXPAndNotify(
          uid,
          XP_REWARDS.UPDATE_PAPER_STATUS,
          "update_paper_status",
          options?.silent,
        );
      }
    },
    xpCreate: { reward: XP_REWARDS.CREATE_PAPER, action: "create_paper" },
  });

  const { error, setError, setItems } = crud;

  const searchPaperByDOI = useCallback(
    async (doi: string, signal?: AbortSignal): Promise<CrossrefPaper | null> => {
      if (!doi.trim()) {
        setError("Please enter a DOI to search");
        return null;
      }

      const requestedDoi = normalizeDoi(doi);
      const payload = await invokeFetchPaper<CrossrefPaper>({
        doi: requestedDoi || doi.trim(),
      }, signal);
      const paper = payload?.data ?? null;
      if (paper?.doi && requestedDoi && !doisMatch(paper.doi, requestedDoi)) {
        throw new Error("DOI lookup returned a different paper");
      }
      return paper;
    },
    [setError],
  );

  const searchPapersByQuery = useCallback(
    async (
      query: string,
      options: PaperSearchOptions = {},
      signal?: AbortSignal,
    ): Promise<PaperSearchPage> => {
      if (!query.trim()) {
        setError("Please enter a search query");
        return { papers: [], nextOffset: null };
      }

      const payload = await invokeFetchPaper<CrossrefPaper[]>({
        query,
        rows: options.rows,
        sort: options.sort,
        order: options.order,
        offset: options.offset,
        fromYear: options.fromYear,
        toYear: options.toYear,
      }, signal);
      return { papers: payload?.data ?? [], nextOffset: payload?.nextOffset ?? null };
    },
    [setError],
  );

  const createPapers = useCallback(
    async (
      papersData: PaperDraft[],
      { ids, onRow }: CreatePapersOptions = {},
    ): Promise<Paper[]> => {
      if (!canCreateBatch()) return [];
      if (!userId) {
        setError("User not authenticated");
        toast.error("You must be logged in to add papers");
        return [];
      }

      const lifetime = captureCreateOwnerLifetime(userId, observedOwner);
      const isCurrent = () => canCreateBatch() && lifetime.isCurrent() && ownerRef.current === userId;
      try {
        if (!isCurrent()) return [];
        const validPapers: PaperInsertPayload[] = [];
        let skippedCount = 0;
        let urlDroppedCount = 0;

        const inputIndex = new Map<PaperInsertPayload, number>();
        const report = (payload: PaperInsertPayload, result: PaperRowResult) =>
          onRow?.(inputIndex.get(payload)!, result);

        for (const [index, paperData] of papersData.entries()) {
          if (!isCurrent()) return [];
          const cleaned = cleanPaperDraft(paperData, userId);
          if (!cleaned.ok) {
            skippedCount++;
            onRow?.(index, { outcome: "invalid" });
            continue;
          }
          if (cleaned.urlDropped) urlDroppedCount++;
          const payload = ids?.[index]
            ? { ...cleaned.payload, id: ids[index] }
            : cleaned.payload;
          inputIndex.set(payload, index);
          validPapers.push(payload);
        }

        if (validPapers.length === 0) {
          return [];
        }

        // ARU-657: server-side DOI dedupe for the batch path — drop entries
        // already in the user's library AND collapse duplicates within the
        // batch itself (first occurrence wins).
        const seenInBatch = new Set<string>();
        const doiCandidates = new Set<string>();
        for (const paper of validPapers) {
          if (!paper.doi) continue;
          const normalized = normalizeDoi(paper.doi);
          if (seenInBatch.has(normalized)) continue;
          seenInBatch.add(normalized);
          doiCandidates.add(normalized);
        }

        const existingDois =
          doiCandidates.size > 0
            ? await fetchExistingDois([...doiCandidates], userId)
            : new Set<string>();
        if (!isCurrent()) return [];

        // Skip reporting merges into the single post-insert toast below so a
        // later DB error never pairs with an earlier warning.
        let duplicateCount = 0;
        if (existingDois.size > 0 || seenInBatch.size > 0) {
          const deduped: PaperInsertPayload[] = [];
          const seenFinal = new Set<string>();
          for (const paper of validPapers) {
            if (!isCurrent()) return [];
            const normalized = paper.doi ? normalizeDoi(paper.doi) : null;
            if (
              normalized &&
              (seenFinal.has(normalized) || existingDois.has(normalized))
            ) {
              duplicateCount++;
              report(paper, {
                outcome: "existing",
                paperId: findLibraryPaperByDoi(useAppStore.getState().papers, normalized)?.id,
              });
              continue;
            }
            if (normalized) seenFinal.add(normalized);
            deduped.push(paper);
          }

          if (!isCurrent()) return [];
          if (deduped.length === 0) {
            toast.warning("All papers are already in your library");
            return [];
          }
          validPapers.length = 0;
          validPapers.push(...deduped);
        }

        // Batch insert using Supabase
        if (!isCurrent()) return [];
        const batch = await writePaperRows(validPapers, (rows) =>
          supabase.from("papers").insert(rows).select(), isCurrent,
        );
        if (!isCurrent()) return [];
        const createError = batch.error;
        let data = (batch.data ?? []) as Paper[];

        if (createError) {
          logger.error("Failed to insert papers batch", createError);
          data = await recoverBatch(validPapers, /^2[23]/.test(createError.code ?? ""), userId, isCurrent);
          if (!isCurrent()) return [];
        }

        let failedCount = 0;
        for (const [position, payload] of validPapers.entries()) {
          if (!isCurrent()) return [];
          // Rows come back in insert order; an assigned id settles it after a recovery.
          const saved = payload.id
            ? (data.find((paper) => paper.id === payload.id) ??
              (createError ? undefined : data[position]))
            : data[position];
          if (!saved) failedCount++;
          report(payload, saved ? { outcome: "imported", paperId: saved.id } : { outcome: "failed" });
        }

        if (!isCurrent()) return [];
        if (createError && data.length === 0) {
          const errorMessage =
            createError.message ||
            (createError.code
              ? `Error ${createError.code}`
              : "Unknown database error");
          setError(`Failed to batch create papers: ${errorMessage}`);
          toast.error(`Failed to batch create papers: ${errorMessage}`);
          return [];
        }

        // Single merged toast: saved count plus every skip kind (invalid
        // entries, dropped unsafe source links, duplicates). No warning fires
        // on the DB-error path above.
        if (skippedCount > 0 || urlDroppedCount > 0 || duplicateCount > 0 || (createError && failedCount > 0)) {
          const parts: string[] = [];
          if (skippedCount > 0) parts.push(`${skippedCount} invalid skipped`);
          if (urlDroppedCount > 0) {
            parts.push(
              `${urlDroppedCount} source link(s) skipped (unsafe URL)`,
            );
          }
          if (duplicateCount > 0) {
            parts.push(
              `${duplicateCount} duplicate${duplicateCount === 1 ? "" : "s"} skipped`,
            );
          }
          if (createError && failedCount > 0) parts.push(`${failedCount} failed`);
          const noun = data.length === 1 ? "paper" : "papers";
          toast.warning(`Saved ${data.length} ${noun}; ${parts.join("; ")}.`);
        } else {
          toast.success(`Successfully added ${data.length} papers`);
        }

        // Realtime may have inserted these rows before the create response resolves.
        setItems(
          sortByUpdatedAt(
            dedupeById([...data, ...useAppStore.getState().papers]),
          ),
        );

        // Award XP: run per-paper awards concurrently, notify once with the
        // aggregated result so bulk imports don't stack a toast per paper.
        void Promise.all(
          data.map(() =>
            awardXP(userId, XP_REWARDS.CREATE_PAPER, "create_paper").catch(
              (e) => {
                logger.error("Failed to award XP", e);
                return null;
              },
            ),
          ),
        ).then((results) => {
          const aggregated = results.reduce<GamificationResult | null>(
            (acc, result) => {
              if (!result) return acc;
              if (!acc) {
                return { ...result };
              }
              return {
                xpEarned: acc.xpEarned + result.xpEarned,
                level: Math.max(acc.level, result.level),
                leveledUp: acc.leveledUp || result.leveledUp,
                streak: Math.max(acc.streak, result.streak),
                achievementsEarned: [
                  ...acc.achievementsEarned,
                  ...result.achievementsEarned,
                ],
              };
            },
            null,
          );
          notifyGamificationResult(aggregated);
        });
        void Promise.all(
          data.map((paper) => createReadingTaskForPaper(userId, paper)),
        );

        completeOnboardingCreate("papers");

        return data as Paper[];
      } catch (error) {
        if (!isCurrent()) return [];
        throw error;
      } finally {
        lifetime.dispose();
      }
    },
    [userId, observedOwner, canCreateBatch, setError, setItems],
  );

  const removePaper = crud.delete;
  const deletePaper = useCallback(async (id: string, undoSnapshot?: Paper) => {
    if (!userId || ownerRef.current !== userId) return false;
    if (undoSnapshot && (undoSnapshot.id !== id || undoSnapshot.user_id !== userId)) return false;
    const snapshot = undoSnapshot ?? useAppStore.getState().papers.find(paper => paper.id === id && paper.user_id === userId);
    const deleted = await removePaper(id);
    if (deleted) {
      const position = removeReadingQueueForUndo(userId, id);
      if (snapshot) {
        queueUndoPositions.delete(snapshot);
        if (position) queueUndoPositions.set(snapshot, position);
      }
    }
    return deleted;
  }, [removePaper, userId]);

  const restore = crud.restore;
  const restorePaper = useCallback(async (paper: Paper) => {
    if (!userId || ownerRef.current !== userId || paper.user_id !== userId) return null;
    const position = queueUndoPositions.get(paper);
    const restored = await restore(paper);
    if (restored && position && position.ownerId === userId && restored.user_id === userId && ownerRef.current === userId) {
      queueUndoPositions.delete(paper);
      // Library restoration has succeeded even if device-local storage is denied.
      if (!restoreReadingQueuePosition(position)) {
        toast.warning("Paper restored, but its reading queue position could not be saved on this device.");
      }
    }
    return restored;
  }, [restore, userId]);

  return {
    papers: crud.items,
    loading: crud.loading,
    error,
    searchPaperByDOI,
    searchPapersByQuery,
    createPaper: crud.create,
    createPapers,
    updatePaper: crud.update,
    deletePaper,
    restorePaper,
  };
}
