import { toast } from "sonner";

import {
  cacheKeyForList,
  clearStaleKeys,
  isDeletedAccount,
  markStaleKeys,
  readListCache,
  writeListCache,
} from "./idbCache";
import { compareNewestLibraryRows, continuationAfterPage, mergeLibraryPage, type LibraryContinuation } from "./libraryContinuation";
import { LIBRARY_PAGE_SIZE, selectLibraryItem, selectLibraryRows, type LibraryResource } from "./libraryQueries";
import { deferUntilSaved, isSaving, isStaleRow } from "./rowRevisions";
import { whenNothingUnsaved } from "./unsavedText";
import { useLibraryPagingStore } from "../store/libraryPagingStore";
import { abortable, checkRows, isValidRow, RowContractError, withDeadline } from "./boundedRead";
import { describeReadFailure } from "./readFailure";
import { hasSnapshot, useShellStore } from "../store/shellStore";

export type LibraryRow = { id: string; updated_at: string; user_id: string };

const REREAD_RETRY_MS = 2_000;

interface LibraryListOptions<T> {
  table: LibraryResource;
  ownerId: string;
  /** False once this owner is replaced; every late result is then discarded. */
  isActive: () => boolean;
  getItems: () => T[];
  setItems: (items: T[]) => void;
  setLoading: (loading: boolean) => void;
  getSelected: () => T | null;
  /** Omit when the open record must not follow remote changes. */
  setSelected?: (item: T | null) => void;
  /** Rows that are all loaded whatever their age; only the others are paged. */
  whole?: { read: () => Promise<T[]>; includes: (row: T) => boolean };
}

/** What changed while one list read was in flight, to replay over its snapshot. */
interface ListRead<T> {
  /** Rows displayed when the read began, with the revision shown. */
  known: Map<string, string>;
  /** Newest realtime copy per row received since then. */
  arrived: Map<string, T>;
  deleted: Set<string>;
  /** Check every displayed row, not only the first page. */
  verify: boolean;
}

interface Snapshot<T> {
  rows: T[];
  next: LibraryContinuation | null;
  /** The open record, when a direct lookup proved it no longer exists. */
  missingId?: string;
}

/** A row that changed between two reads can be in both: keep its newer copy. */
function newestCopies<T extends LibraryRow>(rows: readonly T[]): T[] {
  const newest = new Map<string, T>();
  for (const row of rows) {
    const seen = newest.get(row.id);
    if (!seen || isStaleRow(seen, row)) newest.set(row.id, row);
  }
  return [...newest.values()];
}

/**
 * One account's live copy of a library collection. List reads and realtime
 * events both go through the revision rule in `rowRevisions`, and changes that
 * arrive during a read are applied over its snapshot before it is published.
 */
export function createLibraryList<T extends LibraryRow>({
  table, ownerId, isActive, getItems, setItems, setLoading, getSelected, setSelected, whole,
}: LibraryListOptions<T>) {
  const cacheKey = cacheKeyForList(table, ownerId);
  const { setPage } = useLibraryPagingStore.getState();
  let version = 0;
  let olderPagesLoaded = false;
  // Set by a connection gap until a read has checked every displayed row.
  let unverified = false;
  // Undefined precedes the first successful read. Null means all rows were fetched.
  let cursor: LibraryContinuation | null | undefined;
  let read: ListRead<T> | undefined;
  /** The columns the server returns, learned from the rows it has returned. */
  let columns: string[] | undefined;
  const removed = new Set<string>();
  /** Rows being read again, and whether another change arrived meanwhile. */
  const rereads = new Map<string, boolean>();

  function startRead(verify = false): ListRead<T> {
    read = {
      known: new Map(getItems().map(row => [row.id, row.updated_at])),
      arrived: new Map(),
      deleted: new Set(),
      verify,
    };
    return read;
  }

  async function readPage(after?: LibraryContinuation): Promise<T[]> {
    const { data, error } = await withDeadline((signal) =>
      abortable(selectLibraryRows(table, ownerId, after), signal));
    if (error) throw error;
    return learnColumns(checkRows<T>(table, data ?? []));
  }

  function learnColumns(rows: T[]) {
    if (rows[0]) columns = Object.keys(rows[0]);
    return rows;
  }

  function publishOlder(loading = false, error: string | null = null) {
    setPage(table, cursor || olderPagesLoaded ? { loadOlder, loading, error, done: !cursor } : undefined);
  }

  function insideWindow(row: T) {
    if (whole?.includes(row)) return true;
    return cursor ? compareNewestLibraryRows(row, cursor) <= 0 : cursor === null || !read;
  }

  /**
   * Apply an INSERT or UPDATE event. Realtime leaves out large values that an
   * update did not change, so an event may lack a note's text or an idea's
   * description. Showing it as it is would lose that text on the next save, and
   * filling the gap from the row on screen could pair old text with a new
   * revision. Such an event only says that the row changed: read it again.
   */
  function receiveEvent(event: T, inserted = false) {
    if (columns ? columns.every(column => column in event) : inserted) return receive(event, inserted);
    if (!isActive() || event.user_id !== ownerId || (!inserted && removed.has(event.id))) return;
    if (deferUntilSaved(event.id, () => receiveEvent(event, inserted))) return;
    const shown = getItems().find(item => item.id === event.id);
    // An equal revision is not proof of equal text: a save answers with its new
    // revision only, and another device may have changed the row just before it.
    if (shown && isStaleRow(event, shown)) return;
    void reread(event.id, inserted);
  }

  async function reread(id: string, inserted: boolean) {
    if (rereads.has(id)) {
      rereads.set(id, true);
      return;
    }
    rereads.set(id, false);
    const fetchRow = async () => {
      const { data, error } = await withDeadline((signal) =>
        abortable(selectLibraryItem<T>(table, ownerId, id), signal));
      if (error) throw error;
      if (data) receive(data, inserted);
    };
    try {
      await fetchRow().catch(async () => {
        await new Promise((resolve) => setTimeout(resolve, REREAD_RETRY_MS));
        if (isActive()) await fetchRow();
      });
    } catch {
      // The row on screen keeps its older revision; the next refresh checks it.
      unverified = true;
    }
    const changedAgain = rereads.get(id);
    rereads.delete(id);
    if (changedAgain && isActive()) void reread(id, inserted);
  }

  /** Apply a whole row. */
  function receive(row: T, inserted = false) {
    // Only an INSERT can bring back a deleted row; a late UPDATE cannot.
    if (!isActive() || !isValidRow(table, row) || row.user_id !== ownerId || (!inserted && removed.has(row.id))) return;
    const items = getItems();
    const shown = items.find(item => item.id === row.id);
    const selected = setSelected && getSelected();
    const chosen = selected?.id === row.id ? selected : undefined;
    const isStale = (seen?: T) => seen && isStaleRow(row, seen);
    if (isStale(read?.arrived.get(row.id))) return;
    const waiting = shown && deferUntilSaved(row.id, () => replay(row));
    if (!waiting && (isStale(shown) || isStale(chosen))) return;
    removed.delete(row.id);
    read?.deleted.delete(row.id);
    read?.arrived.set(row.id, row);
    if (waiting) return;
    if (inserted || shown || insideWindow(row)) setItems(mergeLibraryPage([row], items));
    if (chosen) setSelected?.(row);
  }

  function replay(row: T) {
    if (getItems().some(item => item.id === row.id)) receive(row);
  }

  /** The open record is gone. A form over it stays while it holds text that is nowhere else. */
  function closeSelected(id: string) {
    const notice = `deleted-elsewhere:${id}`;
    let waits = false;
    waits = !whenNothingUnsaved(() => {
      if (waits) toast.dismiss(notice);
      if (isActive() && getSelected()?.id === id && !getItems().some(item => item.id === id)) setSelected?.(null);
    });
    if (waits) {
      toast.warning(`This ${table.slice(0, -1)} was deleted in another tab or on another device. Copy what you typed before you close it.`, { id: notice, duration: Infinity });
    }
  }

  /** Apply a DELETE event. */
  function remove(id: string) {
    if (!isActive()) return;
    removed.add(id);
    read?.deleted.add(id);
    read?.arrived.delete(id);
    setItems(getItems().filter(item => item.id !== id));
    if (setSelected && getSelected()?.id === id) closeSelected(id);
  }

  /** Bring fetched rows up to date with everything seen since the read began. */
  function reconcile(rows: readonly T[], { known, arrived, deleted }: ListRead<T>) {
    const visible = new Map(getItems().map(row => [row.id, row]));
    const server: T[] = [];
    const shown: T[] = [];
    for (const row of rows) {
      const local = visible.get(row.id);
      // A local delete can reach the store before its realtime notification.
      if (row.user_id !== ownerId || deleted.has(row.id) || (!local && known.has(row.id))) continue;
      removed.delete(row.id);
      const event = arrived.get(row.id);
      const latest = event && isStaleRow(row, event) ? event : row;
      server.push(latest);
      const keepLocal = local &&
        (deferUntilSaved(row.id, () => replay(latest)) || isStaleRow(latest, local));
      shown.push(keepLocal ? local : latest);
    }
    return { visible, server, shown };
  }

  /** Add the usable rows of a rejected read; what is on screen stays. */
  async function keepUsable(error: unknown, current: ListRead<T>, isCurrent: () => boolean) {
    if (!(error instanceof RowContractError) || await isDeletedAccount(ownerId) || !isCurrent()) return;
    setItems(mergeLibraryPage(reconcile(error.rows as T[], current).shown, getItems()));
  }

  async function loadOlder() {
    const next = cursor;
    if (!isActive() || !next || read) return;
    const request = version;
    const isCurrent = () => isActive() && request === version;
    const current = startRead();
    publishOlder(true);
    try {
      const rows = await readPage(next);
      if (!isCurrent()) return;
      const deleted = await isDeletedAccount(ownerId);
      if (deleted || !isCurrent()) return;
      cursor = continuationAfterPage(rows, LIBRARY_PAGE_SIZE);
      olderPagesLoaded = true;
      setItems(mergeLibraryPage(reconcile(rows, current).shown, getItems()));
      publishOlder();
    } catch (error) {
      await keepUsable(error, current, isCurrent);
      if (isCurrent()) publishOlder(false, `Couldn't load older ${table}.`);
    } finally {
      if (read === current) read = undefined;
    }
  }

  async function restoreCache(current: ListRead<T>, isCurrent: () => boolean) {
    try {
      const cached = await readListCache<T>(cacheKey);
      // Rows already read from the server this session are at least as new.
      if (!cached || !isCurrent() || useShellStore.getState().dataSyncStatus[table]?.checkedAt) return;
      const { shown } = reconcile(cached.data.filter(row => isValidRow(table, row)), current);
      setItems(mergeLibraryPage(shown, getItems()));
      for (const row of shown) {
        if (!current.arrived.has(row.id)) current.known.set(row.id, row.updated_at);
      }
      if (cached.stale) markStaleKeys(cacheKey);
      else clearStaleKeys(cacheKey);
      useShellStore.getState().markDataCached(table);
      // A saved empty list is an answer; saved rows are already on screen.
      if (!cached.data.length) setLoading(false);
    } catch {
      // A bad cached snapshot must not prevent a fresh read.
    }
  }

  async function fetchSnapshot({ verify }: ListRead<T>, isCurrent: () => boolean): Promise<Snapshot<T>> {
    const [first, always] = await Promise.all([readPage(), whole?.read()]);
    let rows = always ? newestCopies(learnColumns(checkRows<T>(table, always)).concat(first)) : first;
    let next = continuationAfterPage(first, LIBRARY_PAGE_SIZE);
    if (!verify) return { rows, next };
    // A row can also have been removed from an older page, so read as many
    // rows again as are displayed, then the open record.
    let unread = getItems().filter(row => !whole?.includes(row)).length - first.length;
    while (isCurrent() && olderPagesLoaded && next && unread > 0) {
      const page = await readPage(next);
      unread -= page.length;
      rows = rows.concat(page);
      next = continuationAfterPage(page, LIBRARY_PAGE_SIZE);
    }
    const openId = getSelected()?.id;
    if (!isCurrent() || !next || !openId || rows.some(row => row.id === openId)) return { rows, next };
    const { data, error } = await withDeadline((signal) =>
      abortable(selectLibraryItem<T>(table, ownerId, openId), signal));
    if (error) throw error;
    return data ? { rows: rows.concat(data), next } : { rows, next, missingId: openId };
  }

  /** Whether a row the snapshot lacks still belongs in the list. */
  function survives(row: T, { next, missingId }: Snapshot<T>, { known, arrived, verify }: ListRead<T>) {
    const { id } = row;
    if (next && !whole?.includes(row) && compareNewestLibraryRows(row, next) > 0) {
      // Below the pages read: absence from them proves nothing.
      return id === getSelected()?.id
        ? id !== missingId
        : !verify && olderPagesLoaded && known.has(id);
    }
    // The snapshot covers this position, so a row nothing has touched is gone.
    return !known.has(id) || arrived.has(id) ||
      (!verify && (isSaving(id) || known.get(id) !== row.updated_at));
  }

  function publish(snapshot: Snapshot<T>, current: ListRead<T>) {
    const { known, arrived } = current;
    const { visible, server, shown } = reconcile(snapshot.rows, current);
    const fetched = new Set(snapshot.rows.map(row => row.id));
    for (const row of new Map([...arrived, ...visible]).values()) {
      if (fetched.has(row.id) || row.user_id !== ownerId || !survives(row, snapshot, current)) continue;
      shown.push(row);
      const event = arrived.get(row.id);
      if (event) server.push(event);
    }
    const items = mergeLibraryPage(shown, []);
    setItems(items);
    const selected = getSelected();
    if (selected) {
      const fresh = items.find(item => item.id === selected.id);
      if (fresh && !isStaleRow(fresh, selected)) setSelected?.(fresh);
      if (setSelected && !fresh && (known.has(selected.id) || selected.id === snapshot.missingId)) closeSelected(selected.id);
    }
    let paged = 0;
    void writeListCache(cacheKey, mergeLibraryPage(server, [])
      .filter(row => whole?.includes(row) || ++paged <= LIBRARY_PAGE_SIZE));
  }

  /**
   * Read the list again. "recover" follows a connection gap: it runs in the
   * background and also checks the older pages and open record on screen.
   */
  async function refresh(mode: "initial" | "retry" | "recover" = "retry") {
    if (!isActive()) return;
    const request = ++version;
    const isCurrent = () => isActive() && request === version;
    if (mode === "recover") {
      unverified = true;
    } else {
      setPage(table);
      // Only a list with nothing to show is loading; otherwise this is a refresh.
      setLoading(!hasSnapshot(useShellStore.getState().dataSyncStatus[table]) && !getItems().length);
    }
    const current = startRead(unverified);
    const { setDataSyncError, beginDataSync, markDataSynced } = useShellStore.getState();
    beginDataSync(table);
    try {
      // Retry keeps the current list, which can have newer realtime changes.
      if (mode === "initial") await restoreCache(current, isCurrent);
      if (!isCurrent()) return;
      const snapshot = await fetchSnapshot(current, isCurrent);
      if (!isCurrent()) return;
      const deleted = await isDeletedAccount(ownerId);
      if (deleted || !isCurrent()) return;
      cursor = snapshot.next;
      unverified = false;
      publish(snapshot, current);
      markDataSynced(table);
      clearStaleKeys(cacheKey);
    } catch (error) {
      await keepUsable(error, current, isCurrent);
      if (isCurrent()) setDataSyncError(table, ...describeReadFailure(table, error));
    } finally {
      if (read === current) read = undefined;
      if (isCurrent()) {
        publishOlder();
        setLoading(false);
      }
    }
  }

  return { refresh, receive: receiveEvent, remove };
}
