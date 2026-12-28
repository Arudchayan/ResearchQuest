/**
 * Generic entity CRUD factory.
 *
 * Encapsulates the common shape of create/update/delete/restore shared by
 * useNotes / usePapers / useIdeas: auth guard, validation (prepare*), optimistic
 * store update, revert-on-error, selected-entity sync, XP award, toasts.
 * Entity-specific bits are supplied through `config` (labels, payload shapes,
 * custom insert/update primitives, sort, XP rewards).
 */
import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";
import { supabase } from "../lib/supabase";
import { sameAccount } from "../lib/accountState";
import { cancelSaves, isFieldPending, resendEdits, saveRow, type Edit, type RowTable, type SaveOutcome, type SettledSave } from "../lib/rowSaves";
import { awardXP, notifyGamificationResult } from "../utils/gamification";
import { sortByUpdatedAt } from "../utils/sort";
import { dedupeById } from "../utils/collections";
import { logger } from "../utils/logger";
import { extractFunctionErrorMessage } from "../utils/errors";
import { useAppStore } from "../store/appStore";
import { recordBackupChange } from "../store/backupStore";
import { completeOnboardingCreate } from "../store/onboardingTipsStore";

export type AppStoreState = ReturnType<typeof useAppStore.getState>;

export interface CrudError {
  message?: string;
  code?: string;
}

export interface CrudResult<T> {
  data: T | null;
  error: CrudError | null;
}

/**
 * Non-fatal warning attached to a prepared payload (e.g. a paper source URL
 * dropped as unsafe). The CRUD op still succeeds; the warning is surfaced as
 * a toast next to the success toast. Never aborts the op.
 */
export interface PreparedWithWarning<P> {
  payload: P;
  warning?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Error for an update that reached no stored row (deleted elsewhere or not owned). */
export function missingRowError(entityLabel: string): CrudError {
  return {
    code: "PGRST116",
    message: `This ${entityLabel.toLowerCase()} no longer exists. It may have been deleted in another tab or device.`,
  };
}

function sameStoredValue(before: unknown, after: unknown): boolean {
  if (before === after) return true;
  if ((before ?? null) === null && (after ?? null) === null) return true;
  if (typeof before !== "object" || typeof after !== "object" || !before || !after) return false;
  try {
    return JSON.stringify(before) === JSON.stringify(after);
  } catch {
    return false;
  }
}

/**
 * True when a prepared update would persist nothing new: every field it sends
 * already holds that value. Fields left `undefined` are not sent. Titles are
 * compared after trimming, since every entity stores trimmed titles. Without a
 * local snapshot nothing can be proven, so the update is sent.
 */
export function isUnchangedUpdate(
  current: Record<string, unknown> | null,
  payload: Record<string, unknown>,
): boolean {
  if (!current) return false;
  return Object.entries(payload).every(([key, value]) => {
    if (value === undefined) return true;
    const before = current[key];
    if (key === "title" && typeof value === "string" && typeof before === "string") {
      return value.trim() === before.trim();
    }
    return sameStoredValue(before, value);
  });
}

/** Matching a value that is still being stored proves nothing: that save can fail. */
function isStoredAlready<T extends { id: string }>(table: string, current: T, payload: Partial<T>): boolean {
  return !Object.keys(payload).some((key) => isFieldPending(table, current.id, key)) &&
    isUnchangedUpdate(current as Record<string, unknown>, payload as Record<string, unknown>);
}

/**
 * Central unwrap for prepared payloads. Pass-through for plain payloads;
 * extracts `{ payload, warning }` wrappers produced by prepare factories.
 * Other entities' factories keep returning plain payloads untouched.
 */
export function unwrapPrepared<P>(
  value: P | PreparedWithWarning<P> | null,
): { payload: P; warning?: string } | null {
  if (value === null || value === undefined) return null;
  if (
    isRecord(value) &&
    "payload" in value &&
    isRecord((value as Record<string, unknown>).payload) &&
    Object.keys(value).every((k) => k === "payload" || k === "warning")
  ) {
    const wrapped = value as unknown as PreparedWithWarning<P>;
    return { payload: wrapped.payload, warning: wrapped.warning };
  }
  return { payload: value as P };
}

export type CrudOp = "create" | "update" | "delete" | "restore";

/** A primitive that rejects, instead of returning `{ error }`, fails the same way. */
function asFailure(reason: unknown): { data: null; error: CrudError } {
  // No code: a create keeps its id, since the row may still have been stored.
  return { data: null, error: { message: extractFunctionErrorMessage(reason, "Unknown error occurred") } };
}

/**
 * Fire-and-forget XP award with gamification notify and a sanitized log on
 * failure. Shared by the factory ops and per-entity conditional awards.
 */
export function awardXPAndNotify(
  userId: string,
  reward: number,
  action: string,
  skipXpToast?: boolean,
): void {
  awardXP(userId, reward, action)
    .then((result) =>
      notifyGamificationResult(
        result,
        skipXpToast ? { skipXpToast: true } : undefined,
      ),
    )
    .catch((error) => logger.error("Failed to award XP", error));
}

export interface EntityCrudConfig<
  T extends { id: string; user_id: string; updated_at: string },
  Input = Partial<T>,
  Extra = undefined,
> {
  userId: string | undefined;

  /** The stored record, and how edits to it are written and shown. */
  table: RowTable<T>;

  /** Zustand selectors for the entity collection and loading flag. */
  items: (state: AppStoreState) => T[];
  setItems: (state: AppStoreState) => (items: T[]) => void;
  loading: (state: AppStoreState) => boolean;
  selected: (state: AppStoreState) => { id: string } | null;
  setSelected: (state: AppStoreState) => (item: T | null) => void;

  entityLabel: string;
  entityPlural: string;
  createVerb: "create" | "add";

  /** Validation + payload cleaning. Return null to abort after firing `fail`. */
  prepareCreate: (
    input: Input,
    userId: string,
    fail: (message: string) => void,
  ) =>
    | Record<string, unknown>
    | PreparedWithWarning<Record<string, unknown>>
    | null;
  prepareUpdate: (
    current: T | null,
    updates: Partial<T>,
    fail: (message: string) => void,
  ) => Partial<T> | PreparedWithWarning<Partial<T>> | null;

  /** Insert/delete primitives. Defaults use `table` against supabase. */
  insert?: (payload: Record<string, unknown>) => Promise<CrudResult<T>>;
  delete?: (id: string) => Promise<CrudResult<T>>;

  /** Ordering applied after optimistic writes. Default `sortByUpdatedAt`. */
  sort?: (items: T[]) => T[];

  /**
   * Assign the new row's id in the browser and keep it across retries of an
   * interrupted create, reconciling that id before inserting again (#1060).
   * Only for entities whose insert primitive accepts an `id` column.
   */
  clientAssignedId?: boolean;

  /**
   * Keep the open entity selected while its delete is pending and clear it
   * only once the delete is confirmed, so a rejected delete never closes it.
   */
  deferSelectionClear?: boolean;
  /** Re-sync the selected entity when a failed delete is reverted. */
  resyncSelectedOnDeleteRevert?: boolean;
  /** Per-op error feedback; defaults to `Failed to {verb} {label}: {message}` (restore is toast-only). */
  onError?: (
    op: CrudOp,
    error: CrudError | null,
    setError: (message: string | null) => void,
    extra?: Extra,
  ) => void;

  /** Insert succeeded but returned no row (ideas RPC). */
  onCreateNullData?: (setError: (message: string | null) => void) => void;

  /** Success-side hooks. */
  afterCreate?: (userId: string, entity: T) => void;
  afterUpdateSuccess?: (
    userId: string,
    payload: Partial<T>,
    snapshot: T | null,
    extra: Extra | undefined,
  ) => void;

  /** Skip the update XP award for payloads this returns false for (e.g. archiving). */
  xpUpdateApplies?: (payload: Partial<T>) => boolean;

  /** Unconditional XP awards for create/update. */
  xpCreate?: { reward: number; action: string; skipXpToast?: boolean };
  xpUpdate?: { reward: number; action: string; skipXpToast?: boolean };
}

export interface EntityCrudReturn<T, Input, Extra> {
  items: T[];
  loading: boolean;
  error: string | null;
  setError: (message: string | null) => void;
  setItems: (items: T[]) => void;
  create: (input: Input) => Promise<T | null>;
  /**
   * Resolves once the edit is stored, refused, or kept for later. `base` holds
   * the values a form opened with, when the record may have changed behind it.
   */
  save: (id: string, updates: Partial<T>, extra?: Extra, base?: Partial<T>) => Promise<SaveOutcome<T>>;
  /** `save` for callers that only ask whether the edit is safe: stored, or kept for later. */
  update: (id: string, updates: Partial<T>, extra?: Extra, base?: Partial<T>) => Promise<boolean>;
  delete: (id: string) => Promise<boolean>;
  deleteWithSnapshot: (id: string) => Promise<T | null>;
  restore: (entity: T) => Promise<T | null>;
}

const opText: Record<Exclude<CrudOp, "restore">, (cfg: { createVerb: string; entityLabel: string }) => string> = {
  create: (cfg) => `Failed to ${cfg.createVerb} ${cfg.entityLabel.toLowerCase()}: `,
  update: (cfg) => `Failed to update ${cfg.entityLabel.toLowerCase()}: `,
  delete: (cfg) => `Failed to delete ${cfg.entityLabel.toLowerCase()}: `,
};

export function useEntityCrud<
  T extends { id: string; user_id: string; updated_at: string },
  Input = Partial<T>,
  Extra = undefined,
>(config: EntityCrudConfig<T, Input, Extra>): EntityCrudReturn<T, Input, Extra> {
  // Latest-ref keeps the ops referentially stable while always reading fresh config.
  const configRef = useRef(config);
  configRef.current = config;

  const [error, setError] = useState<string | null>(null);

  // Id held for a create whose outcome is unknown (network drop, thrown
  // error), keyed by the payload it belongs to so only an identical retry
  // reuses it.
  const pendingCreateRef = useRef(new Map<string, string>());

  // What a delete removed: the stored row, which may hold more than the copy on
  // screen, and any edits it did not have yet. Undo puts both back.
  const removedRef = useRef(new Map<string, { row: T; edits: Edit[] }>());

  const items = useAppStore(config.items);
  const loading = useAppStore(config.loading);
  const setItemsStore = useAppStore(config.setItems);
  const setSelectedStore = useAppStore(config.setSelected);

  const fail = useCallback((message: string) => {
    setError(message);
    toast.error(message);
  }, []);

  const guardFail = useCallback((verb: string) => {
    setError("User not authenticated");
    toast.error(
      `You must be logged in to ${verb} ${configRef.current.entityPlural}`,
    );
  }, []);

  const syncSelected = useCallback(
    (updated: T | null) => {
      if (!updated) return;
      const current = configRef.current.selected(useAppStore.getState());
      if (current?.id === updated.id) {
        setSelectedStore(updated);
      }
    },
    [setSelectedStore],
  );

  const currentItems = useCallback(
    () => configRef.current.items(useAppStore.getState()),
    [],
  );

  const applySort = useCallback((list: T[]) => {
    const sortFn = configRef.current.sort ?? sortByUpdatedAt;
    return sortFn(list);
  }, []);

  const handleError = useCallback(
    (op: CrudOp, crudError: CrudError | null, extra?: Extra) => {
      const custom = configRef.current.onError;
      if (custom) {
        custom(op, crudError, setError, extra);
        return;
      }
      if (op === "restore") {
        toast.error(
          `Failed to restore ${configRef.current.entityLabel.toLowerCase()}: ${crudError?.message || "Unknown error occurred"}`,
        );
        return;
      }
      const message = `${opText[op](configRef.current)}${crudError?.message || "Unknown error occurred"}`;
      setError(message);
      toast.error(message);
    },
    [],
  );

  const insertPrimitive = useCallback(
    async (payload: Record<string, unknown>): Promise<CrudResult<T>> => {
      const res = await supabase
        .from(configRef.current.table.name)
        .insert(payload)
        .select()
        .single();
      return { data: res.data ?? null, error: res.error };
    },
    [],
  );

  const deletePrimitive = useCallback(
    async (id: string): Promise<CrudResult<T>> => {
      const cfg = configRef.current;
      const res = await supabase
        .from(cfg.table.name)
        .delete()
        .eq("id", id)
        .eq("user_id", cfg.userId)
        .select()
        .maybeSingle();
      return { data: res.data ?? null, error: res.error };
    },
    [],
  );

  const restorePrimitive = useCallback(
    async (payload: Record<string, unknown>): Promise<CrudResult<T>> => {
      const { table, entityLabel } = configRef.current;
      const { data, error } = await supabase
        .from(table.name)
        .upsert(payload, { onConflict: "id", ignoreDuplicates: true })
        .select()
        .maybeSingle();
      return { data: data ?? null, error: error ?? (data ? null : {
        message: `This ${entityLabel.toLowerCase()} already exists. Undo did not replace it.`,
      }) };
    },
    [],
  );

  const create = useCallback(
    async (input: Input): Promise<T | null> => {
      const cfg = configRef.current;
      if (!cfg.userId) {
        guardFail(cfg.createVerb);
        return null;
      }
      const prepared = cfg.prepareCreate(input, cfg.userId, fail);
      if (prepared === null) return null;
      const unwrapped = unwrapPrepared(prepared);
      if (unwrapped === null) return null;
      const { warning } = unwrapped;
      let payload = unwrapped.payload;
      const isSameAccount = sameAccount();

      let pending: { key: string; id: string } | null = null;
      let reconciled: CrudResult<T> | null = null;
      if (cfg.clientAssignedId) {
        const key = JSON.stringify(payload);
        const held = pendingCreateRef.current.get(key);
        pending = { key, id: held ?? crypto.randomUUID() };
        pendingCreateRef.current.set(key, pending.id);
        payload = { ...payload, id: pending.id };
        if (held) {
          // The earlier attempt may have committed: adopt that row instead of inserting a second one.
          const existing = await Promise.resolve(supabase
            .from(cfg.table.name)
            .select()
            .eq("id", pending.id)
            .eq("user_id", cfg.userId)
            .maybeSingle()).catch(asFailure);
          if (!existing.error && existing.data) {
            reconciled = { data: existing.data as T, error: null };
          }
        }
      }

      const result =
        reconciled ?? (await (cfg.insert ?? insertPrimitive)(payload).catch(asFailure));
      if (pending && (!result.error || result.error.code)) {
        // Success, or a definite server rejection: nothing to reconcile later.
        // A transport failure carries no code, so its id is kept for the retry.
        if (pendingCreateRef.current.get(pending.key) === pending.id) {
          pendingCreateRef.current.delete(pending.key);
        }
      }
      if (!isSameAccount()) return null;
      if (result.error) {
        handleError("create", result.error);
        return null;
      }
      if (!result.data) {
        cfg.onCreateNullData?.(setError);
        return null;
      }

      toast.success(
        `${cfg.entityLabel} ${cfg.createVerb === "add" ? "added" : "created"} successfully`,
      );
      // Pending prepare warning (e.g. dropped unsafe URL) fires next to the
      // success toast, on success only — never on the error paths above.
      if (warning) toast.warning(warning);
      // Realtime may have inserted this row before the create response resolves.
      setItemsStore(applySort(dedupeById([result.data, ...currentItems()])));

      recordBackupChange(cfg.userId);
      cfg.afterCreate?.(cfg.userId, result.data);
      completeOnboardingCreate(cfg.table.name);
      if (cfg.xpCreate) {
        awardXPAndNotify(
          cfg.userId,
          cfg.xpCreate.reward,
          cfg.xpCreate.action,
          cfg.xpCreate.skipXpToast,
        );
      }
      return result.data;
    },
    [
      guardFail,
      fail,
      handleError,
      insertPrimitive,
      setItemsStore,
      applySort,
      currentItems,
    ],
  );

  const save = useCallback(
    async (id: string, updates: Partial<T>, extra?: Extra, base?: Partial<T>): Promise<SaveOutcome<T>> => {
      const cfg = configRef.current;
      const { userId, table } = cfg;
      if (!userId) {
        guardFail("update");
        return { status: "cancelled" };
      }

      const current = table.read(id) ?? null;
      const prepared = unwrapPrepared(cfg.prepareUpdate(current, updates, fail));
      if (prepared === null) return { status: "failed", error: { message: "The edit is not valid" } };
      const { payload, warning } = prepared;
      if (current && isStoredAlready(table.name, current, payload)) {
        if (warning) toast.warning(warning);
        return { status: "saved", row: current };
      }

      const finish = (outcome: SettledSave<T>) => {
        if (outcome.status === "missing") handleError("update", missingRowError(cfg.entityLabel), extra);
        if (outcome.status === "failed") handleError("update", outcome.error, extra);
        if (outcome.status !== "saved") return;
        recordBackupChange(userId);
        cfg.afterUpdateSuccess?.(userId, payload, current, extra);
        if (warning) toast.warning(warning);
        const { xpUpdate } = cfg;
        if (xpUpdate && cfg.xpUpdateApplies?.(payload) !== false) {
          awardXPAndNotify(userId, xpUpdate.reward, xpUpdate.action, xpUpdate.skipXpToast);
        }
      };
      const outcome = await saveRow(table, { id, userId, changes: payload, base });
      // An edit that had to wait and then failed is kept by the ledger, which says so.
      if (outcome.status === "waiting") void outcome.settled.then((late) => (late.status === "saved" ? finish(late) : undefined));
      else finish(outcome);
      return outcome;
    },
    [guardFail, fail, handleError],
  );

  const update = useCallback(
    async (...args: Parameters<typeof save>) => ["saved", "waiting"].includes((await save(...args)).status),
    [save],
  );

  // Clears the open entity when its delete starts, or, with
  // `deferSelectionClear`, once the delete is confirmed.
  const closeSelection = useCallback(
    (id: string, phase: "pending" | "confirmed") => {
      const cfg = configRef.current;
      if (phase === "pending" && cfg.deferSelectionClear) return;
      if (cfg.selected(useAppStore.getState())?.id === id) setSelectedStore(null);
    },
    [setSelectedStore],
  );

  const remove = useCallback(
    async (id: string): Promise<{ data: T | null } | null> => {
      const cfg = configRef.current;
      if (!cfg.userId) {
        guardFail("delete");
        return null;
      }

      const isSameAccount = sameAccount();
      const itemsBefore = currentItems();
      const deleted = itemsBefore.find((item) => item.id === id);
      setItemsStore(itemsBefore.filter((item) => item.id !== id));

      const currentSelected = cfg.selected(useAppStore.getState());
      const clearedSelection = currentSelected?.id === id;
      closeSelection(id, "pending");

      const result = await (cfg.delete ?? deletePrimitive)(id).catch(asFailure);
      if (!isSameAccount()) return null;
      if (result.error) {
        handleError("delete", result.error);
        if (deleted) {
          // Revert with dedupe: the deleted entity is absent from the fresh
          // list, so dedupeById is order-equivalent to prepend/append while
          // guarding against realtime re-inserts.
          setItemsStore(
            applySort(dedupeById([deleted, ...currentItems()])),
          );
          if (cfg.resyncSelectedOnDeleteRevert) {
            // Put back the selection this delete cleared, but never override a
            // record the user opened while the request was pending (#1079).
            if (clearedSelection && cfg.selected(useAppStore.getState()) === null) {
              setSelectedStore(deleted);
            } else {
              syncSelected(deleted);
            }
          }
        }
        return null;
      }
      const edits = cancelSaves(cfg.table.name, id);
      closeSelection(id, "confirmed");
      const row = result.data ?? deleted ?? null;
      if (row) {
        removedRef.current.set(id, { row, edits });
        recordBackupChange(cfg.userId);
      }
      return { data: row };
    },
    [
      currentItems,
      applySort,
      guardFail,
      handleError,
      deletePrimitive,
      setItemsStore,
      setSelectedStore,
      closeSelection,
      syncSelected,
    ],
  );

  const removeAsBoolean = useCallback(async (id: string) => (await remove(id)) !== null, [remove]);
  const deleteWithSnapshot = useCallback(async (id: string) => (await remove(id))?.data ?? null, [remove]);

  const restore = useCallback(
    async (entity: T): Promise<T | null> => {
      const cfg = configRef.current;
      if (!cfg.userId) {
        guardFail("restore");
        return null;
      }

      const removed = removedRef.current.get(entity.id);
      const payload = {
        ...(removed?.row ?? entity),
        user_id: cfg.userId,
        // The database stamps the revision; this device's clock may run ahead.
        updated_at: undefined,
      };
      const isSameAccount = sameAccount();
      const result = await restorePrimitive(payload).catch(asFailure);
      if (!isSameAccount()) return null;
      if (result.error) {
        handleError("restore", result.error);
        return null;
      }

      const restored = result.data ?? entity;
      const fresh = currentItems();
      setItemsStore(
        applySort([
          restored,
          ...fresh.filter((item) => item.id !== restored.id),
        ]),
      );
      removedRef.current.delete(entity.id);
      if (removed) resendEdits(cfg.table, removed.edits);
      recordBackupChange(cfg.userId);
      toast.success(`${cfg.entityLabel} restored`);
      return restored;
    },
    [
      currentItems,
      applySort,
      guardFail,
      handleError,
      restorePrimitive,
      setItemsStore,
    ],
  );

  return {
    items,
    loading,
    error,
    setError,
    setItems: setItemsStore,
    create,
    save,
    update,
    delete: removeAsBoolean,
    deleteWithSnapshot,
    restore,
  };
}
