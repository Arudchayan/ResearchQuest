import { useState } from "react";
import type { Paper } from "../../types/database";
import { evidenceClip, evidenceSource } from "../../utils/evidenceClip";

const field = "w-full rounded-lg border border-border-moderate bg-bg-base p-2 text-small text-text-primary";

export function EvidenceClipForm({ paper, onCancel, onInsert }: {
  paper: Paper;
  onCancel: () => void;
  onInsert: (clip: string) => void;
}) {
  const [invalid, setInvalid] = useState(false);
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
        if (clip) onInsert(clip);
        else setInvalid(true);
      }}
    >
      <p className="font-semibold">{paper.title}</p>
      <p>Use a version-specific source URL when possible. ResearchQuest saves what you enter, not a copy of the source.</p>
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
      {invalid && <p role="alert">Enter an excerpt, locator, version, and an HTTP or HTTPS source URL.</p>}
      <div className="flex justify-end gap-4">
        <button type="button" onClick={onCancel}>Back to papers</button>
        <button type="submit" className="rounded-lg bg-text-primary px-3 py-2 text-bg-base">Add clip to note</button>
      </div>
    </form>
  );
}
