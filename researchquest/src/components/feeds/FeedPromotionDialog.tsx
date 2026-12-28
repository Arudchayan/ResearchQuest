import { useState, type FormEvent } from "react";
import type { FeedPromotionPreview, PromoteOptions } from "../../hooks/useFeedItems";
import type { FeedPromoteTarget } from "../../types/database";
import { isValidUrl } from "../../utils/security";
import { FormDialog } from "../ui/FormDialog";

const TARGET_LABELS: Record<FeedPromoteTarget, string> = {
  paper: "Paper",
  task: "Task",
  note: "Note",
};

const COMMIT_LABELS: Record<FeedPromoteTarget, string> = {
  paper: "Add paper",
  task: "Create task",
  note: "Create note",
};

const FIELD_CLASS =
  "w-full rounded-control border border-border-moderate bg-bg-surface px-3 py-2 text-small text-text-primary placeholder:text-text-tertiary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus";

interface PromotionDraft {
  title: string;
  /** Paper: comma-separated authors. */
  authors: string;
  /** Paper: the original link. */
  url: string;
  /** Task: description. Note: markdown body. */
  body: string;
  priority: "high" | "medium" | "low";
}

function payloadAuthors(payload: Record<string, unknown>) {
  const authors = payload.authors ?? payload.author;
  if (Array.isArray(authors)) {
    return authors.filter((name): name is string => typeof name === "string").join(", ");
  }
  return typeof authors === "string" ? authors : "";
}

function initialDraft({ item, target }: FeedPromotionPreview): PromotionDraft {
  const noteBody = [`# ${item.title}`, "", item.summary ?? "", item.url ? `Source: ${item.url}` : ""]
    .filter((line) => line !== "")
    .join("\n");
  return {
    title: item.title,
    authors: payloadAuthors(item.payload),
    url: item.url ?? "",
    body: target === "note" ? noteBody : item.summary ?? item.url ?? "",
    priority: "medium",
  };
}

function draftProblem(target: FeedPromoteTarget, draft: PromotionDraft): string | null {
  const title = draft.title.trim();
  if (!title) return "Title is required.";
  if (title.length > 500) return "Title must be at most 500 characters.";
  if (target === "paper" && draft.url.trim() && !isValidUrl(draft.url.trim())) {
    return "Source URL must start with http:// or https://.";
  }
  return null;
}

function draftFields(target: FeedPromoteTarget, draft: PromotionDraft): Record<string, unknown> {
  const title = draft.title.trim();
  if (target === "paper") {
    const authors = draft.authors.split(/,|;/).map((name) => name.trim()).filter(Boolean);
    return { title, authors, ...(draft.url.trim() ? { source_url: draft.url.trim() } : {}) };
  }
  if (target === "task") {
    return {
      title,
      priority: draft.priority,
      ...(draft.body.trim() ? { description: draft.body.trim() } : {}),
    };
  }
  return { title, ...(draft.body.trim() ? { markdown_body: draft.body } : {}) };
}

function ReuseChoice({
  preview,
  reuse,
  onChange,
}: {
  preview: FeedPromotionPreview;
  reuse: boolean;
  onChange: (reuse: boolean) => void;
}) {
  const { reusable, target } = preview;
  if (!reusable) return null;
  const label = TARGET_LABELS[target];
  return (
    <fieldset className="space-y-2 rounded-control border border-border-subtle bg-bg-elevated p-3">
      <legend className="px-1 text-caption font-medium text-text-secondary">
        {reusable.reason === "previous"
          ? `You promoted this lead before and the ${label.toLowerCase()} is still there.`
          : "A matching paper is already in your library."}
      </legend>
      <label className="flex items-start gap-2 text-small text-text-primary">
        <input
          type="radio"
          name="feed-promotion-destination"
          checked={reuse}
          onChange={() => onChange(true)}
          className="mt-1"
        />
        <span>
          Reuse existing {label}: <strong>{reusable.title}</strong>
        </span>
      </label>
      <label className="flex items-start gap-2 text-small text-text-primary">
        <input
          type="radio"
          name="feed-promotion-destination"
          checked={!reuse}
          onChange={() => onChange(false)}
          className="mt-1"
        />
        <span>Create another {label}</span>
      </label>
    </fieldset>
  );
}

function PromotionFields({
  target,
  draft,
  onChange,
}: {
  target: FeedPromoteTarget;
  draft: PromotionDraft;
  onChange: (patch: Partial<PromotionDraft>) => void;
}) {
  return (
    <>
      <label className="block space-y-1 text-caption font-medium text-text-secondary">
        {TARGET_LABELS[target]} title
        <input
          type="text"
          value={draft.title}
          onChange={(event) => onChange({ title: event.target.value })}
          className={FIELD_CLASS}
          maxLength={500}
        />
      </label>
      {target === "paper" && (
        <>
          <label className="block space-y-1 text-caption font-medium text-text-secondary">
            Authors (comma separated)
            <input
              type="text"
              value={draft.authors}
              onChange={(event) => onChange({ authors: event.target.value })}
              className={FIELD_CLASS}
            />
          </label>
          <label className="block space-y-1 text-caption font-medium text-text-secondary">
            Source URL
            <input
              type="text"
              inputMode="url"
              value={draft.url}
              onChange={(event) => onChange({ url: event.target.value })}
              className={FIELD_CLASS}
            />
          </label>
        </>
      )}
      {target === "task" && (
        <label className="block space-y-1 text-caption font-medium text-text-secondary">
          Priority
          <select
            value={draft.priority}
            onChange={(event) =>
              onChange({ priority: event.target.value as PromotionDraft["priority"] })
            }
            className={FIELD_CLASS}
          >
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
        </label>
      )}
      {target !== "paper" && (
        <label className="block space-y-1 text-caption font-medium text-text-secondary">
          {target === "task" ? "Description" : "Note body (Markdown)"}
          <textarea
            value={draft.body}
            onChange={(event) => onChange({ body: event.target.value })}
            rows={target === "note" ? 6 : 3}
            className={FIELD_CLASS}
          />
        </label>
      )}
    </>
  );
}

/**
 * Review a lead before it is written anywhere. Nothing is created or changed
 * until the final action; Cancel leaves the lead and every library untouched.
 */
export function FeedPromotionDialog({
  preview,
  busy,
  onConfirm,
  onClose,
}: {
  preview: FeedPromotionPreview;
  busy: boolean;
  onConfirm: (options: PromoteOptions) => void | Promise<unknown>;
  onClose: () => void;
}) {
  const { target, reusable } = preview;
  const [draft, setDraft] = useState(() => initialDraft(preview));
  const [reuse, setReuse] = useState(reusable !== null);
  const [problem, setProblem] = useState<string | null>(null);
  const label = TARGET_LABELS[target];
  const linking = reuse && reusable !== null;

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (linking && reusable) {
      void onConfirm({ confirmed: true, reuseEntityId: reusable.id });
      return;
    }
    const nextProblem = draftProblem(target, draft);
    setProblem(nextProblem);
    if (nextProblem) return;
    void onConfirm({ confirmed: true, fields: draftFields(target, draft) });
  };

  return (
    <FormDialog
      isOpen
      onClose={onClose}
      onSubmit={handleSubmit}
      title={`Promote to ${label}`}
      description={`Review "${preview.item.title}" before it is saved. Nothing is created until you confirm.`}
      submitText={linking ? `Link existing ${label}` : COMMIT_LABELS[target]}
      isLoading={busy}
    >
      <ReuseChoice preview={preview} reuse={reuse} onChange={setReuse} />
      {!linking && (
        <PromotionFields
          target={target}
          draft={draft}
          onChange={(patch) => setDraft((current) => ({ ...current, ...patch }))}
        />
      )}
      {problem && (
        <p role="alert" className="text-small text-destructive">
          {problem}
        </p>
      )}
    </FormDialog>
  );
}
