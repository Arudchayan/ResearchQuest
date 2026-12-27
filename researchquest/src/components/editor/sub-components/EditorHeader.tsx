import type { DisplaySaveState } from "../hooks/useMarkdownEditor";
import { Button } from "../../ui/button";

interface EditorHeaderProps {
  title: string;
  setTitle: (title: string) => void;
  saveState: DisplaySaveState;
  onSaveNow: () => void;
  /** Next to the list, whose own title is the page's first heading. */
  beside: boolean;
}

const STATUS: Record<DisplaySaveState, { text: string; tone: string; alert?: boolean }> = {
  pending: { text: "Unsaved changes", tone: "text-text-secondary" },
  waiting: { text: "Waiting to save", tone: "text-warning" },
  "too-long": { text: "Too long to save", tone: "text-destructive", alert: true },
  conflict: { text: "Edit conflict", tone: "text-destructive", alert: true },
  saving: { text: "Saving", tone: "text-text-secondary" },
  saved: { text: "Saved", tone: "text-text-tertiary" },
  error: { text: "Couldn’t save", tone: "text-destructive", alert: true },
};

/** The note's title, and whether what you see is stored. */
export function EditorHeader({ title, setTitle, saveState, onSaveNow, beside }: EditorHeaderProps) {
  const { text, tone, alert } = STATUS[saveState];
  return (
    <div className="gutter flex shrink-0 flex-wrap items-center gap-x-3">
      {/* The title is a field, so the page needs a heading of its own. */}
      <h1 className="sr-only" aria-level={beside ? 2 : undefined}>{title || "Untitled"}</h1>
      <input
        type="text"
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        maxLength={255}
        data-view-heading=""
        dir="auto"
        aria-label="Note title"
        placeholder="Title"
        className="min-w-48 flex-1 bg-transparent py-1 font-serif text-record font-semibold text-text-primary placeholder:text-text-tertiary focus-visible:-outline-offset-2"
      />
      <div className="ml-auto flex items-center gap-1">
        <span role={alert ? "alert" : "status"} className={`text-caption ${tone}`}>{text}</span>
        {saveState === "error" && <Button type="button" variant="outline" onClick={onSaveNow}>Retry save</Button>}
        <Button
          type="button"
          variant="ghost"
          onClick={onSaveNow}
          disabled={saveState === "saved" || saveState === "saving" || saveState === "too-long" || saveState === "conflict"}
          title="Save now (Ctrl/⌘+S)"
          aria-keyshortcuts="Control+S Meta+S"
        >
          Save now
        </Button>
      </div>
    </div>
  );
}
