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
import { beginSave, endSave } from "../lib/rowRevisions";
import { awardXP, notifyGamificationResult } from "../utils/gamification";
import { sortByUpdatedAt } from "../utils/sort";
import { dedupeById } from "../utils/collections";
import { logger } from "../utils/logger";
import { extractFunctionErrorMessage } from "../utils/errors";
import { useAppStore } from "../store/appStore";
import { captureCreateOwnerLifetime, useCreateOwnerEpoch } from "../lib/createOwnerLifetime";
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
  /** The saved row's `updated_at` when the row itself is not returned. */
  revision?: string;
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

export interface CrudErrorToast {
  action?: { label: string; onClick: () => void };
}

/** A primitive that rejects, instead of returning `{ error }`, fails the same way. */
function asFailure(reason: unknown): { data: null; error: CrudError; rejected: true } {
  // No code: a create keeps its id, since the row may still have been stored.
  return { data: null, error: { message: extractFunctionErrorMessage(reason, "Unknown error occurred") }, rejected: true };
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
  T extends { id: string; updated_at: string },
  Input = Partial<T>,
  Extra = undefined,
> {
  userId: string | undefined;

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

  /** Optimistic entity placed in the store; default `{...current, ...payload, updated_at: now}`. */
  buildOptimisticEntity?: (
    current: T,
    payload: Partial<T>,
    updates: Partial<T>,
  ) => T;

  /** Insert/update/delete/restore primitives. Defaults use `tableName` against supabase. */
  tableName: string;
  insert?: (payload: Record<string, unknown>, isCurrent: () => boolean) => Promise<CrudResult<T>>;
  update?: (id: string, payload: Partial<T>) => Promise<CrudResult<T>>;
  delete?: (id: string) => Promise<{ data?: T | null; error: CrudError | null }>;
  restore?: (payload: Record<string, unknown>) => Promise<CrudResult<T>>;

  /** Ordering applied after optimistic writes. Default `sortByUpdatedAt`. */
  sort?: (items: T[]) => T[];

  /** When the update returns the confirmed row, replace the optimistic entity with it. */
  updateReturnsData?: boolean;

  /** "before" (default): auth checked before the optimistic write. "after": write first, revert if unauthenticated. */
  updateGuard?: "before" | "after";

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
  /** Refetch when an update targets an id not present in the store. */
  onSnapshotMissing?: (setError: (message: string | null) => void) => void;

  /** Per-op error feedback; defaults to `Failed to {verb} {label}: {message}` (restore is toast-only). */
  onError?: (
    op: CrudOp,
    error: CrudError | null,
    setError: (message: string | null) => void,
    toastOptions?: CrudErrorToast,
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
    confirmedField: (field: keyof T) => boolean,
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
  update: (id: string, updates: Partial<T>, extra?: Extra) => Promise<boolean>;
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
  T extends { id: string; updated_at: string },
  Input = Partial<T>,
  Extra = undefined,
>(config: EntityCrudConfig<T, Input, Extra>) {
  // Latest-ref keeps operations stable within the same owner lifetime.
  const configRef = useRef(config);
  configRef.current = config;
  const canCreate = useCreateOwnerEpoch(config.userId);
  const observedOwner = useRef(useAppStore.getState().user?.id);
  observedOwner.current = useAppStore.getState().user?.id;

  const [error, setError] = useState<string | null>(null);

  // Per-record mutation ordering (#942, #1051): every update takes the next
  // sequence number for its record and remembers which fields it last wrote.
  // A failed or confirmed response only touches state its own sequence still
  // owns, so a slow older save can neither roll back nor overwrite a newer edit.
  const mutationSeqRef = useRef(
    new Map<string, { latest: number; pending: number; fields: Map<string, {
      confirmed: { seq: number; value: unknown };
      optimistic: Map<number, unknown>;
    }> }>(),
  );

  // Id held for a create whose outcome is unknown (network drop, thrown
  // error), keyed by the payload it belongs to so only an identical retry
  // reuses it.
  const pendingCreateRef = useRef(new Map<string, string>());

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
    (op: CrudOp, crudError: CrudError | null, toastOptions?: CrudErrorToast, extra?: Extra) => {
      const custom = configRef.current.onError;
      if (custom) {
        custom(op, crudError, setError, toastOptions, extra);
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
      toast.error(message, toastOptions);
    },
    [],
  );

  const insertPrimitive = useCallback(
    async (payload: Record<string, unknown>): Promise<CrudResult<T>> => {
      const res = await supabase
        .from(configRef.current.tableName)
        .insert(payload)
        .select()
        .single();
      return { data: res.data ?? null, error: res.error };
    },
    [],
  );

  const updatePrimitive = useCallback(
    async (id: string, payload: Partial<T>): Promise<CrudResult<T>> => {
      const cfg = configRef.current;
      const chain = supabase
        .from(cfg.tableName)
        .update(payload as T)
        .eq("id", id)
        .eq("user_id", cfg.userId);
      if (!cfg.updateReturnsData) {
        // Ask for the affected ids: an update that matched no row (deleted
        // elsewhere, or not this user's) must not report success (#1515).
        // The revision replaces this device's clock on the visible row.
        const res = await chain.select("id,updated_at");
        if (res.error) return { data: null, error: res.error };
        if (!Array.isArray(res.data) || res.data.length === 0) {
          return { data: null, error: missingRowError(cfg.entityLabel) };
        }
        return { data: null, error: null, revision: res.data[0].updated_at };
      }
      const res = await chain.select().single();
      return { data: res.data ?? null, error: res.error };
    },
    [],
  );

  const deletePrimitive = useCallback(
    async (id: string): Promise<{ data?: T | null; error: CrudError | null }> => {
      const cfg = configRef.current;
      const res = await supabase
        .from(cfg.tableName)
        .delete()
        .eq("id", id)
        .eq("user_id", cfg.userId);
      return { error: res.error };
    },
    [],
  );

  const restorePrimitive = useCallback(
    async (payload: Record<string, unknown>): Promise<CrudResult<T>> => {
      const res = await supabase
        .from(configRef.current.tableName)
        .upsert(payload, { onConflict: "id" })
        .select()
        .single();
      return { data: res.data ?? null, error: res.error };
    },
    [],
  );

  const create = useCallback(
    async (input: Input): Promise<T | null> => {
      if (!canCreate()) return null;
      const cfg = configRef.current;
      if (!cfg.userId) {
        guardFail(cfg.createVerb);
        return null;
      }
      const lifetime = captureCreateOwnerLifetime(cfg.userId, observedOwner.current);
      const isCurrent = () => canCreate() && lifetime.isCurrent() && configRef.current.userId === cfg.userId;
      try {
        if (!isCurrent()) return null;
        const prepared = cfg.prepareCreate(input, cfg.userId, fail);
        if (prepared === null) return null;
        const unwrapped = unwrapPrepared(prepared);
        if (unwrapped === null) return null;
        const { warning } = unwrapped;
        let payload = unwrapped.payload;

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
              .from(cfg.tableName)
              .select()
              .eq("id", pending.id)
              .eq("user_id", cfg.userId)
              .maybeSingle()).catch(asFailure);
            if (!isCurrent()) return null;
            if (!existing.error && existing.data) {
              reconciled = { data: existing.data as T, error: null };
            }
          }
        }

        if (!isCurrent()) return null;
        const result =
          reconciled ?? (await (cfg.insert ?? insertPrimitive)(payload, isCurrent).catch(asFailure));
        if (!isCurrent()) return null;
        if (pending && (!result.error || result.error.code)) {
          // Success, or a definite server rejection: nothing to reconcile later.
          // A transport failure carries no code, so its id is kept for the retry.
          if (pendingCreateRef.current.get(pending.key) === pending.id) {
            pendingCreateRef.current.delete(pending.key);
          }
        }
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
        completeOnboardingCreate(cfg.tableName);
        if (cfg.xpCreate) {
          awardXPAndNotify(
            cfg.userId,
            cfg.xpCreate.reward,
            cfg.xpCreate.action,
            cfg.xpCreate.skipXpToast,
          );
        }
        return result.data;
      } finally {
        lifetime.dispose();
      }
    },
    [
      canCreate,
      guardFail,
      fail,
      handleError,
      insertPrimitive,
      setItemsStore,
      applySort,
      currentItems,
    ],
  );

  const update = useCallback(
    async function save(id: string, updates: Partial<T>, extra?: Extra): Promise<boolean> {
      const cfg = configRef.current;
      const itemsBefore = currentItems();
      const current = itemsBefore.find((item) => item.id === id) ?? null;

      if ((cfg.updateGuard ?? "before") !== "after" && !cfg.userId) {
        guardFail("update");
        return false;
      }

      const prepared = cfg.prepareUpdate(current, updates, fail);
      if (prepared === null) return false;
      const unwrapped = unwrapPrepared(prepared);
      if (unwrapped === null) return false;
      const { payload, warning: pendingWarning } = unwrapped;

      const trackers = mutationSeqRef.current;
      const pendingTracker = trackers.get(id);
      const repeated = new Set(Object.keys(updates).filter(key => {
        const field = pendingTracker?.fields.get(key);
        return (payload as Record<string, unknown>)[key] !== undefined && field &&
          [...field.optimistic.keys()].some(seq => seq > field.confirmed.seq);
      }));
      // Matching a pending optimistic value is not a no-op: the earlier
      // request can fail, so an explicitly repeated field needs its own receipt.
      if (
        !repeated.size && isUnchangedUpdate(
          current as unknown as Record<string, unknown> | null,
          payload as unknown as Record<string, unknown>,
        )
      ) {
        if (pendingWarning) toast.warning(pendingWarning);
        return Boolean(cfg.userId);
      }

      const tracker = pendingTracker ?? { latest: 0, pending: 0, fields: new Map() };
      trackers.set(id, tracker);
      const seq = ++tracker.latest;
      tracker.pending += 1;
      beginSave(id);
      const settle = () => {
        tracker.pending -= 1;
        if (tracker.pending === 0 && trackers.get(id) === tracker) trackers.delete(id);
        endSave(id);
      };

      let merged: T | null = null;
      if (cfg.buildOptimisticEntity) {
        if (current) merged = cfg.buildOptimisticEntity(current, payload, updates);
      } else if (current) {
        merged = { ...current, ...payload, updated_at: new Date().toISOString() };
      }

      const before = current as unknown as Record<string, unknown> | null;
      const optimistic = merged as unknown as Record<string, unknown> | null;
      const fields = optimistic && before
        ? Object.keys(optimistic)
          // Two edits can share a millisecond, but each save has its own revision.
          .filter((key) => key === "updated_at" || repeated.has(key) || !Object.is(optimistic[key], before[key]))
        : [];
      for (const key of fields) {
        let field = tracker.fields.get(key);
        if (!field) {
          field = { confirmed: { seq: 0, value: before?.[key] }, optimistic: new Map() };
          tracker.fields.set(key, field);
        }
        field.optimistic.set(seq, optimistic?.[key]);
      }
      // Only pending edits newer than the last confirmed value can own the UI.
      const visible = (field: NonNullable<ReturnType<typeof tracker.fields.get>>) => {
        let newest = field.confirmed;
        for (const [order, value] of field.optimistic) {
          if (order > newest.seq) newest = { seq: order, value };
        }
        return newest.value;
      };
      const reconcile = (succeeded: boolean, confirmed?: T | null, revision?: string) => {
        const fresh = currentItems();
        const target = fresh.find((item) => item.id === id);
        const record = target as unknown as Record<string, unknown> | undefined;
        const response = confirmed as unknown as Record<string, unknown> | null;
        let next = target;
        if (response && tracker.latest === 1 && (!target || target === merged)) {
          // A lone successful write may have additional server-derived fields.
          next = confirmed!;
        }
        for (const key of fields) {
          const field = tracker.fields.get(key)!;
          const previous = visible(field);
          const sent = field.optimistic.get(seq);
          field.optimistic.delete(seq);
          if (succeeded && seq > field.confirmed.seq) {
            field.confirmed = { seq, value: response && Object.prototype.hasOwnProperty.call(response, key)
              ? response[key]
              : key === "updated_at" && revision ? revision : sent };
          }
          const value = visible(field);
          if (next === confirmed || !record || !Object.is(record[key], previous) || Object.is(previous, value)) continue;
          next = { ...next!, [key]: value };
        }
        if (next && next !== target) {
          setItemsStore(applySort(fresh.map((item) => item.id === id ? next! : item)));
          syncSelected(next);
        }
      };

      setItemsStore(
        applySort(
          itemsBefore.map((item) =>
            item.id === id && merged ? merged : item,
          ),
        ),
      );
      if (merged) syncSelected(merged);

      if (cfg.updateGuard === "after" && !cfg.userId) {
        settle();
        setItemsStore(itemsBefore);
        if (current) syncSelected(current);
        return false;
      }

      if (!cfg.userId) {
        settle();
        return false;
      }

      try {
        const result: CrudResult<T> & { rejected?: boolean } =
          await (cfg.update ?? updatePrimitive)(id, payload).catch(asFailure);
        const error = result.error ?? (cfg.updateReturnsData && !result.data ? missingRowError(cfg.entityLabel) : null);
        reconcile(!error, !error && cfg.updateReturnsData ? result.data : null, result.revision);
        if (error) {
          // Offer the same save again, unless the record has changed since it was rolled back.
          const rolledBack = currentItems().find((item) => item.id === id)?.updated_at;
          handleError("update", error, result.rejected ? { action: { label: "Retry", onClick: () => {
            if (currentItems().find((item) => item.id === id)?.updated_at === rolledBack) void save(id, updates, extra);
          } } } : undefined, extra);
          if (!current) cfg.onSnapshotMissing?.(setError);
          return false;
        }
      } finally {
        settle();
      }

      recordBackupChange(cfg.userId);
      cfg.afterUpdateSuccess?.(cfg.userId, payload, current, extra,
        (field) => tracker.fields.get(String(field))?.confirmed.seq === seq);
      // Pending prepare warning fires after the success path, on success only.
      if (pendingWarning) toast.warning(pendingWarning);
      if (cfg.xpUpdate && (cfg.xpUpdateApplies?.(payload) ?? true)) {
        awardXPAndNotify(
          cfg.userId,
          cfg.xpUpdate.reward,
          cfg.xpUpdate.action,
          cfg.xpUpdate.skipXpToast,
        );
      }
      return true;
    },
    [
      currentItems,
      applySort,
      guardFail,
      fail,
      syncSelected,
      handleError,
      updatePrimitive,
      setItemsStore,
    ],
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

      const itemsBefore = currentItems();
      const deleted = itemsBefore.find((item) => item.id === id);
      setItemsStore(itemsBefore.filter((item) => item.id !== id));

      const currentSelected = cfg.selected(useAppStore.getState());
      const clearedSelection = currentSelected?.id === id;
      closeSelection(id, "pending");

      const result = await (cfg.delete ?? deletePrimitive)(id).catch(asFailure);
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
      closeSelection(id, "confirmed");
      const confirmed = "data" in result ? result.data ?? null : deleted ?? null;
      if (confirmed || deleted) recordBackupChange(cfg.userId);
      return { data: confirmed };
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

      const payload = {
        ...entity,
        user_id: cfg.userId,
        // The database stamps the revision; this device's clock may run ahead.
        updated_at: undefined,
      };
      const result = await (cfg.restore ?? restorePrimitive)(payload).catch(asFailure);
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
    update,
    delete: removeAsBoolean,
    deleteWithSnapshot,
    restore,
  };
}
