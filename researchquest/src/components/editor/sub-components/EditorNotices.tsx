import type { ConflictChoice } from "../hooks/useEditorActions";

const BUTTON = "inline-flex min-h-11 items-center rounded-control border border-border-moderate px-3 text-caption font-medium text-text-secondary transition-colors hover:bg-bg-elevated hover:text-text-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2 md:min-h-0 md:py-1";

export function DraftNotice({ onRestore, onDiscard }: { readonly onRestore: () => void; readonly onDiscard: () => void }) {
  return (
    <div role="status" className="flex flex-wrap items-center gap-3 border-b border-border-subtle bg-bg-elevated px-4 py-2 text-caption text-text-secondary sm:px-6">
      <span className="min-w-0 flex-1">Unsaved edits from an earlier session were found for this note.</span>
      <button type="button" className={BUTTON} onClick={onRestore}>Restore draft</button>
      <button type="button" className={BUTTON} onClick={onDiscard}>Discard draft</button>
    </div>
  );
}

export function ConflictNotice({ onResolve }: { readonly onResolve: (choice: ConflictChoice) => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 border-b border-border-subtle bg-bg-elevated px-4 py-2 text-caption text-text-secondary sm:px-6">
      <span className="min-w-0 flex-1">This note was changed in another tab or device. Your edits are kept here and were not saved.</span>
      <button type="button" className={BUTTON} onClick={() => onResolve("remote")}>Use remote</button>
      <button type="button" className={BUTTON} onClick={() => onResolve("local")}>Keep mine</button>
      <button type="button" className={BUTTON} onClick={() => onResolve("copy")}>Copy mine to a new note</button>
    </div>
  );
}
