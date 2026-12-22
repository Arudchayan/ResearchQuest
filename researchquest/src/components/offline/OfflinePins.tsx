import { useEffect, useState } from "react";
import {
  listPins, PIN_LIMIT, PinLimitError, pinKey, removePin, savePin, subscribePins,
  type Pin, type PinKind, type PinnableRecord,
} from "../../lib/offlinePins";

const BUTTON =
  "min-h-8 rounded-control border border-border-moderate px-3 text-caption font-medium text-text-primary hover:bg-bg-surface focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus";

/** This account's pins as stored on disk, or null while unknown. */
function usePins(userId: string | undefined) {
  const [state, setState] = useState<{ owner: string; pins: Pin[] | null }>();
  useEffect(() => {
    if (!userId) return;
    let current = true;
    const load = () => void listPins(userId).then(
      (pins) => { if (current) setState({ owner: userId, pins }); },
      () => { if (current) setState({ owner: userId, pins: null }); },
    );
    load();
    const unsubscribe = subscribePins(load);
    return () => { current = false; unsubscribe(); };
  }, [userId]);
  return state && state.owner === userId ? state.pins : null;
}

const savedTime = (pin: Pin) => new Date(pin.savedAt).toLocaleString();

export function PinOffline({ kind, record }: { kind: PinKind; record: PinnableRecord }) {
  const userId = record.user_id;
  const key = pinKey(kind, userId, record.id);
  const pin = usePins(userId)?.find((entry) => entry.key === key);
  const [failure, setFailure] = useState({ key: "", message: "" });

  const run = (action: Promise<void>) => {
    setFailure({ key, message: "" });
    action.catch((error: unknown) => setFailure({
      key,
      message: error instanceof PinLimitError
        ? `You can pin ${PIN_LIMIT} records. Remove one in Data & Backup first.`
        : "Couldn't update the offline copy on this device.",
    }));
  };
  const outdated = pin && pin.record.updated_at !== record.updated_at;

  return (
    <div className="flex flex-wrap items-center gap-2 text-caption text-text-secondary">
      {pin && (
        <span role="status">
          {outdated ? "Offline copy is out of date" : "Pinned offline"} · saved {savedTime(pin)}
        </span>
      )}
      {(!pin || outdated) && (
        <button type="button" className={BUTTON} onClick={() => run(savePin(userId, kind, record))}>
          {pin ? "Update offline copy" : "Pin offline"}
        </button>
      )}
      {!pin && <span>Keeps a copy in this browser, even after you sign out.</span>}
      {pin && (
        <button type="button" className={BUTTON} onClick={() => run(removePin(userId, key))}>
          Remove offline copy
        </button>
      )}
      {failure.key === key && failure.message && <span role="alert" className="text-destructive">{failure.message}</span>}
    </div>
  );
}

const body = ({ authors, doi, abstract, markdown_body, description, success_criteria, falsification_criteria }: PinnableRecord) =>
  [authors?.join(", "), doi, abstract, markdown_body, description, success_criteria, falsification_criteria]
    .filter(Boolean)
    .join("\n\n");

/** Read pinned records without the network. */
export function PinnedRecords({ userId }: { userId: string | undefined }) {
  const pins = usePins(userId);
  const [failed, setFailed] = useState(false);
  if (!userId || !pins) return null;

  return (
    <section aria-label="Pinned offline records" className="space-y-2 text-left text-small">
      <h3 className="font-medium text-text-primary">Pinned offline records ({pins.length} of {PIN_LIMIT})</h3>
      <p className="text-text-secondary">
        {pins.length ? "Copies on this device. Later changes are not included. They stay here after you sign out, so remove them on a shared computer." : "Nothing is pinned on this device."}
      </p>
      {pins.map((pin) => (
        <details key={pin.key} className="rounded-control border border-border-subtle bg-bg-base p-3">
          <summary className="cursor-pointer wrap-break-word text-text-primary">
            {pin.record.title || `Untitled ${pin.kind}`} <span className="text-caption text-text-tertiary">{pin.record.archived_at ? "archived " : ""}{pin.kind} · saved {savedTime(pin)}</span>
          </summary>
          <p className="my-2 max-h-64 overflow-y-auto whitespace-pre-wrap wrap-break-word text-text-secondary">{body(pin.record)}</p>
          <button type="button" className={BUTTON} onClick={() => void removePin(userId, pin.key).catch(() => setFailed(true))}>
            Remove offline copy
          </button>
        </details>
      ))}
      {failed && <p role="alert" className="text-destructive">Couldn&apos;t remove that copy. Try again.</p>}
    </section>
  );
}
