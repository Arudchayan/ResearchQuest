import { useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { useNotes } from "../../hooks/useNotes";
import { useOnline } from "../../hooks/useOnline";
import { retrySaves, subscribeSaves, unkeptSaves, unsettledClashes, waitingSaves, type Clash, type StoredRow } from "../../lib/rowSaves";
import type { Fields } from "../../lib/rowMerge";
import { useLibraryStore } from "../../store/libraryStore";
import { useShellStore, type AppView } from "../../store/shellStore";
import { Button } from "../ui/button";
import { ConfirmDialog } from "../ui/ConfirmDialog";

type Unsettled = Clash<StoredRow & Fields>;

const FIELD_NAMES: Record<string, string> = {
  markdown_body: "Text", source_url: "Link", doi: "DOI", project_id: "Project",
};
const fieldName = (key: string) =>
  FIELD_NAMES[key] ?? key.replace(/_/g, " ").replace(/^./, (letter) => letter.toUpperCase());

/** A stored value as text the user can compare: "Buy reagent (done)", not JSON. */
function describe(value: unknown): string {
  if (Array.isArray(value)) return value.map(describe).join("\n") || "Empty";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (value && typeof value === "object") {
    const { done, ...rest } = value as Fields;
    return Object.keys(rest).filter((key) => key !== "id").map((key) => describe(rest[key])).join(": ") +
      (done === true ? " (done)" : "");
  }
  return value === null || value === undefined || value === "" ? "Empty" : String(value);
}

const nameOf = ({ theirs, mine }: Unsettled) =>
  String(theirs?.title || theirs?.name || mine.title || mine.name || "Untitled");

const SUMMARY: Record<Unsettled["reason"], (name: string) => string> = {
  changed: (name) => `“${name}” was also changed on another tab or device, so your version was not saved.`,
  missing: (name) => `“${name}” was deleted on another tab or device while you had unsaved changes.`,
  refused: (name) => `Your changes to “${name}” could not be saved.`,
};

const BAR = "flex flex-wrap items-center justify-center gap-x-3 border-b border-amber-500/30 bg-amber-500/10 px-4 py-1.5 text-center text-xs text-amber-700 dark:text-amber-300";
const BAR_ACTION = "inline-flex min-h-6 items-center rounded-control font-medium underline underline-offset-2 hover:no-underline focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2 max-md:min-h-11";

/**
 * Says what is on screen but not stored, for as long as that is true, and lets
 * the user settle what cannot be stored without them.
 */
export function UnsavedNotice({ currentView }: { readonly currentView: AppView }) {
  const waiting = useSyncExternalStore(subscribeSaves, waitingSaves);
  const clashes = useSyncExternalStore(subscribeSaves, unsettledClashes) as readonly Unsettled[];
  const online = useOnline();
  const openNoteId = useLibraryStore((state) => state.selectedNote?.id);
  const [reviewing, setReviewing] = useState<Unsettled | null>(null);
  const opener = useRef<HTMLButtonElement>(null);
  // The open note's editor asks the same question beside the text itself.
  const [clash, ...rest] = clashes.filter(({ table, id, reason }) =>
    !(currentView === "notes" && table === "notes" && id === openNoteId && reason === "changed"));
  const unkept = useSyncExternalStore(subscribeSaves, unkeptSaves);
  const are = (count: number) => (count === 1 ? "1 change is" : `${count} changes are`);
  const where = unkept > 0
    ? `${are(unkept)} only in this tab, because browser storage is full or blocked. Keep the tab open until`
    : `${are(waiting)} kept on this device and will be`;

  return (
    <>
      <div role="status" aria-live="polite">
        {waiting > 0 && (
          <div className={BAR}>
            <span>{online
              ? `The server is not answering. ${where} ${unkept > 0 ? "this message goes" : "sent again shortly"}.`
              : `You're offline. ${where} ${unkept > 0 ? "you reconnect" : "saved when you reconnect"}.`}</span>
            {online && <button type="button" className={BAR_ACTION} onClick={() => void retrySaves()}>Try now</button>}
          </div>
        )}
        {clash && (
          <div className={BAR}>
            <span>{SUMMARY[clash.reason](nameOf(clash))}{rest.length > 0 && ` ${rest.length} more after this.`}</span>
            <button ref={opener} type="button" className={BAR_ACTION} onClick={() => setReviewing(clash)}>
              {clash.reason === "changed" ? "Choose a version" : "See your changes"}
            </button>
          </div>
        )}
      </div>
      {reviewing && (
        <ReviewDialog
          clash={reviewing}
          onClose={() => setReviewing(null)}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            (opener.current ?? document.getElementById("main-content"))?.focus();
          }}
        />
      )}
    </>
  );
}

function ReviewDialog({ clash, onClose, onCloseAutoFocus }: {
  readonly clash: Unsettled;
  readonly onClose: () => void;
  readonly onCloseAutoFocus: (event: Event) => void;
}) {
  const { createNote } = useNotes(useShellStore((state) => state.user?.id));
  const { reason, theirs, mine, fields, label } = clash;
  const isLostNote = reason === "missing" && clash.table === "notes" && typeof mine.markdown_body === "string";

  const discard = () => {
    clash.discard();
    onClose();
  };
  const confirm = async () => {
    if (reason !== "missing") {
      onClose();
      const { status } = await clash.keepMine();
      if (status === "saved") toast.success(`Your version of this ${label} is saved`);
      return;
    }
    if (isLostNote) {
      const copy = await createNote({ title: String(mine.title || "Untitled"), markdown_body: String(mine.markdown_body) });
      if (copy) discard();
      return;
    }
    try {
      await navigator.clipboard.writeText(fields.map((key) => `${fieldName(key)}: ${describe(mine[key])}`).join("\n\n"));
      toast.success("Your changes are copied");
    } catch {
      toast.error("Could not copy. Select the text and copy it instead.");
    }
  };

  return (
    <ConfirmDialog
      isOpen
      variant="warning"
      title={reason === "changed" ? "Choose a version" : "Your unsaved changes"}
      message={reason === "changed"
        ? `This ${label} was changed here and on another tab or device. Nothing was overwritten.`
        : SUMMARY[reason](nameOf(clash))}
      confirmText={{ changed: "Use mine", refused: "Try again", missing: isLostNote ? "Save as a new note" : "Copy my changes" }[reason]}
      cancelText="Decide later"
      onConfirm={() => void confirm()}
      onClose={onClose}
      onCloseAutoFocus={onCloseAutoFocus}
      supplementalAction={
        <div className="space-y-4">
          <div tabIndex={0} role="region" aria-label="What differs" className="max-h-[45vh] space-y-3 overflow-auto rounded-control border border-border-subtle p-3 text-small focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus">
            {fields.map((key) => (
              <dl key={key} className="space-y-1">
                <dt className="font-medium text-text-primary">{fieldName(key)}, yours</dt>
                <dd className="whitespace-pre-wrap break-words text-text-secondary">{describe(mine[key])}</dd>
                {reason === "changed" && <>
                  <dt className="pt-1 font-medium text-text-primary">{fieldName(key)}, other version</dt>
                  <dd className="whitespace-pre-wrap break-words text-text-secondary">{describe(theirs?.[key])}</dd>
                </>}
              </dl>
            ))}
          </div>
          <Button type="button" variant="outline" className="w-full" onClick={discard}>
            {reason === "changed" ? "Use the other version" : "Discard my changes"}
          </Button>
        </div>
      }
    />
  );
}
