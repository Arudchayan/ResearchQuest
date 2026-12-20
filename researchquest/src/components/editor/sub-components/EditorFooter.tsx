import { AlignLeft, Clock, Sparkles } from "lucide-react";

import { NOTE_BODY_MAX_LENGTH } from "../../../hooks/useNotes";

interface EditorFooterProps {
  wordCount: number;
  readingTime: string;
  characterCount: number;
}

/** Warn once the body is within 10% of the stored-note cap. */
function sizeNotice(characterCount: number): string | null {
  if (characterCount > NOTE_BODY_MAX_LENGTH) {
    return `${(characterCount - NOTE_BODY_MAX_LENGTH).toLocaleString()} characters over the ${NOTE_BODY_MAX_LENGTH.toLocaleString()} character limit. Your draft is kept; shorten it to save.`;
  }
  if (characterCount >= Math.floor(NOTE_BODY_MAX_LENGTH * 0.9)) {
    return `${(NOTE_BODY_MAX_LENGTH - characterCount).toLocaleString()} of ${NOTE_BODY_MAX_LENGTH.toLocaleString()} characters remaining.`;
  }
  return null;
}

export function EditorFooter({ wordCount, readingTime, characterCount }: EditorFooterProps) {
  const notice = sizeNotice(characterCount);
  return (
    <div className="flex items-center justify-between border-t border-border-subtle bg-bg-surface px-6 py-3 text-caption text-text-tertiary">
      <div className="flex items-center gap-4">
        <div className="flex items-center gap-1.5 rounded-lg border border-border-subtle bg-bg-elevated/70 px-2.5 py-1.5" title="Word count">
          <AlignLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{wordCount} words</span>
        </div>
        <div className="flex items-center gap-1.5 rounded-lg border border-border-subtle bg-bg-elevated/70 px-2.5 py-1.5" title="Estimated reading time">
          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{readingTime}</span>
        </div>
      </div>

      {notice && (
        <div role="status" aria-live="polite" data-testid="note-size-notice" className={`px-3 text-center ${characterCount > NOTE_BODY_MAX_LENGTH ? "font-medium text-destructive" : "text-text-secondary"}`}>{notice}</div>
      )}

      <div className="flex items-center gap-2 hidden sm:flex">
        <Sparkles className="h-3.5 w-3.5 text-accent-strong" aria-hidden="true" />
        <span>Markdown supported. Use Ctrl/Cmd shortcuts.</span>
      </div>
    </div>
  );
}
