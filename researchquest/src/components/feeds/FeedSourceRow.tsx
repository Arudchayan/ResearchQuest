import { useState } from "react";
import { Pencil, RefreshCw, Trash2 } from "lucide-react";
import {
  FEED_SOURCE_KINDS,
  type FeedSourceDraft,
  type FeedSourceKind,
} from "../../hooks/useFeedSources";
import { useUnsavedForm } from "../../lib/unsavedText";
import { cn } from "../../lib/utils";
import type { FeedSource } from "../../types/database";
import { feedSourceHealthOf } from "../../utils/feedSourceHealth";
import { feedSourceUrl } from "../../utils/feedSources";

const FIELD_CLASS =
  "rounded-lg border border-border-moderate bg-bg-surface px-3 py-2 text-small text-text-primary placeholder:text-text-tertiary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus";
const SMALL_BUTTON_CLASS =
  "rounded-lg border border-border-moderate bg-bg-surface px-2.5 py-1 text-caption font-medium text-text-secondary shadow-sm transition-colors hover:border-border-strong hover:text-text-primary disabled:opacity-50 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus";

function formatChecked(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function SourceHealth({
  source,
  busy,
  onCheck,
}: {
  source: FeedSource;
  busy: boolean;
  onCheck: () => void;
}) {
  const health = feedSourceHealthOf(source.config);
  const hasUrl = feedSourceUrl(source.config) !== null;
  if (!hasUrl) {
    return (
      <p className="text-caption text-text-tertiary" data-health="none">
        Connection: no URL to check. Edit this source to add one.
      </p>
    );
  }
  const label = !health
    ? "Connection: not checked yet"
    : health.status === "healthy"
      ? `Connection: healthy · checked ${formatChecked(health.checked_at)}`
      : `Connection: unavailable · checked ${formatChecked(health.checked_at)}`;
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1" data-health={health?.status ?? "unchecked"}>
      <p
        className={cn(
          "text-caption",
          health?.status === "healthy" ? "text-success" : health ? "text-destructive" : "text-text-tertiary",
        )}
      >
        {label}
        {health ? ` — ${health.detail}` : ""}
      </p>
      <button
        type="button"
        onClick={onCheck}
        disabled={busy}
        aria-label={`${health ? "Retry connection check for" : "Check connection for"} ${source.name}`}
        className={cn(SMALL_BUTTON_CLASS, "inline-flex items-center gap-1")}
      >
        <RefreshCw className="h-3 w-3" aria-hidden="true" />
        {health?.status === "unavailable" ? "Retry check" : "Check connection"}
      </button>
    </div>
  );
}

function SourceEditForm({
  source,
  busy,
  onSave,
  onCancel,
}: {
  source: FeedSource;
  busy: boolean;
  onSave: (draft: FeedSourceDraft) => Promise<unknown>;
  onCancel: () => void;
}) {
  const [name, setName] = useState(source.name);
  const [kind, setKind] = useState(source.kind as FeedSourceKind);
  const [url, setUrl] = useState(feedSourceUrl(source.config) ?? "");
  const kinds = (FEED_SOURCE_KINDS as readonly string[]).includes(source.kind)
    ? FEED_SOURCE_KINDS
    : [...FEED_SOURCE_KINDS, source.kind as FeedSourceKind];
  const save = async () => {
    if (await onSave({ name, kind, url })) onCancel();
  };
  const isDirty = name !== source.name || url !== (feedSourceUrl(source.config) ?? "");
  useUnsavedForm(isDirty ? { label: `feed source “${source.name}”`, save } : null);
  return (
    <form
      aria-label={`Edit ${source.name}`}
      className="grid w-full gap-2 sm:grid-cols-[1fr_9rem_1fr_auto]"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <input
        type="text"
        aria-label="Source name"
        value={name}
        onChange={(event) => setName(event.target.value)}
        className={FIELD_CLASS}
      />
      <select
        aria-label="Source kind"
        value={kind}
        onChange={(event) => setKind(event.target.value as FeedSourceKind)}
        className={FIELD_CLASS}
      >
        {kinds.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
      <input
        type="url"
        aria-label="Source URL (optional)"
        value={url}
        onChange={(event) => setUrl(event.target.value)}
        placeholder="https://… (optional)"
        className={FIELD_CLASS}
      />
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={busy || !name.trim()}
          className="rounded-lg bg-text-primary px-3 py-2 text-small font-medium text-bg-base shadow-sm disabled:opacity-50 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus"
        >
          Save
        </button>
        <button type="button" onClick={onCancel} className={SMALL_BUTTON_CLASS}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export function FeedSourceRow({
  source,
  busy,
  onUpdate,
  onCheck,
  onRemove,
  onToggle,
}: {
  source: FeedSource;
  busy: boolean;
  onUpdate: (draft: FeedSourceDraft) => Promise<unknown>;
  onCheck: () => void;
  onRemove: () => void;
  onToggle: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const url = feedSourceUrl(source.config);

  if (editing) {
    return (
      <li className="flex items-center px-3 py-2.5">
        <SourceEditForm
          source={source}
          busy={busy}
          onSave={onUpdate}
          onCancel={() => setEditing(false)}
        />
      </li>
    );
  }

  return (
    <li className="flex items-center justify-between gap-3 px-3 py-2.5">
      <div className="min-w-0 space-y-0.5">
        <p className="truncate text-small font-medium text-text-primary">{source.name}</p>
        <p className="truncate text-caption text-text-tertiary">
          {source.kind}
          {url ? ` · ${url}` : ""}
          {!source.enabled ? " · disabled" : ""}
        </p>
        <SourceHealth source={source} busy={busy} onCheck={onCheck} />
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          role="switch"
          aria-checked={source.enabled}
          aria-label={`${source.enabled ? "Disable" : "Enable"} ${source.name}`}
          disabled={busy}
          onClick={onToggle}
          className={cn(
            "relative h-6 w-11 rounded-full transition-colors focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus",
            source.enabled ? "bg-primary-500" : "bg-border-strong",
          )}
        >
          <span
            className={cn(
              "absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all",
              source.enabled ? "left-5.5" : "left-0.5",
            )}
          />
        </button>
        <button
          type="button"
          onClick={() => setEditing(true)}
          disabled={busy}
          aria-label={`Edit ${source.name}`}
          className="rounded-lg border border-border-moderate bg-bg-surface p-1.5 text-text-secondary shadow-sm transition-colors hover:border-border-strong hover:text-text-primary disabled:opacity-50 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus"
        >
          <Pencil className="h-4 w-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={onRemove}
          disabled={busy}
          aria-label={`Remove ${source.name}`}
          className="rounded-lg border border-border-moderate bg-bg-surface p-1.5 text-text-secondary shadow-sm transition-colors hover:border-border-strong hover:text-text-primary disabled:opacity-50 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus"
        >
          <Trash2 className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </li>
  );
}
