/**
 * The one way an edit to a stored record reaches the database.
 *
 * - Every write names the revision it was made against, so an edit from another
 *   tab or device is never overwritten unseen. When the record moved on, edits
 *   to different fields are merged and a clash is left for the user to settle.
 * - Saves to one record run in order, each on the revision the last returned.
 *   What is on screen is the last stored copy with the unsettled edits on top,
 *   whichever view made them.
 * - An edit the server could not be asked to store is kept, also across a
 *   reload, and sent again when the connection returns.
 */
import { supabase } from "./supabase";
import { mergeFields, type Fields } from "./rowMerge";
import { beginSave, endSave, forgetSaves } from "./rowRevisions";
import { extractFunctionErrorMessage } from "../utils/errors";
import { logger } from "../utils/logger";
import { onAccountChange } from "./accountState";
import { storedKeys } from "../utils/storageKeys";

export interface StoredRow {
  id: string;
  user_id: string;
  updated_at: string;
}

export interface RowError {
  message?: string;
  code?: string;
}

interface Reply {
  data: unknown;
  error: RowError | null;
  status?: number;
}

/** What the save path needs to know about one kind of record. */
export interface RowTable<T extends StoredRow> {
  readonly name: string;
  /** "note", as used mid-sentence. */
  readonly label: string;
  /** The copy on screen, open or listed. */
  read: (id: string) => T | undefined;
  /** Replace that copy, if it is still on screen. */
  show: (row: T) => void;
  /** The columns to write for an edit, worked out against the copy written to. */
  derive?: (fields: Fields, current: T) => Fields;
  /** False while `current` lacks a column this edit has to be merged into. */
  covers?: (fields: Fields, current: T) => boolean;
  /** Edits recorded one by one, so a later one must not absorb this one. */
  recordsEach?: (fields: Fields) => boolean;
  /** Edits that do not move the record to the top of its list. */
  keepsPlace?: (fields: Fields) => boolean;
  /** A reason not to write, checked with the server first. */
  refuse?: (id: string, fields: Fields, userId: string, stored: T) => Promise<RowError | null>;
  /** Wraps the request, for databases that lack some columns. */
  write?: (id: string, fields: Fields, send: (fields: Fields) => PromiseLike<Reply>) => PromiseLike<Reply>;
}

/** An edit that was not written and is kept until the user settles it. */
export interface Clash<T> {
  table: string;
  id: string;
  /** "note", as used mid-sentence. */
  label: string;
  /**
   * The same field was changed here and elsewhere; or, for an edit that had to
   * wait, the record is gone or the server turned the edit down.
   */
  reason: "changed" | "missing" | "refused";
  /** The copy stored now, if there is one. */
  theirs: T | null;
  mine: Fields;
  /** The fields to choose between. */
  fields: string[];
  /** Write this version over the stored one. */
  keepMine: () => Promise<SaveOutcome<T>>;
  /** Give this version up. */
  discard: () => void;
}

export type SettledSave<T> =
  | { status: "saved"; row: T }
  | { status: "conflict"; clash: Clash<T> }
  | { status: "missing" }
  | { status: "failed"; error: RowError }
  /** The account changed, or the record was deleted here. */
  | { status: "cancelled" };

export type SaveOutcome<T> =
  | SettledSave<T>
  /** Kept on this device until the server can be reached. */
  | { status: "waiting"; settled: Promise<SettledSave<T>> };

/** One edit, in the form that also survives a reload. */
export interface Edit {
  key: string;
  userId: string;
  table: string;
  id: string;
  changes: Fields;
  /** The copies of those fields the user can have been looking at. */
  known: Fields[];
  at: string;
}

interface Job {
  edit: Edit;
  /** The view that made the edit was told it has to wait, or is gone. */
  late: boolean;
  /** Sent without an answer, so the database may hold it already. */
  sent: boolean;
  first: Promise<SaveOutcome<AnyRow>>;
  settled: Promise<SettledSave<AnyRow>>;
  report: (outcome: SaveOutcome<AnyRow>) => void;
  settle: (outcome: SettledSave<AnyRow>) => void;
}

/** Records of five kinds share one ledger; `saveRow` restores the caller's type. */
type AnyRow = StoredRow & Fields;

interface Entry {
  table: RowTable<AnyRow>;
  id: string;
  /** The last copy known to be stored; null while the record is not loaded. */
  server: AnyRow | null;
  /** Columns an unsettled edit has put on screen. */
  touched: Set<string>;
  jobs: Job[];
  running: boolean;
  waiting: boolean;
}

export type SaveState = "idle" | "saving" | "waiting";

const ATTEMPTS = 5;
const FIRST_RETRY_MS = 2_000;
const LAST_RETRY_MS = 60_000;

const entries = new Map<string, Entry>();
const clashes = new Map<string, Clash<AnyRow> & { edit: Edit }>();
const listeners = new Set<() => void>();
/** Counts account changes, so a late reply for the last one is ignored. */
let account = 0;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let retryDelay = FIRST_RETRY_MS;
let retrying = false;
let waitingCount = 0;
let openClashes: readonly Clash<AnyRow>[] = [];

const entryKey = (table: string, id: string) => `${table}:${id}`;

function announce() {
  waitingCount = 0;
  openClashes = [...clashes.values()];
  for (const entry of entries.values()) if (entry.waiting) waitingCount += entry.jobs.length;
  listeners.forEach((listener) => listener());
}

export function subscribeSaves(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function saveState(table: string, id: string | undefined): SaveState {
  const entry = id ? entries.get(entryKey(table, id)) : undefined;
  return !entry ? "idle" : entry.waiting ? "waiting" : "saving";
}

/** Edits kept until the server can be reached. */
export const waitingSaves = () => waitingCount;
/** Edits waiting for the user to pick a version; the same array until it changes. */
export const unsettledClashes = () => openClashes;
/** Edits not confirmed as stored, or waiting for the user to pick a version. */
export const hasUnsettledSaves = () => entries.size > 0 || clashes.size > 0;
export const openClash = (table: string, id: string | undefined): Clash<AnyRow> | undefined =>
  id ? clashes.get(entryKey(table, id)) : undefined;
/** The edit is safe on this device but not stored, so nothing may say it is. */
export const isHeldBack = (table: string, id: string) =>
  saveState(table, id) === "waiting" || clashes.has(entryKey(table, id));

// ---------------------------------------------------------------------------
// The copy that survives a reload

const keptPrefix = (userId: string) => `rq:unsaved-edit:${userId}:`;

/** Edits only this tab holds, because storage is full or unavailable. */
const unkept = new Set<string>();

function keep(edit: Edit) {
  try {
    localStorage.setItem(`${keptPrefix(edit.userId)}${edit.key}`, JSON.stringify(edit));
    unkept.delete(edit.key);
  } catch {
    unkept.add(edit.key);
  }
}

function forget(edit: Edit) {
  unkept.delete(edit.key);
  try {
    localStorage.removeItem(`${keptPrefix(edit.userId)}${edit.key}`);
  } catch {
    // Nothing was kept.
  }
}

const keptKeys = (userId: string) => storedKeys(keptPrefix(userId));

/** Edits of this account that are not stored, from this tab or an earlier visit. */
export function unsettledCount(userId: string): number {
  const keys = new Set(keptKeys(userId).map((key) => key.slice(keptPrefix(userId).length)));
  for (const { jobs } of entries.values()) for (const { edit } of jobs) keys.add(edit.key);
  for (const { edit } of clashes.values()) keys.add(edit.key);
  return keys.size;
}

/** Throws if storage does, so a caller promising removal can tell. */
export function removeKeptEdits(userId: string): void {
  keptKeys(userId).forEach((key) => localStorage.removeItem(key));
}

function readKept(userId: string): Edit[] {
  return keptKeys(userId).flatMap((key) => {
    try {
      const edit = JSON.parse(localStorage.getItem(key) ?? "null") as Edit | null;
      return edit?.userId === userId && edit.table && edit.id && edit.changes && Array.isArray(edit.known) ? [edit] : [];
    } catch {
      return [];
    }
  }).sort((a, b) => (a.at < b.at ? -1 : 1));
}

// ---------------------------------------------------------------------------
// What is on screen

/** Absent becomes null, which survives being stored as JSON. */
const pick = (row: Fields, keys: string[]): Fields =>
  Object.fromEntries(keys.map((key) => [key, row[key] ?? null]));

function render(entry: Entry) {
  const { table, server, touched } = entry;
  const shown = table.read(entry.id);
  if (!shown || !server) return;
  let row = { ...shown, ...server };
  for (const key of touched) if (!(key in server)) delete row[key];
  touched.clear();
  for (const { edit } of entry.jobs) {
    const values = table.derive?.(edit.changes, row) ?? edit.changes;
    for (const key of Object.keys(values)) touched.add(key);
    row = { ...row, ...values, ...(table.keepsPlace?.(edit.changes) ? {} : { updated_at: edit.at }) };
  }
  table.show(row);
}

/** The copy known to be stored, for a row on screen that may carry unsettled edits. */
export const storedCopy = <T extends StoredRow>(table: string, row: T): T =>
  (entries.get(entryKey(table, row.id))?.server as T | null | undefined) ?? row;

/** Lay edits kept from an earlier visit over records that have loaded since. */
export function showUnsettledEdits(): void {
  for (const entry of entries.values()) {
    if (entry.server) continue;
    entry.server = entry.table.read(entry.id) ?? null;
    render(entry);
  }
}

// ---------------------------------------------------------------------------
// The write

/** The request got no answer about the record itself, so asking again is right. */
const isTransient = ({ error, status }: Reply) =>
  error !== null && status !== undefined && (status === 0 || status === 401 || status === 408 || status === 429 || status >= 500);

const ask = (request: PromiseLike<Reply>): Promise<Reply> =>
  Promise.resolve(request).catch((reason: unknown) => ({
    data: null, status: 0, error: { message: extractFunctionErrorMessage(reason, "The request did not complete") },
  }));

/** An expired session reads as "no rows", which must not pass for a deletion. */
async function isSignedIn(userId: string): Promise<boolean> {
  const session = await Promise.resolve(supabase.auth.getSession()).catch(() => null);
  return session?.data.session?.user.id === userId;
}

type Attempt = SettledSave<AnyRow> | "waiting";
type StoredReply = { row: StoredRow & Fields } | { stop: Attempt };

/** A reply that ends this attempt, or null when its data can be used. */
function stopFor(reply: Reply): Attempt | null {
  if (isTransient(reply)) return "waiting";
  return reply.error ? { status: "failed", error: reply.error } : null;
}

async function readStored(entry: Entry, userId: string): Promise<StoredReply> {
  const reply = await ask(supabase.from(entry.table.name).select("*")
    .eq("id", entry.id).eq("user_id", userId).maybeSingle());
  const stop = stopFor(reply);
  if (stop) return { stop };
  if (!reply.data) return { stop: (await isSignedIn(userId)) ? { status: "missing" } : "waiting" };
  return { row: reply.data as StoredRow & Fields };
}

function writeAt(entry: Entry, userId: string, values: Fields, revision: string | null): Promise<Reply> {
  const { table, id } = entry;
  const send = (fields: Fields): PromiseLike<Reply> => {
    const update = supabase.from(table.name).update(fields).eq("id", id).eq("user_id", userId);
    return (revision === null ? update.is("updated_at", null) : update.eq("updated_at", revision))
      // The whole row: a new revision shown over an older copy would let the
      // next save pass its check and undo whatever that copy had missed.
      .select();
  };
  return ask(table.write ? table.write(id, values, send) : send(values));
}

type Plan = { fields: Fields; values: Fields } | { stop: Attempt };

/** What has to be written to `target` to make the edit, if anything can be. */
function planWrite(entry: Entry, edit: Edit, target: AnyRow): Plan {
  const { fields, conflicts } = mergeFields(edit.changes, edit.known, target);
  if (conflicts.length) return { stop: { status: "conflict", clash: clashOf(entry, edit, "changed", target, conflicts) } };
  const values = entry.table.derive?.(fields, target) ?? fields;
  return Object.keys(values).length > 0 ? { fields, values } : { stop: { status: "saved", row: target } };
}

async function attempt(entry: Entry, job: Job): Promise<Attempt> {
  const { table, id, server } = entry;
  const { edit } = job;
  const { userId } = edit;
  const started = account;
  let target = server && table.covers?.(edit.changes, server) !== false ? server : null;
  let refused: string | null | undefined;
  for (let tries = 0; tries < ATTEMPTS; tries += 1) {
    if (navigator.onLine === false) return "waiting";
    if (!target) {
      const stored = await readStored(entry, userId);
      if ("stop" in stored) return stored.stop;
      target = stored.row;
      // The revision matched and still nothing was written: a refusal, not a race.
      if (target.updated_at === refused) return { status: "failed", error: { message: "The change was not accepted" } };
    }
    const plan = planWrite(entry, edit, target);
    if ("stop" in plan) return plan.stop;
    const refusal = table.refuse ? await table.refuse(id, plan.fields, userId, target) : null;
    if (refusal) return { status: "failed", error: refusal };
    if (started !== account) return { status: "cancelled" };
    const reply = await writeAt(entry, userId, plan.values, target.updated_at);
    const stop = stopFor(reply);
    job.sent ||= stop === "waiting";
    if (stop) return stop;
    const [row] = (reply.data ?? []) as Fields[];
    if (row) return { status: "saved", row: { ...target, ...plan.values, ...row } };
    refused = target.updated_at;
    target = null;
  }
  return { status: "failed", error: { message: "It keeps changing on another device. Try again." } };
}

function clashOf(
  entry: Entry, edit: Edit, reason: Clash<AnyRow>["reason"], theirs: AnyRow | null, fields: string[],
): Clash<AnyRow> & { edit: Edit } {
  const { table, id } = entry;
  const key = entryKey(table.name, id);
  const earlier = clashes.get(key);
  // Two held edits to one record are settled together.
  const mine = { ...earlier?.mine, ...edit.changes };
  if (earlier) forget(earlier.edit);
  const merged = { ...edit, changes: mine };
  const discard = () => {
    if (clashes.get(key) !== clash) return;
    clashes.delete(key);
    forget(merged);
    announce();
  };
  const clash = {
    table: table.name, id, label: table.label, reason, theirs, mine, edit: merged, discard,
    fields: [...new Set([...(earlier?.fields ?? []), ...fields])],
    keepMine: () => {
      discard();
      // Whatever comes of it, the only copy of this text is the one kept here.
      return startSave(table, { id, userId: edit.userId, changes: mine, base: theirs ?? undefined }, true);
    },
  };
  return clash;
}

// ---------------------------------------------------------------------------
// The queue

/** What the user still has to settle. An edit nobody is left to hear about is kept too. */
function clashFor(entry: Entry, { edit, late }: Job, outcome: SettledSave<AnyRow>) {
  if (outcome.status === "conflict") return outcome.clash as Clash<AnyRow> & { edit: Edit };
  if (!late || (outcome.status !== "missing" && outcome.status !== "failed")) return null;
  const missing = outcome.status === "missing";
  return clashOf(entry, edit, missing ? "missing" : "refused", missing ? null : entry.server, Object.keys(edit.changes));
}

function settle(entry: Entry, job: Job, outcome: SettledSave<AnyRow>) {
  entry.jobs = entry.jobs.filter((other) => other !== job);
  if (outcome.status === "saved") {
    entry.server = outcome.row;
    retryDelay = FIRST_RETRY_MS;
  }
  const clash = clashFor(entry, job, outcome);
  if (clash) {
    entry.server = clash.theirs ?? entry.server;
    clashes.set(entryKey(entry.table.name, entry.id), clash);
    keep(clash.edit);
  } else forget(job.edit);
  render(entry);
  if (entry.jobs.length === 0) {
    entries.delete(entryKey(entry.table.name, entry.id));
    // Server copies that arrived meanwhile are applied now.
    endSave(entry.id);
  }
  job.settle(outcome);
}

async function run(entry: Entry): Promise<void> {
  if (entry.running) return;
  entry.running = true;
  const started = account;
  while (entry.jobs.length > 0) {
    const job = entry.jobs[0]!;
    const outcome = await attempt(entry, job).catch((reason: unknown): Attempt => {
      logger.error("Saving failed unexpectedly", reason);
      return { status: "failed", error: { message: "Something went wrong while saving" } };
    });
    if (started !== account) return;
    // Cancelled while the request was out.
    if (!entry.jobs.includes(job)) continue;
    if (outcome === "waiting") {
      entry.running = false;
      hold(entry);
      return;
    }
    settle(entry, job, outcome);
    entry.waiting = false;
    announce();
  }
  entry.running = false;
}

/** Keep every edit of this record and tell its callers it is not stored yet. */
function hold(entry: Entry) {
  entry.waiting = true;
  for (const job of entry.jobs) {
    keep(job.edit);
    job.late = true;
    job.report({ status: "waiting", settled: job.settled });
  }
  announce();
  scheduleRetry();
}

function scheduleRetry() {
  if (retrying || retryTimer !== undefined) return;
  retryTimer = setTimeout(() => {
    retryDelay = Math.min(retryDelay * 2, LAST_RETRY_MS);
    void retrySaves();
  }, retryDelay);
}

/** Send what is waiting, one record at a time, until the server stops answering. */
export async function retrySaves(): Promise<void> {
  clearTimeout(retryTimer);
  retryTimer = undefined;
  if (retrying) return;
  retrying = true;
  try {
    for (const [key, entry] of Array.from(entries)) {
      if (!entry.waiting || entries.get(key) !== entry) continue;
      await run(entry);
      if (!entry.waiting) continue;
      // Start with another record next time, in case only this one is stuck.
      if (entries.delete(key)) entries.set(key, entry);
      break;
    }
  } finally {
    retrying = false;
  }
  if (waitingCount > 0) scheduleRetry();
}

/** Autosaved text replaces the copy still queued instead of piling up behind it. */
function absorb(entry: Entry, edit: Edit): Job | null {
  const job = entry.jobs[entry.jobs.length - 1];
  if (!job || (entry.running && entry.jobs.length === 1)) return null;
  const { changes, known } = job.edit;
  if (entry.table.recordsEach?.(changes) || Object.keys(changes).some((key) => !(key in edit.changes))) return null;
  job.edit = {
    ...job.edit,
    at: edit.at,
    changes: edit.changes,
    // The earlier edit still says what its fields were changed from.
    known: [
      ...(known.length > 0 ? known.map((copy, index) => ({ ...(edit.known[index] ?? edit.known[0]), ...copy })) : edit.known),
      ...(job.sent ? [changes] : []),
    ],
  };
  job.sent = false;
  return job;
}

function enqueue(table: RowTable<AnyRow>, edit: Edit, late = false): Job {
  const key = entryKey(table.name, edit.id);
  let entry = entries.get(key);
  if (!entry) {
    entry = {
      table, id: edit.id, server: table.read(edit.id) ?? null,
      touched: new Set(), jobs: [], running: false, waiting: false,
    };
    entries.set(key, entry);
    beginSave(edit.id);
  }
  let job = absorb(entry, edit);
  if (!job) {
    let report!: Job["report"];
    let finish!: Job["settle"];
    const first = new Promise<SaveOutcome<AnyRow>>((resolve) => { report = resolve; });
    const settled = new Promise<SettledSave<AnyRow>>((resolve) => { finish = resolve; });
    job = { edit, late, sent: false, settled, first, report, settle: (outcome) => { finish(outcome); report(outcome); } };
    entry.jobs.push(job);
  }
  render(entry);
  if (entry.waiting && !entry.running) hold(entry);
  else {
    announce();
    void run(entry);
  }
  return job;
}

export interface RowEdit<T> {
  id: string;
  userId: string;
  changes: Partial<T>;
  /**
   * What the user was editing from, when that is not the row on screen now: a
   * form keeps the values it opened with while the record changes behind it.
   */
  base?: Partial<T> | undefined;
}

/** Store an edit. Resolves once it is settled, or once it has to wait. */
export const saveRow = <T extends StoredRow>(table: RowTable<T>, edit: RowEdit<T>): Promise<SaveOutcome<T>> =>
  startSave(table, edit, false);

function startSave<T extends StoredRow>(
  table: RowTable<T>, { id, userId, changes, base }: RowEdit<T>, late: boolean,
): Promise<SaveOutcome<T>> {
  const shown = table.read(id);
  const names = Object.keys(changes).filter((key) => changes[key as keyof T] !== undefined);
  const known = shown || base ? [pick({ ...shown, ...base }, names)] : [];
  // An unsettled edit may still fail, so what is stored was in view as well.
  const server = entries.get(entryKey(table.name, id))?.server;
  if (!base && server) known.push(pick(server, names));
  return enqueue(table as unknown as RowTable<AnyRow>, {
    key: crypto.randomUUID(), userId, table: table.name, id,
    changes: pick(changes as Fields, names), known, at: new Date().toISOString(),
  }, late).first as Promise<SaveOutcome<T>>;
}

/** Whether an unsettled edit of this record writes `field`. */
export function isFieldPending(table: string, id: string, field: string): boolean {
  return Boolean(entries.get(entryKey(table, id))?.jobs.some(({ edit }) => field in edit.changes));
}

/** Send edits this account left unsaved on this device. */
export function resumeKeptEdits(userId: string, tables: readonly RowTable<StoredRow>[]): void {
  const active = new Set([...entries.values()].flatMap(({ jobs }) => jobs.map(({ edit }) => edit.key)));
  for (const clash of clashes.values()) active.add(clash.edit.key);
  for (const edit of readKept(userId)) {
    const table = tables.find(({ name }) => name === edit.table);
    if (table && !active.has(edit.key)) resendEdits(table, [edit]);
  }
}

/** The record was deleted here. Returns the edits it never got, for an undo. */
export function cancelSaves(table: string, id: string): Edit[] {
  const key = entryKey(table, id);
  const clash = clashes.get(key);
  clash?.discard();
  const dropped = clash ? [clash.edit] : [];
  const entry = entries.get(key);
  if (!entry) return dropped;
  entries.delete(key);
  const jobs = entry.jobs;
  entry.jobs = [];
  for (const { edit, settle: finish } of jobs) {
    forget(edit);
    finish({ status: "cancelled" });
  }
  endSave(id);
  announce();
  return [...dropped, ...jobs.map(({ edit }) => edit)];
}

/** The record is back, so send the edits its delete dropped. */
export function resendEdits<T extends StoredRow>(table: RowTable<T>, edits: readonly Edit[]): void {
  for (const edit of edits) enqueue(table as unknown as RowTable<AnyRow>, edit, true);
}

const keepUnsettled = () => entries.forEach(({ jobs }) => jobs.forEach(({ edit }) => keep(edit)));

/**
 * Another account, or nobody, is signed in now. Unsettled edits stay stored
 * under the account that made them and are sent when it returns.
 */
export function resetSaves(): void {
  keepUnsettled();
  account += 1;
  const open = [...entries.values()].flatMap(({ jobs }) => jobs);
  entries.clear();
  clashes.clear();
  unkept.clear();
  forgetSaves();
  clearTimeout(retryTimer);
  retryTimer = undefined;
  retryDelay = FIRST_RETRY_MS;
  open.forEach(({ settle: finish }) => finish({ status: "cancelled" }));
  announce();
}

if (typeof window !== "undefined") {
  const reconnect = () => {
    if (waitingCount === 0 || navigator.onLine === false) return;
    retryDelay = FIRST_RETRY_MS;
    void retrySaves();
  };
  window.addEventListener("online", reconnect);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") reconnect();
  });
  window.addEventListener("beforeunload", (event) => {
    if (unkept.size > 0) event.preventDefault();
  });
  // A request cut off by closing the tab may not have arrived.
  window.addEventListener("pagehide", keepUnsettled);
}

onAccountChange(resetSaves);
