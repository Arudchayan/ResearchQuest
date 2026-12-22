import { useEffect, useId, useRef } from "react";
import { ArrowLeft, Loader2 } from "lucide-react";
import { NOTE_BODY_MAX_LENGTH, NOTE_TITLE_MAX_LENGTH } from "../../hooks/useNotes";
import { Button } from "../ui/button";
import type { NoteComposeDraft } from "./noteCompose";

interface NoteComposerProps {
  readonly draft: NoteComposeDraft;
  readonly isCreating: boolean;
  readonly onChange: (draft: NoteComposeDraft) => void;
  readonly onCreate: () => void;
  readonly onCancel: () => void;
}

const inputClass =
  "w-full rounded-control border border-border-moderate bg-bg-base px-3 py-2 text-body text-text-primary shadow-sm placeholder:text-text-tertiary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2";

export function NoteComposer({ draft, isCreating, onChange, onCreate, onCancel }: NoteComposerProps) {
  const id = useId();
  const titleRef = useRef<HTMLInputElement>(null);
  const isEmpty = !draft.title.trim() && !draft.body.trim();
  const tooLong = draft.body.length > NOTE_BODY_MAX_LENGTH;
  useEffect(() => titleRef.current?.focus(), []);

  return (
    <form
      aria-label="New note draft"
      className="flex h-full min-h-0 flex-col bg-bg-base"
      onSubmit={(event) => {
        event.preventDefault();
        if (!isEmpty && !tooLong && !isCreating) onCreate();
      }}
    >
      <div className="flex items-center gap-3 border-b border-border-subtle bg-bg-surface px-4 py-3 sm:px-6 sm:py-4">
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-control text-text-secondary transition-colors hover:bg-bg-elevated hover:text-text-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2 lg:hidden"
          aria-label="Back to notes list"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        </button>
        <div className="min-w-0 flex-1">
          <h2 className="font-serif text-subtitle font-semibold text-text-primary">New note</h2>
          <p className="truncate text-caption text-text-tertiary">
            {draft.origin}. Not saved until you choose Create note.
          </p>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4 sm:p-6">
        <div className="space-y-1">
          <label htmlFor={`${id}-title`} className="text-small font-medium text-text-secondary">Title</label>
          <input
            id={`${id}-title`}
            ref={titleRef}
            type="text"
            value={draft.title}
            maxLength={NOTE_TITLE_MAX_LENGTH}
            placeholder="Untitled Note"
            onChange={(event) => onChange({ ...draft, title: event.target.value })}
            className={inputClass}
          />
        </div>
        <div className="flex min-h-48 flex-1 flex-col space-y-1">
          <label htmlFor={`${id}-body`} className="text-small font-medium text-text-secondary">Content (Markdown)</label>
          <textarea
            id={`${id}-body`}
            value={draft.body}
            spellCheck={false}
            aria-invalid={tooLong}
            aria-describedby={`${id}-count`}
            placeholder="Start writing..."
            onChange={(event) => onChange({ ...draft, body: event.target.value })}
            className={`${inputClass} min-h-48 flex-1 resize-none font-mono text-code`}
          />
          <p id={`${id}-count`} className={`text-caption ${tooLong ? "text-destructive" : "text-text-tertiary"}`} role={tooLong ? "alert" : undefined}>
            {draft.body.length.toLocaleString()} / {NOTE_BODY_MAX_LENGTH.toLocaleString()} characters
            {tooLong ? ". Shorten the text before creating the note." : ""}
          </p>
        </div>
      </div>

      <div className="flex items-center justify-end gap-2 border-t border-border-subtle bg-bg-surface px-4 py-3 sm:px-6">
        <Button type="button" variant="outline" onClick={onCancel} disabled={isCreating}>Cancel</Button>
        <Button type="submit" disabled={isEmpty || tooLong || isCreating}>
          {isCreating && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          Create note
        </Button>
      </div>
    </form>
  );
}
