import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, BookOpen, FileText, Lightbulb, Plus, Search } from "lucide-react";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { InlineError } from "../ui/ErrorFallback";
import { Skeleton } from "../ui/Skeleton";
import type { Note, TopicPaperRole } from "../../types/database";
import type { ConnectedCategory, PaperReferenceState } from "../../hooks/useTopicConnectedWork";
import {
  MEMO_LIMIT,
  PAGE_SIZE,
  PIN_LIMIT,
  PAPER_ROLES,
  PAPER_ROLE_LABELS,
  PREVIEW_SIZE,
  connectedItemTitle,
  isPaperRole,
  matchesConnectedQuery,
  type ConnectedItem,
  type ConnectedKind,
  type LinkMeta,
  type PaperReference,
} from "../../lib/topicConnectedWork";

const KINDS = [
  { kind: "notes" as const, label: "Notes", icon: FileText },
  { kind: "papers" as const, label: "Papers", icon: BookOpen },
  { kind: "ideas" as const, label: "Ideas", icon: Lightbulb },
];

interface Actions {
  onRetry: (kind: ConnectedKind) => void;
  onLoadMore: (kind: ConnectedKind) => void;
  onLoadAll: (kind: ConnectedKind) => void;
  onOpen: (kind: ConnectedKind, item: ConnectedItem) => void;
  onOpenNote: (noteId: string) => void;
  onAddExisting: (kind: ConnectedKind) => void;
  onRemove: (kind: ConnectedKind, item: ConnectedItem) => void;
  onSetRole: (paperId: string, role: TopicPaperRole | null) => void;
  onSaveMemo: (paperId: string, memo: string | null) => Promise<boolean>;
  onPin: (kind: ConnectedKind, itemId: string, pinned: boolean) => void;
  onOpenLatest: (kind: ConnectedKind) => void;
  /** Absent until a paper of this topic is marked as its starting point. */
  onOpenStart?: (() => void) | undefined;
}

interface Props extends Actions {
  state: Record<ConnectedKind, ConnectedCategory>;
  recordedCounts: Record<ConnectedKind, number>;
  references: PaperReferenceState;
  loading: boolean;
  onRefresh: () => void;
  initialExpanded?: Partial<Record<ConnectedKind, number>> | undefined;
  onExpandedChange?: (expanded: Record<ConnectedKind, boolean>) => void;
}

function describe(kind: ConnectedKind, item: ConnectedItem): string {
  if ("description" in item && item.description) return item.description;
  if ("abstract" in item && item.abstract) return item.abstract;
  return kind === "notes" ? (item as Note).markdown_body.slice(0, 120) : "";
}


const BUTTON_FOCUS =
  "focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus";

function PaperRoleSelect({
  title,
  role,
  onChange,
}: {
  title: string;
  role: TopicPaperRole | null;
  onChange: (role: TopicPaperRole | null) => void;
}) {
  return (
    <>
      <label className="inline-flex items-center gap-2 text-caption text-text-secondary">
        <span>Role in this topic</span>
        <select
          aria-label={`Role of ${title} in this topic`}
          value={role ?? ""}
          onChange={(event) => onChange(isPaperRole(event.target.value) ? event.target.value : null)}
          className={`rounded-control border border-border-subtle bg-bg-base px-2 py-1 text-caption text-text-primary ${BUTTON_FOCUS}`}
        >
          <option value="">No role</option>
          {PAPER_ROLES.map((value) => (
            <option key={value} value={value}>
              {PAPER_ROLE_LABELS[value]}
            </option>
          ))}
        </select>
      </label>
      {role && <Badge variant="neutral">{PAPER_ROLE_LABELS[role]}</Badge>}
    </>
  );
}

function PaperReferences({
  referencedBy,
  onOpenNote,
}: {
  referencedBy: PaperReference[];
  onOpenNote: (noteId: string) => void;
}) {
  if (referencedBy.length === 0) {
    return (
      <p className="px-4 pb-2 text-caption text-text-secondary">
        Not referenced from this topic's notes
      </p>
    );
  }
  return (
    <p className="px-4 pb-2 text-caption text-text-secondary">
      Referenced in this topic by{" "}
      {referencedBy.map((reference, index) => (
        <span key={reference.noteId}>
          {index > 0 && ", "}
          <a
            href={`/notes/${reference.noteId}`}
            onClick={(event) => {
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
              event.preventDefault();
              onOpenNote(reference.noteId);
            }}
            className="text-primary-500 underline hover:text-primary-600"
          >
            {reference.title}
          </a>
        </span>
      ))}
    </p>
  );
}

/** Why this paper belongs to this topic; other topics keep their own. */
function PaperMemo({
  title,
  titleId,
  memo,
  saving,
  onSave,
}: {
  title: string;
  titleId: string;
  memo: string | undefined;
  saving: boolean;
  onSave: (memo: string | null) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const currentDraft = useRef<string | null>(null);
  const revision = useRef(0);
  const pending = useRef(false);
  const editor = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);

  const updateDraft = (value: string | null) => {
    revision.current += 1;
    currentDraft.current = value;
    setDraft(value);
  };
  const closeDraft = () => {
    restoreFocus.current = Boolean(editor.current?.contains(document.activeElement));
    updateDraft(null);
  };
  useLayoutEffect(() => {
    if (draft !== null || !restoreFocus.current) return;
    restoreFocus.current = false;
    // Only restore focus when the editor owned it and its control disappeared.
    if (document.activeElement === document.body) opener.current?.focus();
  }, [draft]);

  const save = async () => {
    if (saving || pending.current || currentDraft.current === null) return;
    const submitted = currentDraft.current.trim() || null;
    const submittedRevision = revision.current;
    pending.current = true;
    try {
      if (await onSave(submitted) && revision.current === submittedRevision) closeDraft();
    } catch {
      // A rejected save is still retryable; keep the latest draft.
    } finally {
      pending.current = false;
    }
  };
  return (
    <div ref={editor} className="space-y-1 px-4 pb-2 text-caption text-text-secondary">
      {draft === null ? (
        <p className="whitespace-pre-wrap wrap-break-word">
          {memo && <span className="mr-2">Why it's here: {memo}</span>}
          <button
            type="button"
            aria-describedby={titleId}
            ref={opener}
            onClick={() => updateDraft(memo ?? "")}
            className={`underline hover:text-text-primary ${BUTTON_FOCUS}`}
          >
            {memo ? "Edit rationale" : "Add rationale"}
          </button>
        </p>
      ) : (
        <>
          <textarea
            autoFocus
            rows={2}
            maxLength={MEMO_LIMIT}
            value={draft}
            onChange={(event) => updateDraft(event.target.value)}
            aria-label={`Rationale for ${title} in this topic`}
            className={`w-full rounded-control border border-border-subtle bg-bg-base px-2 py-1 text-small text-text-primary ${BUTTON_FOCUS}`}
          />
          <div className="flex gap-2">
            <Button type="button" size="sm" variant="outline" aria-disabled={saving} aria-busy={saving} className="aria-disabled:opacity-50" onClick={() => void save()}>
              Save rationale
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={closeDraft}>
              Cancel
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

interface RowProps extends Pick<Actions, "onOpen" | "onOpenNote" | "onRemove" | "onSetRole" | "onSaveMemo" | "onPin"> {
  kind: ConnectedKind;
  item: ConnectedItem;
  meta: LinkMeta | undefined;
  /** Undefined before pins and rationales can be stored. */
  pinsFull: boolean | undefined;
  referencedBy: PaperReference[] | null;
  savingMemo: boolean;
}

function ConnectedRow({ kind, item, meta, pinsFull, referencedBy, savingMemo, onOpen, onOpenNote, onRemove, onSetRole, onSaveMemo, onPin }: RowProps) {
  const role = meta?.role ?? null;
  const pinned = Boolean(meta?.pinnedAt);
  const title = connectedItemTitle(kind, item);
  const titleId = useId();
  return (
    <li className="rounded-md bg-bg-elevated">
      <button
        onClick={() => onOpen(kind, item)}
        className="w-full text-left px-4 py-2 hover:bg-primary-500/10 rounded-md transition-colors"
      >
        <p id={titleId} className="text-small font-medium text-text-primary line-clamp-1">{title}</p>
        <p className="text-caption text-text-secondary line-clamp-2">{describe(kind, item)}</p>
      </button>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 pb-2">
        {kind === "papers" && (
          <PaperRoleSelect title={title} role={role} onChange={(next) => onSetRole(item.id, next)} />
        )}
        {pinned && <Badge variant="neutral">Pinned</Badge>}
        {pinsFull !== undefined && (
          <button
            type="button"
            onClick={() => onPin(kind, item.id, !pinned)}
            disabled={!pinned && pinsFull}
            aria-describedby={titleId}
            title={!pinned && pinsFull ? `Up to ${PIN_LIMIT} pins. Unpin one first.` : "Pins apply to this topic only."}
            className={`text-caption text-text-secondary underline hover:text-text-primary disabled:opacity-60 ${BUTTON_FOCUS}`}
          >
            {pinned ? "Unpin" : "Pin"}
          </button>
        )}
        <button
          type="button"
          onClick={() => onRemove(kind, item)}
          aria-describedby={titleId}
          title="Removes only the link to this topic. The record itself is kept."
          className={`ml-auto text-caption text-text-secondary underline hover:text-text-primary ${BUTTON_FOCUS}`}
        >
          Remove from topic
        </button>
      </div>
      {kind === "papers" && pinsFull !== undefined && (
        <PaperMemo title={title} titleId={titleId} memo={meta?.memo} saving={savingMemo} onSave={(memo) => onSaveMemo(item.id, memo)} />
      )}
      {referencedBy && <PaperReferences referencedBy={referencedBy} onOpenNote={onOpenNote} />}
    </li>
  );
}

interface SectionProps extends Actions {
  kind: ConnectedKind;
  label: string;
  icon: typeof FileText;
  category: ConnectedCategory;
  shown: ConnectedItem[];
  recorded: number;
  searching: boolean;
  query: string;
  expanded: boolean;
  references: PaperReferenceState;
  savingMemoIds: ReadonlySet<string>;
  onToggleExpanded: (expanded: boolean) => void;
}

function ExpandControls({
  kind,
  label,
  category,
  expanded,
  onLoadMore,
  onToggleExpanded,
}: Pick<SectionProps, "kind" | "label" | "category" | "expanded" | "onLoadMore" | "onToggleExpanded">) {
  const lower = label.toLowerCase();
  if (!expanded) {
    return (
      <Button
        type="button"
        size="sm"
        variant="ghost"
        onClick={() => {
          onToggleExpanded(true);
          if (category.items.length <= PREVIEW_SIZE) onLoadMore(kind);
        }}
      >
        View all {category.total} {lower}
      </Button>
    );
  }
  const remaining = category.total - category.items.length;
  return (
    <>
      {remaining > 0 && (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={category.loadingMore}
          onClick={() => onLoadMore(kind)}
        >
          {category.loadingMore ? `Loading ${lower}…` : `Load ${Math.min(PAGE_SIZE, remaining)} more ${lower}`}
        </Button>
      )}
      <span className="text-caption text-text-tertiary">
        Showing {category.items.length} of {category.total}
      </span>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        aria-label={`Show fewer ${lower}`}
        onClick={() => onToggleExpanded(false)}
      >
        Show fewer
      </Button>
    </>
  );
}

function CategoryBody(props: SectionProps) {
  const { kind, label, category, shown, recorded, searching, query, expanded, references } = props;
  const lower = label.toLowerCase();
  if (category.status === "loading") {
    return (
      <div className="space-y-2" role="status" aria-label={`Loading linked ${lower}`}>
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-4/5" />
      </div>
    );
  }
  if (category.status === "error") {
    return (
      <InlineError
        message={`Could not load linked ${lower}. ${category.error ?? ""}`}
        onRetry={() => props.onRetry(kind)}
      />
    );
  }
  if (category.total === 0) {
    return <p className="text-caption text-text-tertiary">No {lower} linked yet.</p>;
  }
  const complete = category.items.length >= category.total;
  const visible = searching || expanded ? shown : shown.slice(0, PREVIEW_SIZE);
  const pinsFull = category.extended
    ? Object.values(category.meta).filter((link) => link.pinnedAt).length >= PIN_LIMIT
    : undefined;
  return (
    <ul className="space-y-2" aria-label={`Linked ${lower}`}>
      {visible.map((item) => (
        <ConnectedRow
          key={item.id}
          kind={kind}
          item={item}
          meta={category.meta[item.id]}
          pinsFull={pinsFull}
          referencedBy={
            kind === "papers" && references.status === "ready" ? references.byPaper[item.id] ?? [] : null
          }
          onOpen={props.onOpen}
          onOpenNote={props.onOpenNote}
          onRemove={props.onRemove}
          onSetRole={props.onSetRole}
          onSaveMemo={props.onSaveMemo}
          savingMemo={props.savingMemoIds.has(item.id)}
          onPin={props.onPin}
        />
      ))}
      {searching && complete && shown.length === 0 && (
        <li className="text-caption text-text-tertiary">
          No {lower} in this topic match “{query.trim()}”.
        </li>
      )}
      {searching && !complete && !category.moreError && (
        <li className="text-caption text-text-tertiary" role="status">
          Searching {category.items.length} of {category.total} {lower}…
        </li>
      )}
      {recorded !== category.total && !searching && (
        <li className="text-caption text-text-tertiary">
          Showing {category.total} available {lower}; the stored count will reconcile on the next topic refresh.
        </li>
      )}
    </ul>
  );
}

function CategorySection(props: SectionProps) {
  const { kind, label, icon: Icon, category, shown, recorded, searching, expanded } = props;
  const lower = label.toLowerCase();
  const total = category.status === "error" ? recorded : category.total;
  const complete = category.items.length >= category.total;
  const first = category.items[0];
  return (
    <div className="px-6 py-4">
      <div className="flex flex-wrap items-center justify-between mb-3 gap-2">
        <div className="flex items-center gap-2">
          <Icon className="w-4 h-4 text-primary-500" aria-hidden="true" />
          <h4 className="text-small font-semibold text-text-primary">
            {label} <span className="text-text-tertiary font-normal">({total})</span>
            {searching && category.status === "ready" && complete && (
              <>
                {" "}
                <span className="text-text-tertiary font-normal">· {shown.length} matching</span>
              </>
            )}
          </h4>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-3">
          {kind === "papers" && props.onOpenStart && !searching && (
            <button
              type="button"
              onClick={props.onOpenStart}
              className="text-caption text-primary-500 hover:text-primary-600"
            >
              Open starting point
            </button>
          )}
          {first && !searching && (
            <button
              onClick={() => props.onOpenLatest(kind)}
              className="inline-flex items-center gap-1 text-caption text-primary-500 hover:text-primary-600"
            >
              Open latest <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => props.onAddExisting(kind)}
            aria-label={`Add existing ${lower}`}
          >
            <Plus aria-hidden="true" />
            Add existing
          </Button>
        </div>
      </div>
      <CategoryBody {...props} />
      {category.status === "ready" && category.moreError && (
        <InlineError
          className="mt-2"
          message={`Could not load more ${lower}. ${category.moreError}`}
          onRetry={() => (searching ? props.onLoadAll(kind) : props.onLoadMore(kind))}
        />
      )}
      {category.status === "ready" && !searching && category.total > PREVIEW_SIZE && (
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <ExpandControls
            kind={kind}
            label={label}
            category={category}
            expanded={expanded}
            onLoadMore={props.onLoadMore}
            onToggleExpanded={props.onToggleExpanded}
          />
        </div>
      )}
    </div>
  );
}

export function ConnectedWork({ state, recordedCounts, references, loading, onRefresh, initialExpanded, onExpandedChange, ...actions }: Props) {
  const { onLoadAll } = actions;
  const [query, setQuery] = useState("");
  // A row may temporarily unmount when searching, collapsing, or refreshing.
  // Keep its write lock in the connected-work scope, keyed per paper.
  const memoFlights = useRef(new Set<string>());
  const [savingMemoIds, setSavingMemoIds] = useState<ReadonlySet<string>>(() => new Set());
  const saveMemo = async (paperId: string, value: string | null) => {
    if (memoFlights.current.has(paperId)) return false;
    memoFlights.current.add(paperId);
    setSavingMemoIds(new Set(memoFlights.current));
    try {
      return await actions.onSaveMemo(paperId, value);
    } finally {
      memoFlights.current.delete(paperId);
      setSavingMemoIds(new Set(memoFlights.current));
    }
  };
  const [expanded, setExpanded] = useState<Record<ConnectedKind, boolean>>(() => ({
    notes: Boolean(initialExpanded?.notes),
    papers: Boolean(initialExpanded?.papers),
    ideas: Boolean(initialExpanded?.ideas),
  }));
  useEffect(() => onExpandedChange?.(expanded), [expanded, onExpandedChange]);
  const searching = query.trim().length > 0;

  // A search needs every link of the topic, so page in whatever is missing.
  useEffect(() => {
    if (!searching) return;
    for (const { kind } of KINDS) {
      const category = state[kind];
      if (
        category.status === "ready" &&
        !category.loadingMore &&
        !category.moreError &&
        category.items.length < category.total
      ) {
        onLoadAll(kind);
      }
    }
  }, [onLoadAll, searching, state]);

  const matches = useMemo(
    () =>
      Object.fromEntries(
        KINDS.map(({ kind }) => [
          kind,
          searching
            ? state[kind].items.filter((item) => matchesConnectedQuery(kind, item, query))
            : state[kind].items,
        ]),
      ) as Record<ConnectedKind, ConnectedItem[]>,
    [query, searching, state],
  );

  return (
    <div className="bg-bg-surface border border-border-subtle rounded-xl shadow-sm">
      <div className="px-6 py-4 border-b border-border-subtle space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-lg font-semibold text-text-primary">Connected work</h3>
            <p className="text-caption text-text-secondary">
              Jump back into the work linked to this topic.
            </p>
          </div>
          <button
            onClick={onRefresh}
            disabled={loading}
            className={`inline-flex items-center gap-2 rounded-control bg-bg-elevated px-3 py-2 text-small text-text-secondary transition-colors hover:bg-bg-base focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-60 ${BUTTON_FOCUS}`}
          >
            {loading ? "Refreshing…" : "Refresh"}
          </button>
        </div>
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-tertiary"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search this topic's notes, papers and ideas…"
            aria-label="Search connected work"
            className="pl-9"
          />
        </div>
      </div>
      <div className="divide-y divide-border-subtle">
        {KINDS.map(({ kind, label, icon }) => (
          <CategorySection
            key={kind}
            {...actions}
            onSaveMemo={saveMemo}
            savingMemoIds={savingMemoIds}
            kind={kind}
            label={label}
            icon={icon}
            category={state[kind]}
            shown={matches[kind]}
            recorded={recordedCounts[kind]}
            searching={searching}
            query={query}
            expanded={expanded[kind]}
            references={references}
            onToggleExpanded={(next) => setExpanded((previous) => ({ ...previous, [kind]: next }))}
          />
        ))}
      </div>
    </div>
  );
}
