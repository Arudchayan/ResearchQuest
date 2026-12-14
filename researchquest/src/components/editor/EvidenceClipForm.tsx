import { useState } from "react";
import type { Paper } from "../../types/database";
import { evidenceClip, evidenceSource } from "../../utils/evidenceClip";

const field = "w-full rounded-lg border border-border-moderate bg-bg-base p-2 text-small text-text-primary";

export function EvidenceClipForm({ paper, onCancel, onInsert }: {
  paper: Paper;
  onCancel: () => void;
  onInsert: (clip: string) => boolean;
}) {
  const [error, setError] = useState("");
  return (
    <form
      className="max-h-[65dvh] space-y-3 overflow-auto p-4 text-small"
      onKeyDown={(event) => {
        // Keep Enter/arrow keys in the native form rather than the paper search.
        if (event.key !== "Escape") event.stopPropagation();
      }}
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const read = (name: string) => String(form.get(name) ?? "");
        const clip = evidenceClip(paper, {
          excerpt: read("excerpt"), locator: read("locator"), version: read("version"), url: read("url"),
        });
        if (!clip) setError("Enter an excerpt, locator, version, and an HTTP or HTTPS source URL.");
        else if (!onInsert(clip)) setError("This clip does not fit in the note. Shorten the excerpt or open a new note.");
      }}
    >
      <p className="font-semibold">{paper.title}</p>
      <p>Use a version-specific URL when you have one. The suggested link may open a newer version. ResearchQuest saves your excerpt and version label but does not verify the link or archive the source.</p>
      <label className="block">Excerpt
        <textarea autoFocus name="excerpt" required maxLength={8000} rows={3} className={field} />
      </label>
      <label className="block">Locator
        <input name="locator" required maxLength={120} placeholder="Page 4 or Figure 2" className={field} />
      </label>
      <label className="block">Source version
        <input name="version" required maxLength={120} placeholder="e.g. preprint v2 or publication date" className={field} />
      </label>
      <label className="block">Source URL
        <input name="url" type="url" defaultValue={evidenceSource(paper)} required maxLength={2048} className={field} />
      </label>
      {error && <p role="alert">{error}</p>}
      <div className="flex justify-end gap-4">
        <button type="button" onClick={onCancel}>Back to papers</button>
        <button type="submit" className="rounded-lg bg-text-primary px-3 py-2 text-bg-base">Add clip to note</button>
      </div>
    </form>
  );
}
