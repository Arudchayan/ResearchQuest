import { useId } from "react";
import { ArrowLeft, X } from "lucide-react";

import { NOTE_BODY_MAX_LENGTH, NOTE_TITLE_MAX_LENGTH } from "../../hooks/useNotes";
import { Button } from "../ui/button";
import { IconButton } from "../ui/IconButton";
import { useRecordPane } from "../ui/SplitView";
import { TitleField } from "../ui/TitleField";
import type { NoteComposeDraft } from "./noteCompose";

interface NoteComposerProps {
  readonly draft: NoteComposeDraft;
  readonly isCreating: boolean;
  readonly onChange: (draft: NoteComposeDraft) => void;
  readonly onCreate: () => void;
  readonly onCancel: () => void;
}

/** A note before it exists: the same page, saved only on request. */
export function NoteComposer({ draft, isCreating, onChange, onCreate, onCancel }: NoteComposerProps) {
  const id = useId();
  const { ref, beside, close } = useRecordPane("new-note", onCancel, () => {
    ref.current?.querySelector<HTMLElement>("[data-view-heading]")?.focus();
  });
  const isEmpty = !draft.title.trim() && !draft.body.trim();
  const tooLong = draft.body.length > NOTE_BODY_MAX_LENGTH;
  const nearLimit = draft.body.length >= NOTE_BODY_MAX_LENGTH * 0.9;

  return (
    <section ref={ref} className={beside ? "flex min-w-0 flex-1 flex-col border-l border-border-subtle bg-bg-surface" : "absolute inset-0 flex min-w-0 flex-col bg-bg-surface"}>
      <form
        aria-label="New note draft"
        className="flex h-full min-h-0 flex-col"
        onSubmit={(event) => {
          event.preventDefault();
          if (!isEmpty && !tooLong && !isCreating) onCreate();
        }}
      >
        <div className="gutter flex min-h-13 shrink-0 flex-wrap items-center gap-2 py-1">
          {!beside && (
            <IconButton label="Back to notes" onClick={close} className="-ml-2">
              <ArrowLeft aria-hidden="true" />
            </IconButton>
          )}
          <h1 aria-level={beside ? 2 : undefined} className="text-body font-semibold">New note</h1>
          <Button type="button" variant="ghost" onClick={onCancel} disabled={isCreating} className="ml-auto">Cancel</Button>
          <Button type="submit" disabled={isEmpty || tooLong || isCreating}>Create note</Button>
          {beside && (
            <IconButton label="Close" onClick={close} className="-mr-2">
              <X aria-hidden="true" />
            </IconButton>
          )}
        </div>
        <p className="gutter text-caption text-text-secondary">{draft.origin}. Not saved until you choose Create note.</p>
        <label htmlFor={`${id}-title`} className="sr-only">Title</label>
        <TitleField
          id={`${id}-title`}
          value={draft.title}
          maxLength={NOTE_TITLE_MAX_LENGTH}
          readOnly={isCreating}
          placeholder="Untitled Note"
          onChange={(title) => onChange({ ...draft, title })}
          onEnter={() => document.getElementById(`${id}-body`)?.focus()}
          className="gutter shrink-0 py-2"
        />
        <label htmlFor={`${id}-body`} className="sr-only">Content (Markdown)</label>
        <textarea
          id={`${id}-body`}
          value={draft.body}
          spellCheck={false}
          readOnly={isCreating}
          aria-invalid={tooLong}
          aria-describedby={nearLimit ? `${id}-count` : undefined}
          placeholder="Start writing"
          onChange={(event) => onChange({ ...draft, body: event.target.value })}
          className="gutter min-h-48 flex-1 resize-none bg-transparent py-2 font-mono text-small leading-relaxed placeholder:text-text-tertiary focus-visible:-outline-offset-2"
        />
        {nearLimit && (
          <p id={`${id}-count`} role={tooLong ? "alert" : undefined} className={`gutter py-2 text-caption ${tooLong ? "text-destructive" : "text-text-secondary"}`}>
            {draft.body.length.toLocaleString()} / {NOTE_BODY_MAX_LENGTH.toLocaleString()} characters
            {tooLong ? ". Shorten the text before creating the note." : ""}
          </p>
        )}
      </form>
    </section>
  );
}
