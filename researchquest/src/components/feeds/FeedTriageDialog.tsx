import { useState } from "react";
import type { FeedDismissReason, FeedItem } from "../../types/database";
import type { FeedTriagePatch } from "../../hooks/useFeedItems";
import { DISMISS_REASONS } from "../../lib/feedTriage";
import { isSnoozed } from "../../lib/feedFilters";
import { todayKey } from "../../utils/time";
import { FormDialog } from "../ui/FormDialog";

const controlClass =
  "mt-1 block w-full rounded-lg border border-border-moderate bg-bg-base px-3 py-2 text-small text-text-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus";
const labelClass = "block text-small text-text-secondary";

/** One lead's note, snooze date and dismissal reason, saved together. */
export default function FeedTriageDialog({
  item,
  onSave,
  onClose,
}: {
  item: FeedItem;
  onSave: (patch: FeedTriagePatch) => Promise<boolean>;
  onClose: () => void;
}) {
  const [note, setNote] = useState(item.triage_note ?? "");
  const [until, setUntil] = useState(isSnoozed(item) ? item.snoozed_until ?? "" : "");
  const [reason, setReason] = useState<FeedDismissReason | "">(item.dismiss_reason ?? "");
  const [saving, setSaving] = useState(false);
  const archived = item.status === "archived";
  const open = item.status === "new" || item.status === "triaged";
  const archiving = open && reason !== "";
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);

  const save = async () => {
    const patch: FeedTriagePatch = { triage_note: note.trim() || null };
    if (open) patch.snoozed_until = until || null;
    if (archived || archiving) patch.dismiss_reason = reason || null;
    if (archiving) patch.status = "archived";
    setSaving(true);
    if (await onSave(patch)) onClose();
    else setSaving(false);
  };

  return (
    <FormDialog
      isOpen
      onClose={onClose}
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
      title="Triage details"
      description={item.title}
      submitText={archiving ? "Archive with reason" : "Save"}
      isLoading={saving}
      fitVisibleViewport
    >
      <label className={labelClass}>
        My note
        <textarea
          rows={3}
          maxLength={1000}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          className={controlClass}
        />
      </label>
      {open && (
        <label className={labelClass}>
          Snooze until
          <input
            type="date"
            min={todayKey(tomorrow)}
            value={until}
            onChange={(event) => setUntil(event.target.value)}
            className={controlClass}
          />
          <span className="mt-1 block text-caption">
            Hidden from the inbox until that day. Clear the date to bring it back now.
          </span>
        </label>
      )}
      {(open || archived) && (
        <label className={labelClass}>
          Reason for dismissing
          <select
            value={reason}
            onChange={(event) => setReason(event.target.value as FeedDismissReason | "")}
            className={controlClass}
          >
            <option value="">{open ? "Keep in the inbox" : "No reason"}</option>
            {Object.entries(DISMISS_REASONS).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>
      )}
    </FormDialog>
  );
}
