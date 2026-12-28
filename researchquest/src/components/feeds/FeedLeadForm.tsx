import { useState, type FormEvent } from "react";
import { FEED_ITEM_TYPES } from "../../lib/feedFilters";
import {
  validateManualLead,
  type ManualLeadDraft,
} from "../../hooks/useManualFeedLead";
import type { FeedItemType, FeedSource } from "../../types/database";
import { useUnsavedForm } from "../../lib/unsavedText";
import { Button } from "../ui/button";

const TYPE_LABELS: Record<FeedItemType, string> = {
  paper: "Paper",
  job: "Job",
  news: "News",
  custom: "Custom",
};

const FIELD_CLASS =
  "w-full rounded-control border border-border-moderate bg-bg-surface px-3 py-2 text-small text-text-primary placeholder:text-text-tertiary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus";

const EMPTY_DRAFT: ManualLeadDraft = {
  title: "",
  type: "paper",
  url: "",
  sourceId: null,
};

export function FeedLeadForm({
  sources,
  saving,
  onSave,
  onCancel,
}: {
  sources: readonly Pick<FeedSource, "id" | "name">[];
  saving: boolean;
  onSave: (draft: ManualLeadDraft) => Promise<boolean>;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState<ManualLeadDraft>(EMPTY_DRAFT);
  const [problem, setProblem] = useState<string | null>(null);

  const handleSubmit = async (event?: FormEvent) => {
    event?.preventDefault();
    const nextProblem = validateManualLead(
      draft,
      sources.map((source) => source.id),
    );
    setProblem(nextProblem);
    if (nextProblem) return;
    if (await onSave(draft)) setDraft(EMPTY_DRAFT);
  };
  useUnsavedForm(draft.title.trim() || draft.url.trim() ? { label: `lead “${draft.title.trim() || draft.url}”`, save: handleSubmit } : null);

  return (
    <form
      aria-label="Add a lead manually"
      onSubmit={(event) => void handleSubmit(event)}
      className="space-y-3 rounded-control border border-border-subtle p-4 sm:p-5"
    >
      <p className="text-caption text-text-secondary">
        Capture a lead yourself — no API key needed. It joins the inbox as
        New and is triaged like any other lead.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-caption font-medium text-text-secondary sm:col-span-2">
          Lead title
          <input
            type="text"
            value={draft.title}
            onChange={(event) => setDraft({ ...draft, title: event.target.value })}
            className={FIELD_CLASS}
            placeholder="What should you look into?"
            maxLength={500}
            required
          />
        </label>
        <label className="space-y-1 text-caption font-medium text-text-secondary">
          Lead type
          <select
            value={draft.type}
            onChange={(event) =>
              setDraft({ ...draft, type: event.target.value as FeedItemType })
            }
            className={FIELD_CLASS}
          >
            {FEED_ITEM_TYPES.map((option) => (
              <option key={option} value={option}>
                {TYPE_LABELS[option]}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-caption font-medium text-text-secondary">
          Source
          <select
            value={draft.sourceId ?? ""}
            onChange={(event) =>
              setDraft({ ...draft, sourceId: event.target.value || null })
            }
            className={FIELD_CLASS}
          >
            <option value="">Unattributed</option>
            {sources.map((source) => (
              <option key={source.id} value={source.id}>
                {source.name}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-caption font-medium text-text-secondary sm:col-span-2">
          Lead URL (optional)
          <input
            type="text"
            inputMode="url"
            value={draft.url}
            onChange={(event) => setDraft({ ...draft, url: event.target.value })}
            className={FIELD_CLASS}
            placeholder="https://…"
            aria-invalid={problem?.includes("URL") ? true : undefined}
            aria-describedby={problem?.includes("URL") ? "feed-lead-form-error" : undefined}
          />
        </label>
      </div>
      {problem && (
        <p id="feed-lead-form-error" role="alert" className="text-small text-destructive">
          {problem}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={saving}>
          {saving ? "Saving…" : "Save lead"}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
