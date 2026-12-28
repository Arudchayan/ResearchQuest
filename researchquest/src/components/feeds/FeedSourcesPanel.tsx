import { useRef, useState } from "react";
import { PlugZap, Plus, RefreshCw } from "lucide-react";
import {
  FEED_SOURCE_KINDS,
  type FeedSourceKind,
  type useFeedSources,
} from "../../hooks/useFeedSources";
import { useUnsavedForm } from "../../lib/unsavedText";
import {
  draftFieldErrors,
  type FeedSourceDraftErrors,
  type FeedSourceDraftField,
} from "../../utils/feedSourceDraft";
import { FeedSourceRow } from "./FeedSourceRow";

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} className="mt-1 text-caption text-destructive">
      {message}
    </p>
  );
}

export function FeedSourcesPanel({
  feedSources,
}: {
  feedSources: ReturnType<typeof useFeedSources>;
}) {
  const {
    sources,
    loading,
    error,
    busyIds,
    refreshSources,
    addSource,
    updateSource,
    checkSource,
    removeSource,
    setSourceEnabled,
  } = feedSources;
  const [name, setName] = useState("");
  const [kind, setKind] = useState<FeedSourceKind>("rss");
  const [url, setUrl] = useState("");
  const [adding, setAdding] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FeedSourceDraftErrors>({});
  const nameRef = useRef<HTMLInputElement>(null);
  const kindRef = useRef<HTMLSelectElement>(null);
  const urlRef = useRef<HTMLInputElement>(null);

  const updateField = <T,>(setter: (value: T) => void, field: FeedSourceDraftField, value: T) => {
    setter(value);
    setFieldErrors((prev) => ({ ...prev, [field]: undefined }));
  };

  const handleAdd = async () => {
    // Check every field before any request; keep the typed values and focus the first problem.
    const errors = draftFieldErrors({ name, kind, url }, sources);
    setFieldErrors(errors);
    if (errors.name) return nameRef.current?.focus();
    if (errors.kind) return kindRef.current?.focus();
    if (errors.url) return urlRef.current?.focus();
    setAdding(true);
    try {
      const created = await addSource({ name, kind, url });
      if (created) {
        setName("");
        setUrl("");
        setKind("rss");
        setFieldErrors({});
      }
    } finally {
      setAdding(false);
    }
  };
  useUnsavedForm(name.trim() || url.trim() ? { label: `feed source “${name.trim() || url}”`, save: handleAdd } : null);

  return (
    <section
      className="surface-card p-4 sm:p-5"
      aria-label="Feed sources"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="inline-flex items-center gap-2 text-small font-semibold text-text-primary">
            <PlugZap className="h-4 w-4 text-accent-strong" aria-hidden="true" />
            Sources
          </h2>
          <p className="mt-1 text-caption text-text-secondary">
            Source records describe where your connected agent or API key
            should pull from. Items still arrive even without a linked source.
            A connection check only confirms the address answers; it never
            starts ingestion.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void refreshSources()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-border-moderate bg-bg-surface px-2.5 py-1.5 text-caption font-medium text-text-secondary shadow-sm transition-colors hover:border-border-strong hover:text-text-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Reload
        </button>
      </div>

      <div className="mt-4 grid gap-2 sm:grid-cols-[1fr_9rem_1fr_auto]">
        <label className="sr-only" htmlFor="feed-source-name">
          Source name
        </label>
        <div className="min-w-0">
          <input
            id="feed-source-name"
            ref={nameRef}
            type="text"
            value={name}
            onChange={(event) => updateField(setName, "name", event.target.value)}
            placeholder="Source name (e.g. arXiv cs.CL)"
            aria-invalid={fieldErrors.name ? true : undefined}
            aria-describedby={fieldErrors.name ? "feed-source-name-error" : undefined}
            className="w-full rounded-lg border border-border-moderate bg-bg-surface px-3 py-2 text-small text-text-primary placeholder:text-text-tertiary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus"
          />
          <FieldError id="feed-source-name-error" message={fieldErrors.name} />
        </div>
        <label className="sr-only" htmlFor="feed-source-kind">
          Source kind
        </label>
        <div className="min-w-0">
          <select
            id="feed-source-kind"
            ref={kindRef}
            value={kind}
            onChange={(event) =>
              updateField(setKind, "kind", event.target.value as FeedSourceKind)
            }
            aria-invalid={fieldErrors.kind ? true : undefined}
            aria-describedby={fieldErrors.kind ? "feed-source-kind-error" : undefined}
            className="w-full rounded-lg border border-border-moderate bg-bg-surface px-3 py-2 text-small text-text-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus"
          >
            {FEED_SOURCE_KINDS.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
          <FieldError id="feed-source-kind-error" message={fieldErrors.kind} />
        </div>
        <label className="sr-only" htmlFor="feed-source-url">
          Source URL (optional)
        </label>
        <div className="min-w-0">
          <input
            id="feed-source-url"
            ref={urlRef}
            type="url"
            value={url}
            onChange={(event) => updateField(setUrl, "url", event.target.value)}
            placeholder="https://… (optional)"
            aria-invalid={fieldErrors.url ? true : undefined}
            aria-describedby={fieldErrors.url ? "feed-source-url-error" : undefined}
            className="w-full rounded-lg border border-border-moderate bg-bg-surface px-3 py-2 text-small text-text-primary placeholder:text-text-tertiary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus"
          />
          <FieldError id="feed-source-url-error" message={fieldErrors.url} />
        </div>
        <button
          type="button"
          onClick={() => void handleAdd()}
          disabled={adding || !name.trim()}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-text-primary px-3 py-2 text-small font-medium text-bg-base shadow-sm transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Add
        </button>
      </div>

      <div className="mt-4">
        {loading ? (
          <p className="text-small text-text-secondary" role="status">
            Loading sources…
          </p>
        ) : error ? (
          <div className="flex items-center justify-between gap-3 rounded-lg border border-border-subtle bg-bg-elevated p-3">
            <p className="text-small text-text-secondary">{error}</p>
            <button
              type="button"
              onClick={() => void refreshSources()}
              className="rounded-lg border border-border-moderate bg-bg-surface px-2.5 py-1 text-caption font-medium text-text-secondary hover:text-text-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus"
            >
              Retry
            </button>
          </div>
        ) : sources.length === 0 ? (
          <p className="text-small text-text-secondary" role="status">
            No sources yet. Add one above to track where leads should come
            from.
          </p>
        ) : (
          <ul className="divide-y divide-border-subtle rounded-lg border border-border-subtle">
            {sources.map((source) => (
              <FeedSourceRow
                key={source.id}
                source={source}
                busy={busyIds.includes(source.id)}
                onUpdate={(draft) => updateSource(source.id, draft)}
                onCheck={() => void checkSource(source.id)}
                onRemove={() => void removeSource(source.id)}
                onToggle={() => void setSourceEnabled(source.id, !source.enabled)}
              />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
