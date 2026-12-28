import type { ConflictChoice } from "../hooks/useNoteSave";
import type { Note } from "../../../types/database";
import { Button } from "../../ui/button";

const NOTICE = "gutter flex shrink-0 flex-wrap items-center gap-2 border-y border-border-subtle bg-bg-elevated py-2 text-small";

interface DraftNoticeProps {
  readonly savedAt: string | null;
  readonly onRestore: () => void;
  readonly onDiscard: () => void;
}

export function DraftNotice({ savedAt, onRestore, onDiscard }: DraftNoticeProps) {
  const when = savedAt && new Date(savedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
  return (
    <div role="status" className={NOTICE}>
      <span className="min-w-0 flex-1">Unsaved edits from {when ?? "an earlier session"} were found for this note.</span>
      <Button type="button" variant="outline" onClick={onRestore}>Restore draft</Button>
      <Button type="button" variant="ghost" onClick={onDiscard}>Discard draft</Button>
    </div>
  );
}

interface ConflictNoticeProps {
  /** The version stored now, to compare with the text in the editor. */
  readonly theirs: Pick<Note, "title" | "markdown_body"> | null;
  readonly onResolve: (choice: ConflictChoice) => void;
}

export function ConflictNotice({ theirs, onResolve }: ConflictNoticeProps) {
  return (
    <div role="alert" className={NOTICE}>
      <span className="min-w-0 basis-full">This note was changed in another tab or device. Your edits are kept here and were not saved.</span>
      <Button type="button" variant="outline" onClick={() => onResolve("remote")}>Use remote</Button>
      <Button type="button" variant="outline" onClick={() => onResolve("local")}>Keep mine</Button>
      <Button type="button" variant="outline" onClick={() => onResolve("copy")}>Copy mine to a new note</Button>
      <details className="w-full">
        <summary className="inline-flex min-h-6 cursor-pointer items-center rounded-control font-semibold pointer-coarse:min-h-11">Show the other version</summary>
        {/* Focusable, so a long note can be scrolled by keyboard. */}
        <div tabIndex={0} role="region" aria-label="The other version" className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap wrap-break-word rounded-control border border-border-subtle bg-bg-surface p-3">
          <p className="font-semibold">{theirs?.title || "Untitled"}</p>
          {theirs?.markdown_body || "This version is empty."}
        </div>
      </details>
    </div>
  );
}
