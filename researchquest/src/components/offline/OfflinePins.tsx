import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  listPins, PIN_LIMIT, PinLimitError, pinKey, removePin, savePin, subscribePins,
  type Pin, type PinKind, type PinnableRecord,
} from "../../lib/offlinePins";
import { Button } from "../ui/button";
import { MenuItem } from "../ui/Menu";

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

/** Whether a record has a copy on this device, and the ways to change that. */
export function useOfflineCopy(kind: PinKind, record: PinnableRecord) {
  const userId = record.user_id;
  const key = pinKey(kind, userId, record.id);
  const pin = usePins(userId)?.find((entry) => entry.key === key);
  const attempt = (action: Promise<void>, done: string) =>
    void action.then(
      () => { toast.success(done); },
      (error: unknown) => {
        toast.error(error instanceof PinLimitError
          ? `You can keep ${PIN_LIMIT} records offline. Remove one in Data and backup first.`
          : "The offline copy on this device could not be changed");
      },
    );
  return {
    pin,
    outdated: Boolean(pin && pin.record.updated_at !== record.updated_at),
    save: () => attempt(savePin(userId, kind, record), "Saved on this device. The copy stays here after you sign out."),
    remove: () => attempt(removePin(userId, key), "Offline copy removed"),
  };
}
export type OfflineCopy = ReturnType<typeof useOfflineCopy>;

/** For the record's facts: when the copy was saved. Nothing when there is none. */
export const offlineNote = ({ pin, outdated }: OfflineCopy) =>
  pin && `Copy saved ${savedTime(pin)}${outdated ? ", before the latest changes" : ""}`;

/** For the record's More menu. */
export function OfflineMenuItems({ copy }: { copy: OfflineCopy }) {
  return (
    <>
      {(!copy.pin || copy.outdated) && (
        <MenuItem onSelect={copy.save}>{copy.pin ? "Update offline copy" : "Keep offline"}</MenuItem>
      )}
      {copy.pin && <MenuItem onSelect={copy.remove}>Remove offline copy</MenuItem>}
    </>
  );
}

/** The same as a line of its own, for a record without a More menu. */
export function PinOffline({ kind, record }: { kind: PinKind; record: PinnableRecord }) {
  const copy = useOfflineCopy(kind, record);
  return (
    <div className="flex flex-wrap items-center gap-2 text-caption text-text-secondary">
      {copy.pin && <span role="status">{offlineNote(copy)}</span>}
      {(!copy.pin || copy.outdated) && (
        <Button type="button" variant="outline" size="sm" onClick={copy.save}>{copy.pin ? "Update offline copy" : "Keep offline"}</Button>
      )}
      {copy.pin && <Button type="button" variant="outline" size="sm" onClick={copy.remove}>Remove offline copy</Button>}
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
          <Button type="button" variant="outline" size="sm" onClick={() => void removePin(userId, pin.key).catch(() => setFailed(true))}>
            Remove offline copy
          </Button>
        </details>
      ))}
      {failed && <p role="alert" className="text-destructive">Couldn&apos;t remove that copy. Try again.</p>}
    </section>
  );
}
