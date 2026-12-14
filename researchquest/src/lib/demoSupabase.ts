import { validTaskSubtasks } from "../utils/taskSubtasks";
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
  DEMO_TABLES_STORAGE_KEY,
  LEGACY_DEMO_STORAGE_KEY,
  DEMO_USERNAME,
  type Row as DemoRow,
} from "./demoData";
import { toast } from "sonner";
import { doisMatch, normalizeDoi } from "../utils/paperUtils";
import { lookupDoiFromCrossref } from "../utils/doiLookup";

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
    config: { table: string; filter?: string },
    callback: ChannelSubscription["callback"],
  ) => DemoChannel;
  subscribe: (callback?: (status: string) => void) => DemoChannel;
  unsubscribe: () => void;
}

type QueryResult = {
  data: unknown;
  error: { message: string; code?: string } | null;
  count: number | null;
};

export { DEMO_TABLES_STORAGE_KEY } from "./demoData";
type Tables = Record<TableName, Row[]>;
type Snapshot = { key: string; raw: string | null };

const tables: Tables = {};

function assignTables(next: Tables): void {
  for (const key of Object.keys(tables)) delete tables[key];
  Object.assign(tables, next);
}

function readDemoSnapshot(): Snapshot | undefined {
  try {
    if (typeof localStorage === "undefined") return undefined;
    const current = localStorage.getItem(DEMO_TABLES_STORAGE_KEY);
    if (current !== null) return { key: DEMO_TABLES_STORAGE_KEY, raw: current };
    return { key: LEGACY_DEMO_STORAGE_KEY, raw: localStorage.getItem(LEGACY_DEMO_STORAGE_KEY) };
  } catch {
    return undefined;
  }
}

function hydrateSnapshot(snapshot: Snapshot | undefined): Tables | null {
  if (!snapshot?.raw) return null;
  try {
    const parsed: unknown = JSON.parse(snapshot.raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const value = parsed as Tables;
    return Array.isArray(value.notes) ? value : null;
  } catch {
    return null;
  }
}

let loadedSnapshot = readDemoSnapshot();
Object.assign(tables, hydrateSnapshot(loadedSnapshot) ?? buildDemoTables());
// Reads of another table must not turn a stale editor into a fresh one.
let observedTables: Tables = structuredClone(tables);

function refreshDemoTables(next = readDemoSnapshot()): void {
  if (!next || (loadedSnapshot?.key === next.key && loadedSnapshot.raw === next.raw)) return;
  assignTables(hydrateSnapshot(next) ?? buildDemoTables());
  loadedSnapshot = next;
}

function persistDemoTables(): boolean {
  try {
    const raw = JSON.stringify(tables);
    localStorage.setItem(DEMO_TABLES_STORAGE_KEY, raw);
    loadedSnapshot = { key: DEMO_TABLES_STORAGE_KEY, raw };
    return true;
  } catch {
    return false;
  }
}

function demoLocks(): LockManager | undefined {
  return typeof navigator === "undefined" ? undefined : navigator.locks;
}

const staleDemoError = {
  code: "DEMO_STALE_WRITE",
  message: "This demo record changed in another tab. Refresh before saving again.",
};
const unsupportedDemoError = {
  code: "DEMO_WRITE_LOCK_UNAVAILABLE",
  message: "This browser cannot safely coordinate demo saves. Open the demo in a browser with Web Locks support.",
};

const demoPersistError = {
  code: "DEMO_PERSIST_FAILED",
  message: "Could not save the demo change to browser storage. Free up space or export your existing data before retrying.",
};

function warnLegacyTabs() {
  toast.warning("Reload other open demo tabs before editing. Tabs running the old version cannot save to this workspace.", {
    id: "demo-legacy-tab",
  });
}

export function watchLegacyDemoWrites(): void {
  if (typeof window === "undefined") return;
  window.addEventListener("storage", (event) => {
    if (event.key === LEGACY_DEMO_STORAGE_KEY && event.newValue !== null &&
        readDemoSnapshot()?.key === DEMO_TABLES_STORAGE_KEY) warnLegacyTabs();
  });
}

type TableChange = Parameters<ChannelSubscription["callback"]>[0];
let queuedTableChanges: [TableName, TableChange][] | undefined;

function writeDemoTables<T extends { error: unknown }>(
  mutate: (before: Tables) => T,
  failure: (error: { code: string; message: string }) => T,
): Promise<T> {
  const refuse = (error: { code: string; message: string }) => {
    toast.error(error.message, { id: error.code });
    return failure(error);
  };
  const write = () => {
    const next = readDemoSnapshot();
    // Another tab explicitly exited/reset the shared demo.
    if (next?.raw === "null" && loadedSnapshot?.raw && loadedSnapshot.raw !== next.raw) {
      return refuse(staleDemoError);
    }
    const previousSnapshot = loadedSnapshot;
    const unrefreshed = { ...tables };
    refreshDemoTables(next);
    const before = structuredClone(tables);
    const changes: [TableName, TableChange][] = [];
    queuedTableChanges = changes;
    let result: T;
    try {
      result = mutate(observedTables);
    } catch (error) {
      assignTables(before);
      throw error;
    } finally {
      queuedTableChanges = undefined;
    }
    if (result.error) {
      assignTables(unrefreshed);
      loadedSnapshot = previousSnapshot;
      if (result.error === staleDemoError) return refuse(staleDemoError);
      return result;
    }
    if (next || loadedSnapshot?.raw) {
      if (!persistDemoTables()) {
        assignTables(before);
        return refuse(demoPersistError);
      }
      if (next?.key === LEGACY_DEMO_STORAGE_KEY && next.raw) warnLegacyTabs();
    } else if (typeof window !== "undefined") {
      toast.warning("Browser storage is unavailable. Demo changes last only until this tab reloads.", {
        id: "demo-temporary-storage",
      });
    }
    for (const [table, change] of changes) emitTable(table, change);
    return result;
  };
  const locks = demoLocks();
  if (locks) return locks.request(DEMO_TABLES_STORAGE_KEY, write).catch((error: unknown) => {
    if (error instanceof DOMException && (error.name === "SecurityError" || error.name === "NotAllowedError")) {
      return refuse(unsupportedDemoError);
    }
    throw error;
  });
  // Without a shared lock, writing localStorage would reintroduce the race.
  if (readDemoSnapshot()) return Promise.resolve(refuse(unsupportedDemoError));
  return Promise.resolve().then(write);
}

function sameDemoRows(a: Row | undefined, b: Row | undefined): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export async function clearPersistedDemoTables(): Promise<void> {
  const clear = () => {
    try {
      if (typeof localStorage === "undefined") return;
      localStorage.removeItem(LEGACY_DEMO_STORAGE_KEY);
      // Keep a v2 tombstone so an old tab cannot resurrect a cleared v1 demo.
      localStorage.setItem(DEMO_TABLES_STORAGE_KEY, "null");
      resetDemoTablesToSeed();
    } catch {
      // Ignore private-mode errors.
    }
  };
  const locks = demoLocks();
  if (locks) await locks.request(DEMO_TABLES_STORAGE_KEY, clear);
  else clear();
}

/** Replace in-memory tables with the first-run seed without touching storage. */
export function resetDemoTablesToSeed(): void {
  loadedSnapshot = readDemoSnapshot();
  assignTables(buildDemoTables());
  observedTables = structuredClone(tables);
}

/** Simulate a document reload: hydrate in-memory tables from localStorage. */
export function reloadDemoTablesFromStorage(): boolean {
  loadedSnapshot = readDemoSnapshot();
  const persisted = hydrateSnapshot(loadedSnapshot);
  assignTables(persisted ?? buildDemoTables());
  observedTables = structuredClone(tables);
  return Boolean(persisted);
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
const channelSubscriptions: Array<ChannelSubscription & { channel: string }> =
  [];

function emitAuth(event: string, session: Session | null) {
  authListeners.forEach((listener) => listener(event, session));
}

function rememberDemoRow(table: TableName, row: Row, deleted = false, fields?: string[]): void {
  if (row.id == null) return;
  const seen = observedTables[table] ??= [];
  const index = seen.findIndex((item) => item.id === row.id);
  if (deleted) {
    if (index >= 0) seen.splice(index, 1);
  } else {
    const observation = fields
      ? { ...seen[index], id: row.id, ...Object.fromEntries(fields.map((key) => [key, row[key]])) }
      : row;
    if (index >= 0) seen[index] = structuredClone(observation);
    else seen.push(structuredClone(observation));
  }
}

function emitTable(table: TableName, payload: TableChange) {
  if (queuedTableChanges) {
    queuedTableChanges.push([table, structuredClone(payload)]);
    return;
  }
  const row = payload.new ?? payload.old;
  if (row) rememberDemoRow(table, row, payload.eventType === "DELETE");
  channelSubscriptions.forEach((subscription) => {
    if (subscription.table !== table) return;
    const filter = subscription.filter ?? "";
    const payloadUserId =
      (payload.new as Row | undefined)?.user_id ??
      (payload.old as Row | undefined)?.user_id;
    const filterUserId = filter.match(/user_id=eq\.([^\s]+)/)?.[1];
    if (filterUserId && payloadUserId && filterUserId !== payloadUserId) {
      return;
    }
    subscription.callback(payload);
  });
}

function compareValues(a: unknown, b: unknown, column: string, table: TableName): number {
  if (a == null && b == null) return 0;
  if (a == null) return -1;
  if (b == null) return 1;
  // Date.parse treats demo library IDs such as note-0050 as dates.
  if (column === "id" && ["notes", "papers", "ideas"].includes(table)) return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
  const aDate = typeof a === "string" ? Date.parse(a) : NaN;
  const bDate = typeof b === "string" ? Date.parse(b) : NaN;
  if (!Number.isNaN(aDate) && !Number.isNaN(bDate)) {
    return aDate - bDate;
  }
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
}

function matchesFilter(
  table: TableName,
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
      return compareValues(actual, filter.value, filter.column, table) > 0;
    case "gte":
      return compareValues(actual, filter.value, filter.column, table) >= 0;
    case "lt":
      return compareValues(actual, filter.value, filter.column, table) < 0;
    case "lte":
      return compareValues(actual, filter.value, filter.column, table) <= 0;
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
    case "is-not-null":
      return actual != null;
    case "not":
      return !matchesFilter(table, row, {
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

function projectRow(row: Row, select: string): Row {
  const parsed = parseSelect(select);
  if (parsed.all && parsed.relationships.length === 0 && parsed.scalarColumns.length === 0) {
    return { ...row };
  }

  const projected: Row = parsed.all ? { ...row } : {};
  for (const column of parsed.scalarColumns) {
    if (column in row) projected[column] = row[column];
  }
  for (const relationship of parsed.relationships) {
    const { table, columns } = relationship;
    if (columns.length === 1 && columns[0] === "count") {
      projected[table] = [{ count: countTopicLinks(table, row) }];
      continue;
    }
    if (table === "topics") {
      const topic = tables.topics.find((item) => item.id === row.topic_id);
      if (topic) {
        const topicProjection: Row = {};
        columns.forEach((column) => {
          if (column in topic) topicProjection[column] = topic[column];
        });
        projected.topics = topicProjection;
      }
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
    if (char === '"' && input[i - 1] !== "\\") {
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
    return trimmed.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, "\\");
  }
  return trimmed;
}

function parseScalarCondition(raw: string): {
  column: string;
  operator: string;
  value: unknown;
} {
  const match = raw.match(
    /^([a-zA-Z0-9_]+)\.(eq|neq|lt|lte|gt|gte|is)\.(.*)$/,
  );
  if (!match) {
    return { column: raw, operator: "eq", value: raw };
  }
  return {
    column: match[1],
    operator: match[2],
    value: parsePostgrestValue(match[3]),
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
  private loadedEditFields: Row | undefined;
  private onConflict: string | null = null;
  private ignoreDuplicates = false;
  private returnSelected = false;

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

  /** Compare the editor's loaded fields under the same lock as the write. */
  expectLoadedEdit(fields: Row): this {
    this.loadedEditFields = fields;
    return this;
  }

  delete(): this {
    this.operation = "delete";
    return this;
  }

  private matchesRow(row: Row): boolean {
    return this.filters.every((filter) => matchesFilter(this.tableName, row, filter)) &&
      this.orClauses.every((clause) =>
        clause.some((group) => group.every((filter) => matchesFilter(this.tableName, row, filter))),
      );
  }

  private filteredRows(): Row[] {
    return (tables[this.tableName] ?? []).filter((row) => this.matchesRow(row));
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
        const compared = compareValues(aValue, bValue, sort.column, this.tableName);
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

  private execute(): QueryResult {
    if (this.operation === "read") {
      const allRows = this.filteredRows();
      const ordered = this.sortedRows(allRows);
      const sliced = this.slicedRows(ordered);
      // Only returned fields update the observation: a projected lookup is
      // not equivalent to reloading the contents of an editor.
      if (!this.headOnly) {
        const projection = parseSelect(this.selectColumns);
        const fields = projection.all ? undefined : projection.scalarColumns;
        sliced.forEach((row) => rememberDemoRow(this.tableName, row, false, fields));
      }
      const count = this.countRequested ? allRows.length : null;
      const data = this.headOnly
        ? []
        : sliced.map((row) => projectRow(row, this.selectColumns));

      if (this.wantSingle || this.wantMaybeSingle) {
        return {
          data: data[0] ?? null,
          error: null,
          count: data.length > 0 ? 1 : 0,
        };
      }
      return { data, error: null, count };
    }

    if (this.operation === "insert" || this.operation === "upsert") {
      if (this.tableName === "tasks" && this.insertRows.some(row =>
        row.subtasks !== undefined && !validTaskSubtasks(row.subtasks))) {
        return { data: null, count: 0, error: { code: "23514", message: "Invalid task checklist" } };
      }
      const tableRows = (tables[this.tableName] ??= []);
      const inserted: Row[] = [];
      const conflictColumns = (this.onConflict ?? "id")
        .split(",")
        .map((column) => column.trim());

      for (const input of this.insertRows) {
        const existing =
          this.operation === "upsert"
            ? tableRows.find((row) =>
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
        const row: Row = {
          ...(this.tableName === "tasks" && !existing ? { subtasks: [] } : {}),
          ...input,
          id: input.id ?? generateId(this.tableName),
          ...(this.tableName === "focus_sessions" ? { completed_at: input.completed_at ?? now } : {}),
          created_at: input.created_at ?? now,
          updated_at: now,
        };

        if (existing) {
          Object.assign(existing, row);
          inserted.push(existing);
          emitTable(this.tableName, {
            eventType: "UPDATE",
            new: existing,
            old: { ...existing },
          });
        } else {
          tableRows.push(row);
          inserted.push(row);
          emitTable(this.tableName, { eventType: "INSERT", new: row });
        }
      }

      const data = this.returnSelected
        ? inserted.map((row) => projectRow(row, this.selectColumns))
        : null;
      return {
        data: this.wantSingle || this.wantMaybeSingle ? data?.[0] ?? null : data,
        error: null,
        count: inserted.length,
      };
    }

    if (this.operation === "update") {
      if (this.tableName === "tasks" && this.updatePatch.subtasks !== undefined &&
        !validTaskSubtasks(this.updatePatch.subtasks)) {
        return { data: null, count: 0, error: { code: "23514", message: "Invalid task checklist" } };
      }
      const matching = this.filteredRows();
      const updated: Row[] = [];
      for (const row of matching) {
        const previous = { ...row };
        const last = typeof row.updated_at === "string" ? Date.parse(row.updated_at) : NaN;
        const now = new Date(this.tableName === "tasks" && Number.isFinite(last)
          ? Math.max(Date.now(), last + 1) : Date.now()).toISOString();
        Object.entries(this.updatePatch).forEach(([column, value]) => {
          if (value !== undefined) row[column] = value;
        });
        row.updated_at = now;
        updated.push(row);
        emitTable(this.tableName, {
          eventType: "UPDATE",
          new: row,
          old: previous,
        });
      }
      const data = this.returnSelected
        ? updated.map((row) => projectRow(row, this.selectColumns))
        : null;
      return {
        data: this.wantSingle || this.wantMaybeSingle ? data?.[0] ?? null : data,
        error: null,
        count: updated.length,
      };
    }

    // delete
    const tableRows = tables[this.tableName] ?? [];
    const matching = this.filteredRows();
    const remaining = tableRows.filter((row) => !matching.includes(row));
    matching.forEach((row) =>
      emitTable(this.tableName, { eventType: "DELETE", old: row }),
    );
    tables[this.tableName] = remaining;
    const data = this.returnSelected
      ? matching.map((row) => projectRow(row, this.selectColumns))
      : null;
    return {
      data: this.wantSingle || this.wantMaybeSingle ? data?.[0] ?? null : data,
      error: null,
      count: matching.length,
    };
  }

  private conflictsWith(before: Row[]): boolean {
    const current = tables[this.tableName] ?? [];
    if (before === current) return false;
    if (this.operation === "update" || this.operation === "delete") {
      const newMatches = this.filteredRows();
      const expected = this.loadedEditFields;
      if (expected) {
        return newMatches.length !== 1 || Object.entries(expected).some(([key, value]) =>
          newMatches[0]?.[key] !== value);
      }
      // A deleted record or changed filter must not turn a stale write into
      // a false success. Updates only conflict on fields they would replace.
      const oldMatches = new Map(before.filter((row) => this.matchesRow(row)).map((row) => [row.id, row]));
      if (newMatches.length !== oldMatches.size) return true;
      const fields = Object.keys(this.updatePatch).filter((key) => this.updatePatch[key] !== undefined);
      return newMatches.some((row) => {
        const old = oldMatches.get(row.id);
        if (!old) return true;
        return this.operation === "delete"
          ? !sameDemoRows(row, old)
          : fields.some((key) => JSON.stringify(row[key]) !== JSON.stringify(old[key]));
      });
    }
    if (this.operation === "upsert" && !this.ignoreDuplicates) {
      const columns = (this.onConflict ?? "id").split(",").map((column) => column.trim());
      return this.insertRows.some((input) => {
        const matches = (row: Row) => columns.every((column) =>
          column in row && column in input && row[column] === input[column]);
        return !sameDemoRows(before.find(matches), current.find(matches));
      });
    }
    return false;
  }

  then<TResult1 = QueryResult, TResult2 = never>(
    onFulfilled?: ((value: QueryResult) => TResult1 | PromiseLike<TResult1>) | null,
    onRejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    const failure = (error: { message: string; code?: string }): QueryResult =>
      ({ data: null, error, count: null });
    const result = this.operation === "read"
      ? Promise.resolve().then(() => {
          refreshDemoTables();
          return this.execute();
        })
      : writeDemoTables((before) => {
          if (this.conflictsWith(before[this.tableName] ?? [])) return failure(staleDemoError);
          return this.execute();
        }, failure);
    return result.then(onFulfilled, onRejected);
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
  async invoke(functionName: string, options?: { body?: unknown }) {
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
        const paper = await lookupDoiFromCrossref(doi);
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
      const isQuery = Boolean(body.query);
      const result = isQuery ? mockPapers.slice(0, Number(body.rows) || 3) : mockPapers[0];
      return { data: { data: result, error: null }, error: null };
    }

    if (functionName === "deep-research") {
      const query = String(body.query ?? "research");
      return {
        data: {
          data: {
            query,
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
            timestamp: new Date().toISOString(),
            papers: [
              {
                title: "Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks",
                year: 2020,
                citationCount: 12000,
                authors: ["Patrick Lewis"],
                abstract:
                  "RAG combines parametric and non-parametric memory for knowledge-intensive tasks.",
              },
              {
                title: "Attention Is All You Need",
                year: 2017,
                citationCount: 150000,
                authors: ["Ashish Vaswani"],
                abstract:
                  "The Transformer architecture relies entirely on attention mechanisms.",
              },
            ],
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
      on(event: string, config: { table: string; filter?: string }, callback: ChannelSubscription["callback"]) {
        if (event === "postgres_changes") {
          channelSubscriptions.push({ channel: name, table: config.table, filter: config.filter, callback });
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
          (subscription) => subscription.channel !== name,
        );
        channelSubscriptions.length = 0;
        channelSubscriptions.push(...remaining);
      },
    };
  },
  removeChannel() {
    return { data: null, error: null };
  },
};

export const demoSupabase = {
  auth: demoAuth,
  functions: demoFunctions,
  channel: demoRealtime.channel,
  removeChannel: demoRealtime.removeChannel,
  from(tableName: TableName) {
    return new DemoQuery(tableName);
  },
  rpc(functionName: string, args: Record<string, unknown>) {
    const permissionDenied = {
      data: null,
      error: { message: "permission denied", code: "42501" },
    };
    if (functionName === "global_search") {
      refreshDemoTables();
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
      const terms = query.split(/\s+/).filter(Boolean);
      const scored: Array<{
        entity_type: "note" | "paper" | "idea" | "task" | "topic";
        entity_id: string;
        title: string;
        snippet: string;
        rank: number;
        updated_at: string;
      }> = [];
      const rankOf = (haystack: string): number =>
        terms.reduce((score, term) => {
          let count = 0;
          let index = haystack.indexOf(term);
          while (index !== -1) {
            count++;
            index = haystack.indexOf(term, index + term.length);
          }
          return score + count;
        }, 0);
      for (const row of tables.notes ?? []) {
        if (row.user_id !== userId) continue;
        const haystack =
          `${String(row.title ?? "")} ${String(row.markdown_body ?? "")}`.toLowerCase();
        const rank = rankOf(haystack);
        if (rank > 0) {
          scored.push({
            entity_type: "note",
            entity_id: String(row.id),
            title: String(row.title ?? "Untitled"),
            snippet: String(row.markdown_body ?? "").slice(0, 200),
            rank,
            updated_at: String(row.updated_at ?? ""),
          });
        }
      }
      for (const row of tables.papers ?? []) {
        if (row.user_id !== userId) continue;
        const authors = Array.isArray(row.authors)
          ? (row.authors as unknown[]).map(String).join(" ")
          : "";
        const haystack =
          `${String(row.title ?? "")} ${String(row.abstract ?? "")} ${authors}`.toLowerCase();
        const rank = rankOf(haystack);
        if (rank > 0) {
          scored.push({
            entity_type: "paper",
            entity_id: String(row.id),
            title: String(row.title ?? ""),
            snippet: String(row.abstract ?? "").slice(0, 200),
            rank,
            updated_at: String(row.updated_at ?? ""),
          });
        }
      }
      for (const row of tables.ideas ?? []) {
        if (row.user_id !== userId) continue;
        const haystack =
          `${String(row.title ?? "")} ${String(row.description ?? "")}`.toLowerCase();
        const rank = rankOf(haystack);
        if (rank > 0) {
          scored.push({
            entity_type: "idea",
            entity_id: String(row.id),
            title: String(row.title ?? ""),
            snippet: String(row.description ?? "").slice(0, 200),
            rank,
            updated_at: String(row.updated_at ?? ""),
          });
        }
      }
      for (const row of tables.tasks ?? []) {
        if (row.user_id !== userId) continue;
        const haystack =
          `${String(row.title ?? "")} ${String(row.description ?? "")}`.toLowerCase();
        const rank = rankOf(haystack);
        if (rank > 0) {
          scored.push({
            entity_type: "task",
            entity_id: String(row.id),
            title: String(row.title ?? ""),
            snippet: String(row.description ?? "").slice(0, 200),
            rank,
            updated_at: String(row.updated_at ?? ""),
          });
        }
      }
      for (const row of tables.topics ?? []) {
        if (row.user_id !== userId) continue;
        const haystack =
          `${String(row.name ?? "")} ${String(row.description ?? "")}`.toLowerCase();
        const rank = rankOf(haystack);
        if (rank > 0) {
          scored.push({
            entity_type: "topic",
            entity_id: String(row.id),
            title: String(row.name ?? ""),
            snippet: String(row.description ?? "").slice(0, 200),
            rank,
            updated_at: String(row.updated_at ?? ""),
          });
        }
      }
      scored.sort((a, b) => b.rank - a.rank || String(b.updated_at).localeCompare(String(a.updated_at)));
      return Promise.resolve({ data: scored.slice(0, limit), error: null });
    }
    if (functionName === "save_idea_with_links") {
      if (String(args.p_user_id ?? "") !== DEMO_USER_ID) {
        return Promise.resolve(permissionDenied);
      }
      return writeDemoTables((before) => {
        const ideas = (tables.ideas ??= []);
        const now = new Date().toISOString();
        if (args.p_idea_id) {
          const existing = ideas.find((idea) => idea.id === args.p_idea_id);
          const original = before.ideas?.find((idea) => idea.id === args.p_idea_id);
          if (!sameDemoRows(existing, original)) return { data: null, error: staleDemoError };
          if (existing) {
            if (String(existing.user_id) !== DEMO_USER_ID) return permissionDenied;
            const previous = { ...existing };
            Object.assign(existing, {
              title: args.p_title,
              description: args.p_description ?? null,
              stage: args.p_stage,
              linked_note_ids: args.p_linked_note_ids ?? [],
              linked_paper_ids: args.p_linked_paper_ids ?? [],
              updated_at: now,
            });
            emitTable("ideas", { eventType: "UPDATE", new: existing, old: previous });
            return { data: existing, error: null };
          }
          // Match the live RPC: saving an idea deleted elsewhere is an error,
          // never a silently created replacement (#1515).
          return {
            data: null,
            error: { code: "P0001", message: `Idea ${String(args.p_idea_id)} not found for user ${DEMO_USER_ID}` },
          };
        }
        const created: Row = {
          id: generateId("idea"),
          user_id: DEMO_USER_ID,
          title: args.p_title,
          description: args.p_description ?? null,
          stage: args.p_stage ?? "Seed",
          linked_note_ids: args.p_linked_note_ids ?? [],
          linked_paper_ids: args.p_linked_paper_ids ?? [],
          created_at: now,
          updated_at: now,
        };
        ideas.push(created);
        emitTable("ideas", { eventType: "INSERT", new: created });
        return { data: created, error: null };
      }, (error) => ({ data: null, error }));
    }
    return Promise.resolve({ data: null, error: null });
  },
};

export const demoSessionUser = {
  id: DEMO_USER_ID,
  email: DEMO_USER_EMAIL,
  user_metadata: { username: DEMO_USERNAME },
};
