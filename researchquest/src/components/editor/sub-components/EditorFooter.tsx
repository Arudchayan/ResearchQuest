import type { ReactNode } from "react";

import { NOTE_BODY_MAX_LENGTH } from "../../../hooks/useNotes";

interface EditorFooterProps {
  wordCount: number;
  readingTime: string;
  characterCount: number;
  /** Topics and linked records, closed until asked for. */
  children?: ReactNode;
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

export function EditorFooter({ wordCount, readingTime, characterCount, children }: EditorFooterProps) {
  const notice = sizeNotice(characterCount);
  return (
    <div className="shrink-0 border-t border-border-subtle text-small">
      {notice && (
        <p role="status" data-testid="note-size-notice" className={`gutter py-1 ${characterCount > NOTE_BODY_MAX_LENGTH ? "text-destructive" : "text-text-secondary"}`}>{notice}</p>
      )}
      <details>
        <summary className="gutter control-size flex cursor-pointer flex-wrap items-center gap-x-3 text-text-secondary hover:text-text-primary">
          <span className="font-semibold">Details</span>
          <span className="text-caption">{wordCount.toLocaleString()} {wordCount === 1 ? "word" : "words"}, {readingTime}</span>
        </summary>
        <div className="gutter flex max-h-[35dvh] flex-col gap-3 overflow-y-auto pb-3">{children}</div>
      </details>
    </div>
  );
}
