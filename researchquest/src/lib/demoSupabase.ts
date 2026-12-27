import { parseProjectBackupPair, type ResearchProjectBackupPair } from "../utils/projectBackup";
import { normalizePhraseText, parseSearchQuery } from "./searchPhrases";
import { demoBadgeEligibility } from "../utils/demoBadgeEligibility";
import { backupTables as clearBackupTables } from "../utils/backupCollections";
import { validTaskSubtasks } from "../utils/taskSubtasks";
import { clearReadingQueue } from "./readingQueue";
/**
 * In-memory Supabase-compatible client for ResearchQuest demo mode.
 *
 * The demo client mirrors the small subset of the Supabase JS API used by the
 * app: auth, postgrest-style queries, two RPCs, function invocation, and
 * realtime channels. Data is seeded from `demoData.ts` and mutated in place so
 * every view is fully interactive without a backend.
 */

import {
  buildDemoTables,
  generateId,
  DEMO_USER_EMAIL,
  DEMO_USER_ID,
  DEMO_USERNAME,
  type Row as DemoRow,
} from "./demoData";
import { doisMatch, normalizeDoi } from "../utils/paperUtils";
import { lookupDoiFromCrossref } from "../utils/doiLookup";
import { PaperLookupError } from "../utils/paperLookupError";

type Row = DemoRow;
type TableName = string;

interface Session {
  access_token: string;
  refresh_token: string;
  expires_at: number;
  user: {
    id: string;
    email: string;
    user_metadata: Record<string, unknown>;
  };
}

interface ChannelSubscription {
  event: string;
  table: string;
  filter?: string;
  callback: (payload: {
    eventType: "INSERT" | "UPDATE" | "DELETE";
    new?: Row;
    old?: Row;
  }) => void;
}

interface DemoChannel {
  on: (
    event: string,
    config: { event?: string; table: string; filter?: string },
    callback: ChannelSubscription["callback"],
  ) => DemoChannel;
  subscribe: (callback?: (status: string) => void) => DemoChannel;
  unsubscribe: () => Promise<"ok">;
}

type QueryResult = {
  data: unknown;
  error: { message: string; code?: string; details?: string } | null;
  count: number | null;
};

export const DEMO_TABLES_STORAGE_KEY = "rq_demo_tables_v1";

const tables: Record<TableName, Row[]> = {};

function assignTables(next: Record<TableName, Row[]>): void {
  for (const key of Object.keys(tables)) {
    delete tables[key];
  }
  Object.assign(tables, next);
}

let lastDemoSnapshot: string | null = null;

/** Where an unreadable original is kept so it can still be recovered by hand. */
export const DEMO_RECOVERY_STORAGE_KEY = "rq_demo_tables_v1_recovered";

export interface DemoStorageStatus {
  /** The last write could not be verified in storage: changes live in memory only. */
  degraded: boolean;
  /** The workspace holds data beyond the first-run seed. */
  modified: boolean;
  /** Collections (or "workspace") that were unreadable and replaced with sample data. */
  recovered: readonly string[];
}

let storageStatus: DemoStorageStatus = { degraded: false, modified: false, recovered: [] };
const storageListeners = new Set<() => void>();

function setStorageStatus(patch: Partial<DemoStorageStatus>): void {
  const next = { ...storageStatus, ...patch };
  if (next.degraded === storageStatus.degraded && next.modified === storageStatus.modified
    && next.recovered === storageStatus.recovered) return;
  storageStatus = next;
  storageListeners.forEach((listener) => listener());
}

export function getDemoStorageStatus(): DemoStorageStatus {
  return storageStatus;
}

export function subscribeDemoStorage(listener: () => void): () => void {
  storageListeners.add(listener);
  return () => { storageListeners.delete(listener); };
}

export function dismissDemoRecoveryNotice(): void {
  setStorageStatus({ recovered: [] });
}

function keepRecoverableOriginal(raw: string): void {
  try {
    if (localStorage.getItem(DEMO_RECOVERY_STORAGE_KEY) === null) localStorage.setItem(DEMO_RECOVERY_STORAGE_KEY, raw);
  } catch {
    // Storage is unavailable; the notice still explains what was excluded.
  }
}

const isRowList = (value: unknown): value is Row[] =>
  Array.isArray(value) && value.every((row) => row !== null && typeof row === "object" && !Array.isArray(row));

function readPersistedTables(onlyIfChanged = false): Record<TableName, Row[]> | null {
  try {
    if (typeof localStorage === "undefined") return null;
    const raw = localStorage.getItem(DEMO_TABLES_STORAGE_KEY);
    if (!raw || (onlyIfChanged && raw === lastDemoSnapshot)) return null;
    let parsed: unknown = null;
    try { parsed = JSON.parse(raw); } catch { /* handled below */ }
    const record = parsed as Record<string, unknown> | null;
    if (!record || typeof record !== "object" || Array.isArray(record) || !isRowList(record.notes)) {
      keepRecoverableOriginal(raw);
      lastDemoSnapshot = raw;
      // Leaving also removes the preserved original, so Exit demo must still ask.
      setStorageStatus({ modified: true, recovered: ["workspace"] });
      return null;
    }
    // Validate each collection on its own so one bad table cannot discard the rest.
    const faulty = Object.keys(record).filter((key) => !isRowList(record[key]));
    if (faulty.length > 0) {
      keepRecoverableOriginal(raw);
      const seed = buildDemoTables();
      for (const key of faulty) record[key] = seed[key] ?? [];
      setStorageStatus({ recovered: faulty });
    }
    lastDemoSnapshot = raw;
    setStorageStatus({ modified: true });
    return record as Record<TableName, Row[]>;
  } catch {
    return null;
  }
}

export function persistDemoTables(): void {
  try {
    if (typeof localStorage === "undefined") return;
    const snapshot = JSON.stringify(tables);
    localStorage.setItem(DEMO_TABLES_STORAGE_KEY, snapshot);
    // A write only counts once it reads back, so a silent no-op store is caught.
    if (localStorage.getItem(DEMO_TABLES_STORAGE_KEY) !== snapshot) throw new Error("unverified");
    lastDemoSnapshot = snapshot;
    setStorageStatus({ degraded: false, modified: true });
  } catch {
    // Quota / private-mode: demo stays in-memory for this document only.
    setStorageStatus({ degraded: true, modified: true });
  }
}

export function clearPersistedDemoTables(): void {
  clearReadingQueue(DEMO_USER_ID);
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.removeItem(DEMO_TABLES_STORAGE_KEY);
    // Leaving the demo promises removal, so the preserved unreadable copy goes too.
    localStorage.removeItem(DEMO_RECOVERY_STORAGE_KEY);
    lastDemoSnapshot = null;
    setStorageStatus({ degraded: false, modified: false, recovered: [] });
  } catch {
    // Ignore private-mode errors.
  }
}

/** Replace in-memory tables with the first-run seed without touching storage. */
export function resetDemoTablesToSeed(): void {
  assignTables(buildDemoTables());
  // The reset is deliberate, so do not re-adopt whatever storage still holds.
  try {
    lastDemoSnapshot = typeof localStorage === "undefined" ? null : localStorage.getItem(DEMO_TABLES_STORAGE_KEY);
  } catch {
    lastDemoSnapshot = null;
  }
}

/**
 * Adopt a snapshot another same-profile tab saved since this tab last read or
 * wrote storage, so a stale tab never overwrites that work with its old copy.
 */
function syncTablesFromNewerSnapshot(): void {
  const newer = readPersistedTables(true);
  if (newer) assignTables(newer);
}

/** Simulate a document reload: hydrate in-memory tables from localStorage. */
export function reloadDemoTablesFromStorage(): boolean {
  const persisted = readPersistedTables();
  if (!persisted) {
    assignTables(buildDemoTables());
    return false;
  }
  assignTables(persisted);
  return true;
}

Object.assign(tables, readPersistedTables() ?? buildDemoTables());

/** Copy both collections from the same local snapshot; no signed-in transport. */
export function readDemoProjectBackupPair() {
  if (currentSession?.user.id !== DEMO_USER_ID) throw new Error("The demo workspace changed.");
  const current = readPersistedTables(true);
  if (current) assignTables(current);
  return parseProjectBackupPair({
    researchProjects: (tables.research_projects ?? []).filter((row) => row.user_id === DEMO_USER_ID),
    researchMilestones: (tables.research_milestones ?? []).filter((row) => row.user_id === DEMO_USER_ID),
  }, DEMO_USER_ID);
}

export function restoreDemoProjectBackupPair(pair: ResearchProjectBackupPair) {
  if (currentSession?.user.id !== DEMO_USER_ID || pair.sourceOwner !== DEMO_USER_ID) {
    throw new Error("Demo Projects and Milestones can only be restored to a demo workspace.");
  }
  const current = readPersistedTables(true);
  if (current) assignTables(current);
  const projects = tables.research_projects ?? [];
  const milestones = tables.research_milestones ?? [];
  const oldProjects = new Map(projects.map((row) => [row.id, row]));
  const oldMilestones = new Map(milestones.map((row) => [row.id, row]));
  const projectAdds = pair.researchProjects.filter((row) => {
    const existing = oldProjects.get(row.id);
    if (existing && existing.user_id !== DEMO_USER_ID) throw new Error("A project ID is already in use.");
    return !existing;
  });
  const milestoneAdds = pair.researchMilestones.filter((row) => {
    const existing = oldMilestones.get(row.id);
    if (existing && (existing.user_id !== DEMO_USER_ID || existing.project_id !== row.project_id)) {
      throw new Error("A milestone ID is already in use by a different project.");
    }
    return !existing;
  });
  if (projectAdds.length || milestoneAdds.length) {
    const next = {
      ...tables,
      research_projects: [...projects, ...projectAdds],
      research_milestones: [...milestones, ...milestoneAdds],
    };
    const serialized = JSON.stringify(next);
    // A quota failure leaves both collections unchanged and reports failure.
    localStorage.setItem(DEMO_TABLES_STORAGE_KEY, serialized);
    lastDemoSnapshot = serialized;
    setStorageStatus({ degraded: false, modified: true });
    assignTables(next);
    for (const row of projectAdds) emitTable("research_projects", { eventType: "INSERT", new: row });
    for (const row of milestoneAdds) emitTable("research_milestones", { eventType: "INSERT", new: row });
  }
  const imported = projectAdds.length + milestoneAdds.length;
  return { imported, skipped: pair.researchProjects.length + pair.researchMilestones.length - imported };
}

/** A read of the same local rows the demo workspace edits. */
export function readDemoBadges(owner: string): string[] {
  return demoBadgeEligibility(tables, owner);
}

function makeSession(email: string): Session {
  return {
    access_token: `demo-access-${Date.now()}`,
    refresh_token: `demo-refresh-${Date.now()}`,
    expires_at: Date.now() + 1000 * 60 * 60 * 24,
    user: {
      id: DEMO_USER_ID,
      email,
      user_metadata: { username: DEMO_USERNAME },
    },
  };
}

/** Demo mode starts signed in so first-run lands in the workspace, not auth. */
let currentSession: Session | null = makeSession(DEMO_USER_EMAIL);
const authListeners: Array<(event: string, session: Session | null) => void> =
  [];
const channelSubscriptions: Array<ChannelSubscription & { channel: DemoChannel }> =
  [];

function emitAuth(event: string, session: Session | null) {
  authListeners.forEach((listener) => listener(event, session));
}

function emitTable(table: TableName, change: Parameters<ChannelSubscription["callback"]>[0]) {
  // Same shape as realtime-js: row snapshots, with {} for the side that does not exist.
  const payload = {
    schema: "public", table, commit_timestamp: new Date().toISOString(), errors: null,
    ...change, new: { ...change.new }, old: { ...change.old },
  };
  channelSubscriptions.forEach((subscription) => {
    if (subscription.table !== table) return;
    if (subscription.event !== "*" && subscription.event !== payload.eventType) return;
    const filter = subscription.filter ?? "";
    const payloadUserId = payload.new.user_id ?? payload.old.user_id;
    const filterUserId = filter.match(/user_id=eq\.([^\s]+)/)?.[1];
    if (filterUserId && payloadUserId && filterUserId !== payloadUserId) {
      return;
    }
    subscription.callback(payload);
  });
}

let latestClearBackup: { fingerprint: string; serialized: string } | null = null;
const demoClearReceipts = new Map<string, string>();

function demoClearSnapshotRows() {
  return Object.fromEntries(Object.entries(clearBackupTables).map(([key, table]) => [
    key, (tables[table] ?? []).filter(row => row.user_id === DEMO_USER_ID)
      .sort((a, b) => String(a.id).localeCompare(String(b.id))),
  ]));
}

// Project names and IDs are text, even if a name resembles a date.
export function compareDemoProjectText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function compareValues(a: unknown, b: unknown, column: string): number {
  if (a == null && b == null) return 0;
  if (a == null) return -1;
  if (b == null) return 1;
  // Only date-typed columns sort by time: Date.parse also accepts titles and IDs.
  if (/(_at|_date|_day)$|^date$/.test(column)) {
    const difference = Date.parse(String(a)) - Date.parse(String(b));
    if (!Number.isNaN(difference)) return difference;
  }
  if (typeof a === "number" && typeof b === "number") return a - b;
  return compareDemoProjectText(String(a), String(b));
}

function matchesFilter(
  row: Row,
  filter: { column: string; operator: string; value: unknown; negatedValue?: unknown },
): boolean {
  const actual = row[filter.column];
  switch (filter.operator) {
    case "eq":
      return actual === filter.value;
    case "neq":
      return actual !== filter.value;
    case "imatch":
      return typeof actual === "string" && filter.value instanceof RegExp &&
        filter.value.test(actual);
    case "gt":
      return actual != null && compareValues(actual, filter.value, filter.column) > 0;
    case "gte":
      return actual != null && compareValues(actual, filter.value, filter.column) >= 0;
    case "lt":
      return actual != null && compareValues(actual, filter.value, filter.column) < 0;
    case "lte":
      return actual != null && compareValues(actual, filter.value, filter.column) <= 0;
    case "is":
      return filter.value == null ? actual == null : actual === filter.value;
    case "in": {
      const values = Array.isArray(filter.value) ? filter.value : [filter.value];
      return values.some((value) => actual === value);
    }
    case "contains":
      if (Array.isArray(actual)) {
        const wanted = Array.isArray(filter.value) ? filter.value : [filter.value];
        return wanted.every((value) => actual.includes(value));
      }
      return false;
    case "ilike": {
      if (typeof actual !== "string" || typeof filter.value !== "string") return false;
      const pattern = filter.value
        .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
        .replace(/%/g, ".*")
        .replace(/_/g, ".");
      return new RegExp(`^${pattern}$`, "is").test(actual);
    }
    case "overlaps": {
      if (!Array.isArray(actual) || !Array.isArray(filter.value)) return false;
      return filter.value.some((value) => actual.includes(value));
    }
    case "is-not-null":
      return actual != null;
    case "not":
      return !matchesFilter(row, {
        column: filter.column,
        operator: String(filter.value),
        value: filter.negatedValue,
      });
    default:
      return false;
  }
}

function parseSelect(select: string): {
  all: boolean;
  scalarColumns: string[];
  relationships: Array<{ table: string; columns: string[] }>;
} {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const char of select) {
    if (char === "(") {
      depth++;
      current += char;
    } else if (char === ")") {
      depth--;
      current += char;
    } else if (char === "," && depth === 0) {
      parts.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  if (current.trim()) parts.push(current);

  const all = parts.some((part) => part.trim() === "*");
  const scalarColumns: string[] = [];
  const relationships: Array<{ table: string; columns: string[] }> = [];

  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed || trimmed === "*") continue;
    const openParen = trimmed.indexOf("(");
    if (openParen === -1) {
      scalarColumns.push(trimmed);
    } else {
      const table = trimmed.slice(0, openParen).trim();
      const inner = trimmed
        .slice(openParen + 1, trimmed.lastIndexOf(")"))
        .split(",")
        .map((column) => column.trim())
        .filter(Boolean);
      relationships.push({ table, columns: inner });
    }
  }

  return { all, scalarColumns, relationships };
}

function countTopicLinks(table: string, row: Row): number {
  const linkTable = tables[table];
  if (!linkTable) return 0;
  const entityColumn =
    table === "topic_notes"
      ? "note_id"
      : table === "topic_papers"
        ? "paper_id"
        : "idea_id";
  return linkTable.filter(
    (link) =>
      link.user_id === row.user_id &&
      (link.topic_id === row.id || link[entityColumn] === row.id),
  ).length;
}

/** Mirrors the schema's ON DELETE CASCADE foreign keys: child table and column. */
const DELETE_CASCADES: Partial<Record<string, readonly (readonly [string, string])[]>> = {
  research_projects: [["research_milestones", "project_id"]],
  topics: [["topic_notes", "topic_id"], ["topic_papers", "topic_id"], ["topic_ideas", "topic_id"], ["topic_quests", "topic_id"]],
  notes: [["topic_notes", "note_id"]],
  papers: [["topic_papers", "paper_id"]],
  ideas: [["topic_ideas", "idea_id"]],
};

function cascadeDelete(parent: string, removed: Row[]) {
  for (const [table, column] of DELETE_CASCADES[parent] ?? []) {
    const gone = (row: Row) =>
      removed.some((item) => item.id === row[column] && item.user_id === row.user_id);
    const rows = tables[table] ?? [];
    rows.filter(gone).forEach((row) => emitTable(table, { eventType: "DELETE", old: row }));
    tables[table] = rows.filter((row) => !gone(row));
  }
}

function projectRow(row: Row, select: string): Row {
  const parsed = parseSelect(select);
  if (parsed.all && parsed.relationships.length === 0 && parsed.scalarColumns.length === 0) {
    return { ...row };
  }

  const projected: Row = parsed.all ? { ...row } : {};
  for (const column of parsed.scalarColumns) {
    projected[column] = row[column] ?? null;
  }
  for (const relationship of parsed.relationships) {
    const { table, columns } = relationship;
    if (columns.length === 1 && columns[0] === "count") {
      projected[table] = [{ count: countTopicLinks(table, row) }];
      continue;
    }
    if (table === "topics") {
      const topic = tables.topics.find((item) => item.id === row.topic_id);
      projected.topics = topic
        ? Object.fromEntries(columns.map((column) => [column, topic[column] ?? null]))
        : null;
      continue;
    }
    const related = (tables[table] ?? []).filter((item) => item.id === row[`${table.replace(/s$/, "")}_id`] || item.id === row[table === "topics" ? "topic_id" : `${table}_id`]);
    projected[table] = related.map((item) => {
      const itemProjection: Row = {};
      columns.forEach((column) => {
        if (column in item) itemProjection[column] = item[column];
      });
      return itemProjection;
    });
  }
  return projected;
}

function splitTopLevel(input: string): string[] {
  const parts: string[] = [];
  let current = "";
  let depth = 0;
  let inQuotes = false;
  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    // A backslash inside quotes takes the next character with it.
    if (inQuotes && char === "\\") {
      current += char + (input[++i] ?? "");
      continue;
    }
    if (char === '"') {
      inQuotes = !inQuotes;
      current += char;
      continue;
    }
    if (!inQuotes) {
      if (char === "(") depth += 1;
      else if (char === ")") depth -= 1;
      else if (char === "," && depth === 0) {
        parts.push(current.trim());
        current = "";
        continue;
      }
    }
    current += char;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function parsePostgrestValue(raw: string): unknown {
  const trimmed = raw.trim();
  if (trimmed === "null") return null;
  if (trimmed === "true") return true;
  if (trimmed === "false") return false;
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1).replace(/\\(.)/g, "$1");
  }
  return trimmed;
}

function parseScalarCondition(raw: string): {
  column: string;
  operator: string;
  value: unknown;
} {
  const match = raw.match(
    /^([a-zA-Z0-9_]+)\.(eq|neq|lt|lte|gt|gte|is|ilike|imatch)\.(.*)$/,
  );
  if (!match) {
    return { column: raw, operator: "eq", value: raw };
  }
  return {
    column: match[1],
    operator: match[2],
    value: match[2] === "imatch"
      ? new RegExp(String(parsePostgrestValue(match[3])), "i")
      : parsePostgrestValue(match[3]),
  };
}

function parseOrGroups(filters: string): Array<
  Array<{ column: string; operator: string; value: unknown }>
> {
  return splitTopLevel(filters).map((part) => {
    const andMatch = part.match(/^and\((.*)\)$/s);
    if (andMatch) {
      return splitTopLevel(andMatch[1]).map(parseScalarCondition);
    }
    return [parseScalarCondition(part)];
  });
}

class DemoQuery {
  private tableName: TableName;
  private operation: "read" | "insert" | "upsert" | "update" | "delete" = "read";
  private selectColumns = "*";
  private countRequested = false;
  private headOnly = false;
  private filters: Array<{
    column: string;
    operator: string;
    value: unknown;
    negatedValue?: unknown;
  }> = [];
  private orClauses: Array<
    Array<Array<{ column: string; operator: string; value: unknown }>>
  > = [];
  private sorts: Array<{ column: string; ascending: boolean; nullsFirst: boolean }> = [];
  private rangeStart: number | null = null;
  private rangeEnd: number | null = null;
  private limitValue: number | null = null;
  private wantSingle = false;
  private wantMaybeSingle = false;
  private insertRows: Row[] = [];
  private updatePatch: Row = {};
  private onConflict: string | null = null;
  private ignoreDuplicates = false;
  private returnSelected = false;
  private committed = false;

  constructor(tableName: TableName) {
    this.tableName = tableName;
  }

  select(columns?: string | null, options?: { count?: "exact"; head?: boolean }): this {
    if (columns) this.selectColumns = columns;
    if (options?.count === "exact") this.countRequested = true;
    if (options?.head) this.headOnly = true;
    if (this.operation !== "read") this.returnSelected = true;
    return this;
  }

  eq(column: string, value: unknown): this {
    this.filters.push({ column, operator: "eq", value });
    return this;
  }

  regexIMatch(column: string, pattern: string): this {
    this.filters.push({ column, operator: "imatch", value: new RegExp(pattern, "i") });
    return this;
  }

  neq(column: string, value: unknown): this {
    this.filters.push({ column, operator: "neq", value });
    return this;
  }

  or(filters: string): this {
    this.orClauses.push(parseOrGroups(filters));
    return this;
  }

  is(column: string, value: unknown): this {
    this.filters.push({ column, operator: "is", value });
    return this;
  }

  gt(column: string, value: unknown): this {
    this.filters.push({ column, operator: "gt", value });
    return this;
  }

  gte(column: string, value: unknown): this {
    this.filters.push({ column, operator: "gte", value });
    return this;
  }

  lt(column: string, value: unknown): this {
    this.filters.push({ column, operator: "lt", value });
    return this;
  }

  lte(column: string, value: unknown): this {
    this.filters.push({ column, operator: "lte", value });
    return this;
  }

  ilike(column: string, pattern: string): this {
    this.filters.push({ column, operator: "ilike", value: pattern });
    return this;
  }

  overlaps(column: string, values: unknown[]): this {
    this.filters.push({ column, operator: "overlaps", value: values });
    return this;
  }

  in(column: string, values: unknown[]): this {
    this.filters.push({ column, operator: "in", value: values });
    return this;
  }

  contains(column: string, value: unknown): this {
    this.filters.push({ column, operator: "contains", value });
    return this;
  }

  match(values: Row): this {
    Object.entries(values).forEach(([column, value]) => {
      this.filters.push({ column, operator: "eq", value });
    });
    return this;
  }

  not(column: string, operator: string, value: unknown): this {
    if (operator === "is") {
      if (value === null) {
        this.filters.push({ column, operator: "is-not-null", value: null });
      } else {
        this.filters.push({ column, operator: "is", value });
      }
    } else {
      this.filters.push({
        column,
        operator: "not",
        value: operator,
        negatedValue: value,
      });
    }
    return this;
  }

  order(column: string, options?: { ascending?: boolean; nullsFirst?: boolean }): this {
    this.sorts.push({
      column,
      ascending: options?.ascending ?? true,
      nullsFirst: options?.nullsFirst ?? false,
    });
    return this;
  }

  range(from: number, to: number): this {
    this.rangeStart = from;
    this.rangeEnd = to;
    return this;
  }

  limit(count: number): this {
    this.limitValue = count;
    return this;
  }

  single(): this {
    this.wantSingle = true;
    return this;
  }

  maybeSingle(): this {
    this.wantMaybeSingle = true;
    return this;
  }

  insert(rows: Row | Row[]): this {
    this.operation = "insert";
    this.insertRows = Array.isArray(rows) ? rows : [rows];
    return this;
  }

  upsert(rows: Row | Row[], options?: { onConflict?: string; ignoreDuplicates?: boolean }): this {
    this.operation = "upsert";
    this.insertRows = Array.isArray(rows) ? rows : [rows];
    this.onConflict = options?.onConflict ?? "id";
    this.ignoreDuplicates = options?.ignoreDuplicates ?? false;
    return this;
  }

  update(patch: Row): this {
    this.operation = "update";
    this.updatePatch = patch;
    return this;
  }

  delete(): this {
    this.operation = "delete";
    return this;
  }

  private filteredRows(): Row[] {
    return (tables[this.tableName] ?? []).filter((row) => {
      if (!this.filters.every((filter) => matchesFilter(row, filter))) {
        return false;
      }
      return this.orClauses.every((clause) =>
        clause.some((group) =>
          group.every((filter) => matchesFilter(row, filter)),
        ),
      );
    });
  }

  private sortedRows(rows: Row[]): Row[] {
    const result = [...rows];
    for (const sort of [...this.sorts].reverse()) {
      result.sort((a, b) => {
        const aValue = a[sort.column];
        const bValue = b[sort.column];
        if (aValue == null && bValue == null) return 0;
        if (aValue == null) return sort.nullsFirst ? -1 : 1;
        if (bValue == null) return sort.nullsFirst ? 1 : -1;
        const compared = compareValues(aValue, bValue, sort.column);
        return sort.ascending ? compared : -compared;
      });
    }
    return result;
  }

  private slicedRows(rows: Row[]): Row[] {
    let result = rows;
    if (this.rangeStart != null && this.rangeEnd != null) {
      result = result.slice(this.rangeStart, this.rangeEnd + 1);
    }
    if (this.limitValue != null) {
      result = result.slice(0, this.limitValue);
    }
    return result;
  }

  /** single() needs exactly one row and maybeSingle() at most one, as PostgREST does. */
  private respond(rows: Row[] | null, count: number | null): QueryResult {
    if (!rows || !(this.wantSingle || this.wantMaybeSingle)) return { data: rows, error: null, count };
    if (rows.length > 1 || (this.wantSingle && !rows.length)) {
      return {
        data: null,
        count: null,
        error: {
          code: "PGRST116",
          message: "JSON object requested, multiple (or no) rows returned",
          details: `Results contain ${rows.length} rows, application/vnd.pgrst.object+json requires 1 row`,
        },
      };
    }
    return { data: rows[0] ?? null, error: null, count };
  }

  private execute(): QueryResult {
    if (this.tableName === "ideas" ||
      (this.tableName === "research_projects" && this.operation === "update") ||
      (this.tableName === "research_milestones" && this.operation !== "read")) {
      // Read the latest saved rows before persisting a whole demo snapshot.
      const newerTables = readPersistedTables(true);
      if (newerTables) assignTables(newerTables);
    }
    if (this.operation === "read") {
      const allRows = this.filteredRows();
      const ordered = this.sortedRows(allRows);
      const sliced = this.slicedRows(ordered);
      const count = this.countRequested ? allRows.length : null;
      const data = this.headOnly
        ? []
        : sliced.map((row) => projectRow(row, this.selectColumns));
      return this.respond(data, count);
    }

    if (this.operation === "insert" || this.operation === "upsert") {
      if (this.tableName === "tasks" && this.insertRows.some(row =>
        row.subtasks !== undefined && !validTaskSubtasks(row.subtasks))) {
        return { data: null, count: 0, error: { code: "23514", message: "Invalid task checklist" } };
      }
      // Mirror research_milestones_project_owner_fkey: a milestone's project
      // must exist and belong to the same owner.
      if (this.tableName === "research_milestones" && this.insertRows.some(row =>
        row.project_id != null && !(tables.research_projects ?? []).some(project =>
          project.id === row.project_id && project.user_id === row.user_id))) {
        return { data: null, count: 0, error: { code: "23503", message: "Milestone project not found" } };
      }
      // Build a candidate table so a rejected batch leaves no row and no event behind.
      const next = [...(tables[this.tableName] ?? [])];
      const inserted: Row[] = [];
      const events: Parameters<ChannelSubscription["callback"]>[0][] = [];
      const conflictColumns = (this.onConflict ?? "id")
        .split(",")
        .map((column) => column.trim());
      const pair = UNIQUE_PAIRS[this.tableName];

      for (const input of this.insertRows) {
        const existing =
          this.operation === "upsert"
            ? next.find((row) =>
                conflictColumns.every(
                  (column) =>
                    column in row &&
                    column in input &&
                    row[column] === input[column],
                ),
              )
            : undefined;

        if (existing && this.ignoreDuplicates) continue;

        const now = new Date().toISOString();
        if (existing) {
          // Columns left out of the payload keep their stored values.
          const row: Row = { ...existing, ...JSON.parse(JSON.stringify(input)), updated_at: now };
          next[next.indexOf(existing)] = row;
          inserted.push(row);
          events.push({ eventType: "UPDATE", new: row, old: existing });
          continue;
        }
        const row: Row = {
          ...(this.tableName === "tasks" ? { subtasks: [] } : {}),
          ...input,
          id: input.id ?? generateId(this.tableName),
          ...(this.tableName === "focus_sessions" ? { completed_at: input.completed_at ?? now } : {}),
          created_at: input.created_at ?? now,
          // Like the database: only the UPDATE trigger stamps updated_at, so an
          // inserted row (for example a backup restore) keeps the value it carries.
          updated_at: existing ? now : typeof input.updated_at === "string" ? input.updated_at : now,
        };
        if (next.some((other) => other.id === row.id || (pair && other.user_id === row.user_id
          && other[pair[0]] === row[pair[0]] && other[pair[1]] === row[pair[1]]))) {
          return { data: null, count: null, error: { code: "23505",
            message: `duplicate key value violates unique constraint "${this.tableName}_${pair ? "key" : "pkey"}"` } };
        }
        next.push(row);
        inserted.push(row);
        events.push({ eventType: "INSERT", new: row });
      }

      const data = this.returnSelected
        ? inserted.map((row) => projectRow(row, this.selectColumns))
        : null;
      // PostgREST rolls a write back when single() cannot be satisfied.
      if (this.wantSingle && data && data.length !== 1) return this.respond(data, null);
      tables[this.tableName] = next;
      this.committed = true;
      events.forEach((event) => emitTable(this.tableName, event));
      return this.respond(data, inserted.length);
    }

    if (this.operation === "update") {
      if (this.tableName === "tasks" && this.updatePatch.subtasks !== undefined &&
        !validTaskSubtasks(this.updatePatch.subtasks)) {
        return { data: null, count: 0, error: { code: "23514", message: "Invalid task checklist" } };
      }
      const matching = this.filteredRows();
      if (this.wantSingle && this.returnSelected && matching.length !== 1) return this.respond(matching, null);
      const updated: Row[] = [];
      const events: Parameters<ChannelSubscription["callback"]>[0][] = [];
      for (const row of matching) {
        const previous = { ...row };
        const last = typeof row.updated_at === "string" ? Date.parse(row.updated_at) : NaN;
        const now = new Date((this.tableName === "tasks" || this.tableName === "ideas") && Number.isFinite(last)
          ? Math.max(Date.now(), last + 1) : Date.now()).toISOString();
        Object.entries(this.updatePatch).forEach(([column, value]) => {
          if (value !== undefined) row[column] = value;
        });
        row.updated_at = now;
        updated.push(row);
        events.push({ eventType: "UPDATE", new: row, old: previous });
      }
      this.committed = true;
      events.forEach((event) => emitTable(this.tableName, event));
      const data = this.returnSelected
        ? updated.map((row) => projectRow(row, this.selectColumns))
        : null;
      return this.respond(data, updated.length);
    }

    // delete
    const tableRows = tables[this.tableName] ?? [];
    const matching = this.filteredRows();
    if (this.wantSingle && this.returnSelected && matching.length !== 1) return this.respond(matching, null);
    tables[this.tableName] = tableRows.filter((row) => !matching.includes(row));
    this.committed = true;
    matching.forEach((row) =>
      emitTable(this.tableName, { eventType: "DELETE", old: row }),
    );
    if (this.tableName === "feed_sources") nullRemovedSourceLinks(matching);
    if (matching.length) cascadeDelete(this.tableName, matching);
    const data = this.returnSelected
      ? matching.map((row) => projectRow(row, this.selectColumns))
      : null;
    return this.respond(data, matching.length);
  }

  then<TResult1 = QueryResult, TResult2 = never>(
    onFulfilled?: ((value: QueryResult) => TResult1 | PromiseLike<TResult1>) | null,
    onRejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    return new Promise((resolve, reject) => {
      try {
        syncTablesFromNewerSnapshot();
        const result = this.execute();
        if (this.committed) persistDemoTables();
        resolve(result as QueryResult);
      } catch (error) {
        reject(error);
      }
    }).then(onFulfilled as ((value: unknown) => TResult1 | PromiseLike<TResult1>) | null | undefined, onRejected);
  }

  catch<TResult = never>(
    onRejected?: ((reason: unknown) => TResult | PromiseLike<TResult>) | null,
  ): Promise<QueryResult | TResult> {
    return this.then(undefined, onRejected);
  }
}

const demoAuth = {
  async getSession() {
    return { data: { session: currentSession }, error: null };
  },
  async getUser() {
    return {
      data: { user: currentSession?.user ?? null },
      error: null,
    };
  },
  async signInWithPassword({ email }: { email: string; password: string }) {
    const session = makeSession(email);
    currentSession = session;
    emitAuth("SIGNED_IN", session);
    return { data: { user: session.user, session }, error: null };
  },
  async signUp({ email }: { email: string; password: string }) {
    const session = makeSession(email);
    currentSession = session;
    emitAuth("SIGNED_IN", session);
    return {
      data: { user: session.user, session },
      error: null,
    };
  },
  async signOut() {
    currentSession = null;
    emitAuth("SIGNED_OUT", null);
    return { error: null };
  },
  async resetPasswordForEmail(_email: string) {
    return { data: null, error: null };
  },
  async signInWithOAuth() {
    return { data: null, error: null };
  },
  onAuthStateChange(callback: (event: string, session: Session | null) => void) {
    authListeners.push(callback);
    return {
      data: {
        subscription: {
          unsubscribe: () => {
            const index = authListeners.indexOf(callback);
            if (index !== -1) authListeners.splice(index, 1);
          },
        },
      },
    };
  },
};

const demoFunctions = {
  async invoke(functionName: string, options?: { body?: unknown; signal?: AbortSignal }) {
    const body = (options?.body ?? {}) as Record<string, unknown>;

    if (functionName === "fetch-paper") {
      const mockPapers = [
        {
          doi: "10.48550/arXiv.2005.11401",
          title: "Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks",
          authors: ["Patrick Lewis", "Ethan Perez", "Aleksandra Piktus"],
          abstract:
            "Large pre-trained language models struggle to store and access knowledge. RAG combines parametric and non-parametric memory.",
          publicationDate: 2020,
          sourceUrl: "https://arxiv.org/abs/2005.11401",
          containerTitle: "arXiv",
          publisher: "arXiv",
          type: "preprint",
        },
        {
          doi: "10.48550/arXiv.1706.03762",
          title: "Attention Is All You Need",
          authors: ["Ashish Vaswani", "Noam Shazeer", "Niki Parmar"],
          abstract:
            "The Transformer architecture replaces recurrence with attention mechanisms.",
          publicationDate: 2017,
          sourceUrl: "https://arxiv.org/abs/1706.03762",
          containerTitle: "arXiv",
          publisher: "arXiv",
          type: "preprint",
        },
        {
          doi: "10.48550/arXiv.2210.03629",
          title: "ReAct: Synergizing Reasoning and Acting in Language Models",
          authors: ["Shunyu Yao", "Jeffrey Zhao", "Dian Yu"],
          abstract:
            "Interleaving reasoning traces and actions enables grounded decision making.",
          publicationDate: 2022,
          sourceUrl: "https://arxiv.org/abs/2210.03629",
          containerTitle: "arXiv",
          publisher: "arXiv",
          type: "preprint",
        },
      ];
      const doi =
        typeof body.doi === "string" ? normalizeDoi(body.doi) : "";
      if (doi) {
        const match = mockPapers.find((paper) => doisMatch(paper.doi, doi));
        if (match) {
          return { data: { data: match, error: null }, error: null };
        }
        let paper;
        try {
          paper = await lookupDoiFromCrossref(doi, (url, init) =>
            fetch(url, { ...init, signal: options?.signal }),
          );
        } catch (err) {
          if (!(err instanceof PaperLookupError)) throw err;
          return {
            data: { error: { code: err.code, message: err.message } },
            error: null,
          };
        }
        if (!paper) {
          return {
            data: {
              error: { code: "NOT_FOUND", message: "Paper not found" },
            },
            error: null,
          };
        }
        return { data: { data: paper, error: null }, error: null };
      }
      if (!body.query) {
        return { data: { data: mockPapers[0], error: null }, error: null };
      }
      const from = Number(body.fromYear) || 0;
      const to = Number(body.toYear) || 9999;
      const eligible = mockPapers.filter(
        ({ publicationDate }) => publicationDate >= from && publicationDate <= to,
      );
      const offset = Number(body.offset) || 0;
      const next = offset + (Number(body.rows) || 3);
      return {
        data: {
          data: eligible.slice(offset, next),
          nextOffset: next < eligible.length ? next : null,
          error: null,
        },
        error: null,
      };
    }

    if (functionName === "deep-research") {
      const query = String(body.query ?? "research");
      const demoTimestamp = new Date().toISOString();
      if (Array.isArray(body.sources)) {
        const sourceIds = body.sources.map((source) => String((source as { id?: unknown }).id));
        return {
          data: {
            data: {
              stage: "synthesis",
              synthesisProvider: "demo",
              sourceIds,
              claims: [
                {
                  text: `Demo synthesis of ${sourceIds.length} selected source(s) on "${query}" (simulated, not real findings).`,
                  sourceIds,
                  supported: true,
                },
              ],
              suggestedKeywords: ["retrieval-augmented generation", "attention mechanism"],
            },
          },
          error: null,
        };
      }
      const fromYear = Number(body.fromYear) || null;
      const toYear = Number(body.toYear) || null;
      const offset = Number(body.offset) || 0;
      // Two pages, the second repeating one work, so paging behaves as it does live.
      const demoSources = (
        [
          [
            "demo-rag", "Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks", 2020, 12000, "Patrick Lewis",
            "RAG combines parametric and non-parametric memory for knowledge-intensive tasks.", "10.48550/arxiv.2005.11401",
          ],
          [
            "demo-attention", "Attention Is All You Need", 2017, 150000, "Ashish Vaswani",
            "The Transformer architecture relies entirely on attention mechanisms.", "10.48550/arxiv.1706.03762",
          ],
          ["demo-missing", "Demo record with missing metadata", null, null, null, null, null],
          ["demo-dense", "Demo record: dense passage retrieval", 2021, 40, "Demo Author", null, "10.5555/demo.dense"],
          ["demo-reproducibility", "Demo record: reproducibility checklist", 2019, 12, "Demo Author", null, null],
        ] as const
      ).map(([sourceKey, title, year, citationCount, author, abstract, doi], i) => ({
        id: `S${i + 1}`,
        sourceKey,
        title,
        year,
        citationCount,
        authors: author ? [author] : [],
        abstract,
        doi,
        url: null,
        usedForSynthesis: i < 2,
      }));
      const page = (offset ? [demoSources[1], ...demoSources.slice(3)] : demoSources.slice(0, 3)).filter(
        ({ year }) =>
          (!fromYear || (year !== null && year >= fromYear)) && (!toYear || (year !== null && year <= toYear)),
      );
      return {
        data: {
          data: {
            query,
            synthesisAvailable: true,
            filters: { fromYear, toYear },
            offset,
            nextOffset: offset ? null : 3,
            reasoningSteps: [
              "Parsed the query into key concepts and scope.",
              "Searched the seeded literature for high-signal sources.",
              "Cross-referenced papers, notes, and ideas for coverage.",
              "Summarized evidence and flagged gaps.",
            ],
            summary: `Demo deep research on "${query}". The workspace suggests focusing on retrieval, attention, and reproducibility to close the largest evidence gaps.`,
            suggestedKeywords: [
              "retrieval-augmented generation",
              "attention mechanism",
              "reproducible research",
              "human-AI collaboration",
            ],
            timestamp: demoTimestamp,
            outcome: "results",
            // Demo output is simulated and must never read as a real literature lookup.
            provenance: {
              mode: "demo",
              synthesisProvider: null,
              retrievalProvider: "demo",
              retrievedAt: demoTimestamp,
            },
            claims: [
              {
                text: "Retrieval-augmented methods pair parametric and non-parametric memory.",
                sourceIds: ["S1"],
                supported: true,
              },
              {
                text: "Attention-based architectures underpin most current approaches.",
                sourceIds: ["S2"],
                supported: true,
              },
            ],
            papers: page,
          },
        },
        error: null,
      };
    }

    return { data: { ok: true, demo: true }, error: null };
  },
};

// Local echo stub (NOT Supabase Realtime): subscriptions fire synchronously
// from in-memory mutations in this document only. Handlers must stay
// idempotent — the live path also guards against Realtime re-inserts, so demo
// events are delivered as echo and may duplicate vs Supabase Realtime if both
// ever fire for the same mutation.
const demoRealtime = {
  channel(name: string): DemoChannel {
    return {
      on(type: string, config: { event?: string; table: string; filter?: string }, callback: ChannelSubscription["callback"]) {
        if (type === "postgres_changes") {
          const { event = "*", table, filter } = config;
          channelSubscriptions.push({ channel: this, event, table, filter, callback });
        }
        return this;
      },
      subscribe(callback?: (status: string) => void) {
        console.debug(
          `[demo] realtime echo subscribed: ${name} (local echo, not Supabase Realtime)`,
        );
        setTimeout(() => callback?.("SUBSCRIBED"), 0);
        return this;
      },
      unsubscribe() {
        const remaining = channelSubscriptions.filter(
          (subscription) => subscription.channel !== this,
        );
        channelSubscriptions.length = 0;
        channelSubscriptions.push(...remaining);
        return Promise.resolve("ok" as const);
      },
    };
  },
  removeChannel(channel: DemoChannel) {
    return channel.unsubscribe();
  },
};

const RESTORE_ORDER = ["topics", "notes", "papers", "ideas", "tasks", "research_goals", "topic_quests", "topic_notes", "topic_papers", "topic_ideas"] as const;
const LINK_PARENTS: Record<string, [string, string, string][]> = {
  topic_quests: [["topic_id", "topics", "topic_quests"]],
  topic_notes: [["topic_id", "topics", "topic_notes"], ["note_id", "notes", "topic_notes"]],
  topic_papers: [["topic_id", "topics", "topic_papers"], ["paper_id", "papers", "topic_papers"]],
  topic_ideas: [["topic_id", "topics", "topic_ideas"], ["idea_id", "ideas", "topic_ideas"]],
};
const UNIQUE_PAIRS: Record<string, [string, string]> = {
  topic_notes: ["topic_id", "note_id"], topic_papers: ["topic_id", "paper_id"], topic_ideas: ["topic_id", "idea_id"],
};

function assertDemoRestoreRow(table: string, row: Row | null): asserts row is Row {
  if (!row || typeof row !== "object" || typeof row.id !== "string" || row.user_id !== DEMO_USER_ID) {
    throw Object.assign(new Error(`Collection ${table} has a row without an ID or for another account`), { code: "22023" });
  }
  for (const [column, parent] of LINK_PARENTS[table] ?? []) {
    const owned = (tables[parent] ?? []).some((candidate) => candidate.id === row[column] && candidate.user_id === DEMO_USER_ID);
    if (!owned) throw Object.assign(new Error(`${table}.${column} references a missing row`), { code: "23503" });
  }
}

/** Demo twin of public.restore_workspace_backup: all collections or none. */
function restoreDemoWorkspaceBackup(payload: unknown) {
  const failure = (message: string, code = "22023") => ({ data: null, error: { code, message } });
  const input = payload as Record<string, unknown> | null;
  if (!input || typeof input !== "object") return failure("A workspace backup must be an object of collections");
  const before = Object.fromEntries(Object.keys(tables).map((table) => [table, tables[table]!.map((row) => ({ ...row }))]));
  let imported = 0;
  let skipped = 0;
  let notRestored = 0;
  const added: { table: string; row: Row }[] = [];
  const perTable: Record<string, { imported: number; skipped: number; notRestored: number }> = {};
  try {
    for (const table of RESTORE_ORDER) {
      const rows = input[table];
      if (rows === undefined || rows === null) continue;
      if (!Array.isArray(rows)) throw Object.assign(new Error(`Collection ${table} must be an array`), { code: "22023" });
      const target = (tables[table] ??= []);
      const start = { imported, skipped, notRestored };
      for (const row of [...rows as Row[]].sort((a, b) => String(a?.id).localeCompare(String(b?.id)))) {
        assertDemoRestoreRow(table, row);
        const pair = UNIQUE_PAIRS[table];
        const exists = target.some((existing) => existing.id === row.id
          || (pair && existing.user_id === row.user_id && existing[pair[0]] === row[pair[0]] && existing[pair[1]] === row[pair[1]]));
        if (exists) {
          // Do not reveal an ID that belongs to another account.
          if (table === "research_goals" && !target.some((existing) => existing.id === row.id && existing.user_id === DEMO_USER_ID)) notRestored++;
          else skipped++;
          continue;
        }
        const stored: Row = { ...(table === "tasks" ? { subtasks: [] } : {}), ...row };
        target.push(stored);
        added.push({ table, row: stored });
        imported++;
      }
      perTable[table] = { imported: imported - start.imported, skipped: skipped - start.skipped, notRestored: notRestored - start.notRestored };
    }
  } catch (caught) {
    for (const table of Object.keys(before)) tables[table] = before[table]!;
    const error = caught as { code?: string; message?: string };
    return failure(error.message ?? "Restore failed", error.code ?? "XX000");
  }
  persistDemoTables();
  for (const { table, row } of added) emitTable(table as TableName, { eventType: "INSERT", new: row });
  return { data: { imported, skipped, notRestored, tables: perTable }, error: null };
}

/** Mirror ON DELETE SET NULL on feed_items.source_id: removed sources' leads stay, unattributed. */
function nullRemovedSourceLinks(removedSources: Row[]) {
  if (!removedSources.length) return;
  const gone = new Set(removedSources.map((row) => row.id));
  (tables.feed_items ?? []).filter((row) => gone.has(row.source_id)).forEach((row) => {
    const previous = { ...row };
    row.source_id = null;
    emitTable("feed_items", { eventType: "UPDATE", new: row, old: previous });
  });
}

/** Demo equivalent of public.promote_feed_item: destination and item status change together or not at all. */
function promoteDemoFeedItem(userId: string, itemId: string, target: string, input: unknown) {
  const failure = (message: string) => ({ data: null, error: { code: "22023", message } });
  const table = ({ paper: "papers", task: "tasks", note: "notes" } as Record<string, TableName>)[target];
  if (!table) return failure("Unknown promotion target");
  if (!input || typeof input !== "object" || Array.isArray(input)) return failure("The destination row must be an object");
  const item = (tables.feed_items ?? []).find((row) => row.id === itemId && row.user_id === userId);
  if (!item) return { data: { outcome: "not_found" }, error: null };
  if (item.status === "promoted") return { data: { outcome: "already_promoted" }, error: null };
  const fields: Row = { ...(input as Row) };
  delete fields.id;
  if (typeof fields.title !== "string" || !fields.title) return failure('null value in column "title" violates not-null constraint');
  const now = new Date().toISOString();
  const entity: Row = { ...fields, id: crypto.randomUUID(), user_id: userId, created_at: now, updated_at: now };
  const base = item.payload && typeof item.payload === "object" && !Array.isArray(item.payload) ? item.payload : {};
  const promotion = { target, entity_id: entity.id, promoted_at: now };
  const confirmed: Row = { ...item, status: "promoted", payload: { ...base, promotion }, updated_at: now };
  (tables[table] ??= []).push(entity);
  Object.assign(item, confirmed);
  persistDemoTables();
  emitTable(table, { eventType: "INSERT", new: entity });
  emitTable("feed_items", { eventType: "UPDATE", old: {}, new: confirmed });
  return { data: { outcome: "promoted", entity, item: confirmed }, error: null };
}

export const demoSupabase = {
  auth: demoAuth,
  functions: demoFunctions,
  channel: demoRealtime.channel,
  removeChannel: demoRealtime.removeChannel,
  from(tableName: TableName) {
    return new DemoQuery(tableName);
  },
  rpc(functionName: string, args: Record<string, unknown> = {}) {
    syncTablesFromNewerSnapshot();
    const permissionDenied = {
      data: null,
      error: { message: "permission denied", code: "42501" },
    };
    if (functionName === "research_clear_snapshot" || functionName === "research_clear_if_current") {
      if (currentSession?.user.id !== DEMO_USER_ID) return Promise.resolve(permissionDenied);
      if (functionName === "research_clear_snapshot") {
        const rows = demoClearSnapshotRows();
        const fingerprint = crypto.randomUUID().replace(/-/g, "").repeat(2);
        const serialized = JSON.stringify(rows);
        latestClearBackup = { fingerprint, serialized };
        return Promise.resolve({ data: { rows: JSON.parse(serialized), fingerprint }, error: null });
      }
      const attempt = String(args.p_attempt_id ?? "");
      const fingerprint = String(args.p_fingerprint ?? "");
      if (!attempt || !/^[0-9a-f]{64}$/.test(fingerprint)) return Promise.resolve(permissionDenied);
      const earlier = demoClearReceipts.get(attempt);
      if (earlier) return Promise.resolve({ data: earlier === fingerprint ? "replayed" : "stale", error: null });
      if (latestClearBackup?.fingerprint !== fingerprint
        || latestClearBackup.serialized !== JSON.stringify(demoClearSnapshotRows())) {
        return Promise.resolve({ data: "stale", error: null });
      }
      const changes = Object.values(clearBackupTables).flatMap(table => {
        const rows = tables[table] ?? [];
        tables[table] = rows.filter(row => row.user_id !== DEMO_USER_ID);
        return rows.filter(row => row.user_id === DEMO_USER_ID).map(row => ({ table, row }));
      });
      demoClearReceipts.set(attempt, fingerprint);
      // A confirmed fresh clear discards this demo's local queue; a replay never touches new entries.
      clearReadingQueue(DEMO_USER_ID);
      persistDemoTables();
      for (const { table, row } of changes) {
        emitTable(table, { eventType: "DELETE", old: row, new: {} });
      }
      return Promise.resolve({ data: "cleared", error: null });
    }
    if (functionName === "restore_workspace_backup") {
      if (currentSession?.user.id !== DEMO_USER_ID) return Promise.resolve(permissionDenied);
      return Promise.resolve(restoreDemoWorkspaceBackup(args.p_data));
    }
    if (functionName === "promote_feed_item") {
      if (currentSession?.user.id !== DEMO_USER_ID || args.p_user_id !== DEMO_USER_ID) return Promise.resolve(permissionDenied);
      return Promise.resolve(promoteDemoFeedItem(DEMO_USER_ID, String(args.p_item_id), String(args.p_target), args.p_row));
    }
    if (functionName === "global_search") {
      // Demo equivalent of the hardened global_search RPC: search_user_id
      // must equal the demo caller (auth.uid() in live).
      const userId = String(args.search_user_id ?? "");
      const query = String(args.search_query ?? "").trim().toLowerCase();
      const rawLimit = Number(args.limit_count ?? 20);
      const limit = Number.isFinite(rawLimit)
        ? Math.max(Math.trunc(rawLimit), 1)
        : 20;
      if (userId !== DEMO_USER_ID) {
        return Promise.resolve(permissionDenied);
      }
      if (!userId || !query) {
        return Promise.resolve({ data: [], error: null });
      }
      const { phrases, rest, unclosedQuote } = parseSearchQuery(query);
      if (unclosedQuote) return Promise.resolve({ data: [], error: null });
      const terms = rest.split(/\s+/).filter(Boolean);
      const types = Array.isArray(args.p_entity_types)
        ? (args.p_entity_types as unknown[]).map(String)
        : null;
      const taskState = args.p_task_state == null ? null : String(args.p_task_state);
      if (taskState !== null && taskState !== "open" && taskState !== "completed") {
        return Promise.resolve({ data: null, error: { message: "invalid task state", code: "22023" } });
      }
      const topicId = args.p_topic_id ? String(args.p_topic_id) : null;
      const from = args.p_published_from == null ? null : Number(args.p_published_from);
      const to = args.p_published_to == null ? null : Number(args.p_published_to);
      const recent = args.p_sort === "recent";
      const linked = (junction: string, column: string) =>
        new Set((tables[junction] ?? [])
          .filter((link) => link.user_id === userId && link.topic_id === topicId)
          .map((link) => String(link[column])));
      type SearchRow = {
        entity_type: "note" | "paper" | "idea" | "task" | "topic";
        entity_id: string;
        title: string;
        snippet: string;
        rank: number;
        updated_at: string;
        matched_field: "title" | "tag" | "author" | "body";
      };
      const scored: SearchRow[] = [];
      // Fields are [text, weight, label]; titles outweigh tags/authors, which
      // outweigh body text, so a long body cannot beat an exact title.
      type Field = [text: string, weight: number, label: SearchRow["matched_field"]];
      const hits = (norm: string) =>
        phrases.every((phrase) => phrase.test(norm)) && terms.every((term) => norm.includes(term));
      const excerpt = (text: string): string => {
        const flat = normalizePhraseText(text);
        const at = [...terms.map((t) => flat.indexOf(t)), ...phrases.map((r) => r.exec(flat)?.index ?? -1)]
          .filter((i) => i >= 0);
        return text.slice(Math.max(Math.min(...at, flat.length) - 60, 0)).slice(0, 200);
      };
      const consider = (
        entity_type: SearchRow["entity_type"],
        row: Record<string, unknown>,
        title: string,
        body: string,
        fields: Field[],
      ) => {
        const flat = normalizePhraseText(fields.map(([text]) => text).join(" "));
        if (phrases.length) {
          const normalized = fields.map(([text]) => normalizePhraseText(text));
          if (!phrases.every((phrase) => normalized.some((field) => phrase.test(field)))) return;
          if (!terms.every((term) => flat.includes(term))) return;
        }
        let rank = 0;
        for (const [text, weight] of fields) {
          const norm = normalizePhraseText(text);
          for (const term of terms) {
            const count = norm.split(term).length - 1;
            rank += weight * (count / (count + 1));
          }
          for (const phrase of phrases) {
            if (phrase.test(norm)) rank += weight;
          }
        }
        if (rank <= 0) return;
        const matched = fields.find(([text]) => hits(normalizePhraseText(text)))?.[2] ?? "body";
        scored.push({
          entity_type,
          entity_id: String(row.id),
          title,
          snippet: (matched === "body" ? excerpt(body) : body).slice(0, 200),
          rank,
          updated_at: String(row.updated_at ?? ""),
          matched_field: matched,
        });
      };
      const tagText = (value: unknown) =>
        Array.isArray(value) ? (value as unknown[]).map(String).join(" ") : "";
      const paperLinks = topicId ? linked("topic_papers", "paper_id") : null;
      const noteLinks = topicId ? linked("topic_notes", "note_id") : null;
      const ideaLinks = topicId ? linked("topic_ideas", "idea_id") : null;
      const inYears = (row: Row) => {
        if (from === null && to === null) return true;
        const year = /^\d{4}/.exec(String(row.publication_date ?? ""));
        return !!year && Number(year[0]) >= (from ?? 0) && Number(year[0]) <= (to ?? 9999);
      };
      // Tasks and topics have no topic link, so a topic scope excludes them.
      const sources: Array<[SearchRow["entity_type"], string, Set<string> | null]> = [
        ["note", "notes", noteLinks],
        ["paper", "papers", paperLinks],
        ["idea", "ideas", ideaLinks],
        ["task", "tasks", topicId ? new Set() : null],
        ["topic", "topics", topicId ? new Set() : null],
      ];
      for (const [type, table, links] of sources) {
        if (types && !types.includes(type)) continue;
        for (const row of tables[table] ?? []) {
          if (row.user_id !== userId || (links && !links.has(String(row.id)))) continue;
          if (type === "paper" && !inYears(row)) continue;
          if (type === "task" && taskState && (taskState === "completed") !== !!row.completed) continue;
          const title = String(row.title ?? row.name ?? "");
          const body = String(row.markdown_body ?? row.abstract ?? row.description ?? "");
          const extra = type === "note" ? [tagText(row.tags), "tag"] : type === "paper" ? [tagText(row.authors), "author"] : null;
          consider(type, row, title || (type === "note" ? "Untitled" : ""), body, [
            [title, 1, "title"],
            ...(extra ? [[extra[0], 0.4, extra[1]] as Field] : []),
            [body, 0.2, "body"],
          ]);
        }
      }
      // Same final policy as the SQL ORDER BY: optional recency, rank, then a
      // stable type/id tie-break so equal rows never reorder between reads.
      scored.sort((a, b) =>
        (recent ? String(b.updated_at).localeCompare(String(a.updated_at)) : 0) ||
        b.rank - a.rank ||
        String(b.updated_at).localeCompare(String(a.updated_at)) ||
        a.entity_type.localeCompare(b.entity_type) ||
        a.entity_id.localeCompare(b.entity_id));
      return Promise.resolve({ data: scored.slice(0, limit), error: null });
    }
    if (functionName === "save_idea_with_links") {
      if (String(args.p_user_id ?? "") !== DEMO_USER_ID) {
        return Promise.resolve(permissionDenied);
      }
      const ideas = (tables.ideas ??= []);
      const now = new Date().toISOString();
      // Mirror p_details: an absent key keeps the stored value, null clears it.
      const details = (args.p_details ?? {}) as Row;
      const has = (key: string) => Object.prototype.hasOwnProperty.call(details, key);
      const text = (value: unknown) => {
        const trimmed = typeof value === "string" ? value.trim() : "";
        return trimmed ? trimmed : null;
      };
      // Like the live function: null keeps an existing idea's stored links.
      const stored = ideas.find((idea) => idea["id"] === args["p_idea_id"]);
      const noteIds = (args["p_linked_note_ids"] ?? stored?.["linked_note_ids"] ?? []) as string[];
      const paperIds = (args["p_linked_paper_ids"] ?? stored?.["linked_paper_ids"] ?? []) as string[];
      const annotationsFor = (raw: unknown): Row => {
        const linked = new Set([...noteIds, ...paperIds]);
        const next: Row = {};
        for (const [id, value] of Object.entries((raw ?? {}) as Row)) {
          if (!linked.has(id) || !value || typeof value !== "object") continue;
          const entry = value as Row;
          const stance =
            entry.stance === "supports" || entry.stance === "challenges" ? entry.stance : undefined;
          const rationale = text(entry.rationale)?.slice(0, 500) ?? undefined;
          if (stance || rationale) next[id] = { ...(stance ? { stance } : {}), ...(rationale ? { rationale } : {}) };
        }
        return next;
      };
      if (args.p_idea_id) {
        const existing = ideas.find((idea) => idea.id === args.p_idea_id);
        if (existing) {
          if (String(existing.user_id) !== DEMO_USER_ID) {
            return Promise.resolve(permissionDenied);
          }
          const stageHistory = Array.isArray(existing.stage_history)
            ? [...(existing.stage_history as Row[])]
            : [];
          if (existing.stage !== args.p_stage) {
            const reason = text(args.p_stage_reason)?.slice(0, 500);
            stageHistory.push({
              from: existing.stage,
              to: args.p_stage,
              at: now,
              ...(reason ? { reason } : {}),
            });
          }
          const previous = { ...existing };
          Object.assign(existing, {
            title: args.p_title,
            description: args.p_description ?? null,
            stage: args.p_stage,
            linked_note_ids: noteIds,
            linked_paper_ids: paperIds,
            success_criteria: has("success_criteria") ? text(details.success_criteria) : (existing.success_criteria ?? null),
            falsification_criteria: has("falsification_criteria")
              ? text(details.falsification_criteria)
              : (existing.falsification_criteria ?? null),
            next_review_date: has("next_review_date") ? (details.next_review_date || null) : (existing.next_review_date ?? null),
            archived_at: has("archived_at") ? (details.archived_at || null) : (existing.archived_at ?? null),
            evidence_annotations: annotationsFor(has("evidence_annotations") ? details.evidence_annotations : existing.evidence_annotations),
            stage_history: stageHistory.slice(-100),
            updated_at: new Date(Math.max(Date.now(), (Date.parse(String(existing.updated_at)) || 0) + 1)).toISOString(),
          });
          emitTable("ideas", { eventType: "UPDATE", new: existing, old: previous });
          persistDemoTables();
          return Promise.resolve({ data: existing, error: null });
        }
        // Match the live RPC: saving an idea deleted elsewhere is an error,
        // never a silently created replacement (#1515).
        return Promise.resolve({
          data: null,
          error: { code: "P0001", message: `Idea ${String(args.p_idea_id)} not found for user ${DEMO_USER_ID}` },
        });
      }
      const created: Row = {
        id: generateId("idea"),
        user_id: DEMO_USER_ID,
        title: args.p_title,
        description: args.p_description ?? null,
        stage: args.p_stage ?? "Seed",
        linked_note_ids: args.p_linked_note_ids ?? [],
        linked_paper_ids: args.p_linked_paper_ids ?? [],
        success_criteria: text(details.success_criteria),
        falsification_criteria: text(details.falsification_criteria),
        evidence_annotations: annotationsFor(details.evidence_annotations),
        stage_history: [],
        next_review_date: details.next_review_date || null,
        archived_at: details.archived_at || null,
        created_at: now,
        updated_at: now,
      };
      ideas.push(created);
      emitTable("ideas", { eventType: "INSERT", new: created });
      persistDemoTables();
      return Promise.resolve({ data: created, error: null });
    }
    // As PostgREST answers for a function it does not have. An empty success
    // here would hide a feature the demo cannot do.
    return Promise.resolve({
      data: null,
      error: { code: "PGRST202", message: `Could not find the function public.${functionName} in the schema cache` },
    });
  },
};

export const demoSessionUser = {
  id: DEMO_USER_ID,
  email: DEMO_USER_EMAIL,
  user_metadata: { username: DEMO_USERNAME },
};
