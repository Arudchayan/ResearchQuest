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
import {
  forget, forgetKeptHere, isShared, keep, keptIds, latest, onKeptElsewhere, readKept, unkeptCount, withRecordLock,
  type Edit,
} from "./keptEdits";
import { mergeFields, sameField, type Fields } from "./rowMerge";
import { readRow, writeRow, type AnyRow, type RowError, type SendRow, type StoredRow } from "./rowRequests";
import { beginSave, endSave, forgetSaves } from "./rowRevisions";
import { logger } from "../utils/logger";
import { onAccountChange } from "./accountState";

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
  write?: SendRow;
}

export type { Edit, RowError, StoredRow };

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

interface Job {
  edit: Edit;
  /** The view that made the edit was told it has to wait, or is gone. */
  late: boolean;
  first: Promise<SaveOutcome<AnyRow>>;
  settled: Promise<SettledSave<AnyRow>>;
  report: (outcome: SaveOutcome<AnyRow>) => void;
  settle: (outcome: SettledSave<AnyRow>) => void;
}

/** Records of five kinds share one ledger; `saveRow` restores the caller's type. */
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
/** Of the edits held here, those that closing this tab would lose. */
export const unkeptSaves = unkeptCount;
/** Edits waiting for the user to pick a version; the same array until it changes. */
export const unsettledClashes = () => openClashes;
/** Edits not confirmed as stored, or waiting for the user to pick a version. */
export const hasUnsettledSaves = () => entries.size > 0 || clashes.size > 0;
export const openClash = (table: string, id: string | undefined): Clash<AnyRow> | undefined =>
  id ? clashes.get(entryKey(table, id)) : undefined;
/** The edit is safe on this device but not stored, so nothing may say it is. */
export const isHeldBack = (table: string, id: string) =>
  saveState(table, id) === "waiting" || clashes.has(entryKey(table, id));

/** Edits of this account that are not stored, from this tab or an earlier visit. */
export function unsettledCount(userId: string): number {
  const keys = new Set(keptIds(userId));
  for (const { jobs } of entries.values()) for (const { edit } of jobs) keys.add(edit.key);
  for (const { edit } of clashes.values()) keys.add(edit.key);
  return keys.size;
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

type Attempt = SettledSave<AnyRow> | "waiting";
type Plan = { fields: Fields; values: Fields } | { stop: () => Attempt };

/** What has to be written to `target` to make the edit, if anything can be. */
function planWrite(entry: Entry, edit: Edit, target: AnyRow): Plan {
  const { fields, conflicts } = mergeFields(edit.changes, edit.known, target);
  if (conflicts.length) return { stop: () => ({ status: "conflict", clash: clashOf(entry, edit, "changed", target, conflicts) }) };
  const values = entry.table.derive?.(fields, target) ?? fields;
  return Object.keys(values).length > 0 ? { fields, values } : { stop: () => ({ status: "saved", row: target }) };
}

/** What to send of this job: the version shared by all tabs, marked as sent. Null when it is settled. */
function takeEdit(job: Job): Edit | null {
  const edit = latest(job.edit);
  if (!edit) return null;
  job.edit = edit.sent ? edit : { ...edit, sent: true };
  if (!edit.sent && isShared(edit)) keep(job.edit);
  return job.edit;
}

/** Another tab stored this edit or gave it up, so show what there is now. */
async function settledElsewhere(entry: Entry, { edit }: Job): Promise<Attempt> {
  const stored = await readRow(entry.table.name, entry.id, edit.userId);
  if ("stop" in stored) return stored.stop === "waiting" ? "waiting" : { status: "cancelled" };
  entry.server = stored.row;
  const { fields, conflicts } = mergeFields(edit.changes, edit.known, stored.row);
  return conflicts.length > 0 || Object.keys(fields).length > 0 ? { status: "cancelled" } : { status: "saved", row: stored.row };
}

async function attempt(entry: Entry, job: Job): Promise<Attempt> {
  const { table, id, server } = entry;
  const { userId } = job.edit;
  const started = account;
  let target = server && table.covers?.(job.edit.changes, server) !== false ? server : null;
  let asked = false;
  let refused: string | null | undefined;
  for (let tries = 0; tries < ATTEMPTS; tries += 1) {
    if (started !== account) return { status: "cancelled" };
    if (navigator.onLine === false) return "waiting";
    const edit = takeEdit(job);
    if (!edit) return settledElsewhere(entry, job);
    if (!target) {
      const stored = await readRow(table.name, id, userId);
      if ("stop" in stored) return stored.stop;
      target = stored.row;
      asked = true;
      // The revision matched and still nothing was written: a refusal, not a race.
      if (target.updated_at === refused) return { status: "failed", error: { message: "The change was not accepted" } };
    }
    const plan = planWrite(entry, edit, target);
    if ("stop" in plan) {
      // This tab's copy is out of date when a reply was lost, so only the server can say what it has.
      if (asked) return plan.stop();
      target = null;
      continue;
    }
    const refusal = table.refuse ? await table.refuse(id, plan.fields, userId, target) : null;
    if (refusal) return { status: "failed", error: refusal };
    if (started !== account) return { status: "cancelled" };
    const written = await writeRow(table, id, userId, plan.values, target.updated_at);
    if ("stop" in written) return written.stop;
    if (written.row) return { status: "saved", row: { ...target, ...plan.values, ...written.row } };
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
    keepMine: async (): Promise<SaveOutcome<AnyRow>> => {
      // The question was answered in another tab.
      const open = clashes.get(key) === clash && latest(merged);
      discard();
      if (!open) return { status: "cancelled" };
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

/** Send the first job. False when the queue has to stop. */
async function sendNext(entry: Entry, job: Job): Promise<boolean> {
  const started = account;
  const outcome = await attempt(entry, job).catch((reason: unknown): Attempt => {
    logger.error("Saving failed unexpectedly", reason);
    return { status: "failed", error: { message: "Something went wrong while saving" } };
  });
  if (started !== account) return false;
  // Cancelled while the request was out.
  if (!entry.jobs.includes(job)) return true;
  if (outcome === "waiting") {
    entry.running = false;
    hold(entry);
    return false;
  }
  const newest = latest(job.edit);
  if (newest && newest !== job.edit) {
    // Another tab added to the edit while it was being sent, so that goes next.
    job.edit = newest;
    if (outcome.status === "saved") entry.server = outcome.row;
    render(entry);
    return true;
  }
  // Given up in another tab: nobody is to be asked about it here.
  settle(entry, job, newest || outcome.status === "saved" ? outcome : { status: "cancelled" });
  entry.waiting = false;
  announce();
  return true;
}

async function run(entry: Entry): Promise<void> {
  if (entry.running) return;
  entry.running = true;
  const started = account;
  let more = true;
  while (more && entry.jobs.length > 0) {
    const job = entry.jobs[0]!;
    // The account can change while another tab holds the lock.
    more = await withRecordLock(job.edit, async () => started === account && sendNext(entry, job));
  }
  if (more) entry.running = false;
}

/** Only the first time: from then on another tab may have changed or removed the kept copy. */
const share = ({ edit }: Job) => {
  if (!isShared(edit)) keep(edit);
};

/** Keep every edit of this record and tell its callers it is not stored yet. */
function hold(entry: Entry) {
  entry.waiting = true;
  for (const job of entry.jobs) {
    share(job);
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
  const held = latest(job.edit);
  if (!held) return null;
  const { changes, known } = held;
  // Only over the text it was typed on: another tab or view may have made the waiting one.
  const follows = Object.keys(changes).every((key) =>
    key in edit.changes && edit.known.some((copy) => sameField(key, copy[key], changes[key])));
  if (!follows || entry.table.recordsEach?.(changes)) return null;
  const { sent, ...rest } = held;
  job.edit = {
    ...rest,
    at: edit.at,
    changes: edit.changes,
    // The earlier edit still says what its fields were changed from.
    known: [
      ...(known.length > 0 ? known.map((copy, index) => ({ ...(edit.known[index] ?? edit.known[0]), ...copy })) : edit.known),
      ...(sent ? [changes] : []),
    ],
  };
  if (isShared(held)) keep(job.edit);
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
  // An edit from before has its own kept copy, so it is not folded into another.
  let job = late ? null : absorb(entry, edit);
  if (!job) {
    let report!: Job["report"];
    let finish!: Job["settle"];
    const first = new Promise<SaveOutcome<AnyRow>>((resolve) => { report = resolve; });
    const settled = new Promise<SettledSave<AnyRow>>((resolve) => { finish = resolve; });
    job = { edit, late, settled, first, report, settle: (outcome) => { finish(outcome); report(outcome); } };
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
  const names = (Object.keys(changes) as (keyof T & string)[]).filter((key) => changes[key] !== undefined &&
    // A form sends every field. One left alone in it follows what is shown by now.
    !(shown && base && key in base && sameField(key, changes[key], base[key]) && !sameField(key, changes[key], shown[key])));
  if (shown && names.length === 0) return Promise.resolve({ status: "saved", row: shown });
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

/** Whose kept edits this tab shows and sends; nobody's until its records are loaded. */
let following: { userId: string; tables: readonly RowTable<StoredRow>[] } | null = null;

function follow(edits: Edit[]) {
  const active = new Set([...entries.values()].flatMap(({ jobs }) => jobs.map(({ edit }) => edit.key)));
  for (const clash of clashes.values()) active.add(clash.edit.key);
  for (const edit of edits) {
    const table = following?.tables.find(({ name }) => name === edit.table);
    if (table && !active.has(edit.key)) resendEdits(table, [edit]);
  }
}

/** Send edits this account left unsaved on this device, and those other tabs keep from now on. */
export function resumeKeptEdits(userId: string, tables: readonly RowTable<StoredRow>[]): void {
  following = { userId, tables };
  follow(readKept(userId));
}

function changedElsewhere(key: string, edit: Edit | null) {
  for (const entry of entries.values()) {
    const job = entry.jobs.find((other) => other.edit.key === key);
    if (!job) continue;
    // A job being sent looks again when its reply is in.
    if (entry.running) return;
    const newest = latest(job.edit);
    if (newest) {
      job.edit = newest;
      render(entry);
    } else void run(entry);
    return;
  }
  const clash = [...clashes.values()].find((open) => open.edit.key === key);
  if (clash && !edit) clash.discard();
  else if (!clash && edit && edit.userId === following?.userId) follow(readKept(edit.userId));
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

const keepUnsettled = () => entries.forEach(({ jobs }) => jobs.forEach(share));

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
  forgetKeptHere();
  following = null;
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
    if (unkeptCount() > 0) event.preventDefault();
  });
  onKeptElsewhere(changedElsewhere);
  // A request cut off by closing the tab may not have arrived.
  window.addEventListener("pagehide", keepUnsettled);
}

onAccountChange(resetSaves);
