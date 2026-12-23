import { useRef, useState } from "react";
import { questStatus, useQuestFailures } from "../../lib/topicQuests";
import { useLocalDayKey } from "../../hooks/useLocalDayKey";
import type { TopicQuestWithTopic, TopicWithCounts } from "../../types/database";
import { formatDateLabel, formatDueDate } from "../../utils/time";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/button";
import { Skeleton } from "../ui/Skeleton";

const PAGE = 10;
const LABELS = { active: "Active", completed: "Completed", expired: "Expired" } as const;
const VARIANTS = { active: "neutral", completed: "success", expired: "warning" } as const;

/**
 * Why a suggested quest exists, from stored dates only. The suggestion is always
 * the topic whose details had gone longest without an edit.
 */
function reason(quest: TopicQuestWithTopic, topic: TopicWithCounts): string | null {
  if (!quest.objective.startsWith('Review and enrich "')) return null;
  const edited =
    Date.parse(topic.updated_at) < Date.parse(quest.created_at)
      ? ` Its details were last edited ${formatDateLabel(topic.updated_at)}.`
      : "";
  return `Suggested ${formatDateLabel(quest.created_at)}: it was the topic you had gone longest without editing.${edited}`;
}

function QuestSummary({ quest }: { quest: TopicQuestWithTopic }) {
  const status = questStatus(quest);
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 space-y-1 wrap-break-word">
        <p className="text-body font-medium text-text-primary">{quest.objective}</p>
        <p className="text-small text-text-secondary">
          {quest.progress_count} of {quest.target_count} {quest.target_count === 1 ? "item" : "items"}
        </p>
        {quest.due_date && (
          <p className="text-caption text-text-tertiary">Due {formatDueDate(quest.due_date)}</p>
        )}
      </div>
      <Badge variant={VARIANTS[status]}>{LABELS[status]}</Badge>
    </div>
  );
}

function History({ quests }: { quests: TopicQuestWithTopic[] }) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("all");
  const [limit, setLimit] = useState(PAGE);
  const matching = quests.filter((quest) => filter === "all" || questStatus(quest) === filter);
  return (
    <details className="px-6 py-3" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer text-small text-text-secondary">
        Quest history ({quests.length})
      </summary>
      {open && (
        <div className="space-y-4 pt-3">
          <select
            aria-label="Filter quest history"
            value={filter}
            onChange={(event) => {
              setFilter(event.target.value);
              setLimit(PAGE);
            }}
            className="rounded-control border border-border-subtle bg-bg-base px-2 py-1 text-small text-text-primary"
          >
            <option value="all">All</option>
            <option value="completed">{LABELS.completed}</option>
            <option value="expired">{LABELS.expired}</option>
          </select>
          {matching.length === 0 && (
            <p className="text-caption text-text-tertiary">No {filter} quests.</p>
          )}
          <ul className="space-y-4">
            {matching.slice(0, limit).map((quest) => (
              <li key={quest.id}>
                <QuestSummary quest={quest} />
              </li>
            ))}
          </ul>
          {matching.length > limit && (
            <Button type="button" size="sm" variant="ghost" onClick={() => setLimit(limit + PAGE)}>
              Show more ({matching.length - limit} left)
            </Button>
          )}
        </div>
      )}
    </details>
  );
}

function ActiveQuest({
  quest,
  topic,
  disabled,
  onAdvance,
}: {
  quest: TopicQuestWithTopic;
  topic: TopicWithCounts;
  disabled: boolean;
  onAdvance: () => Promise<void>;
}) {
  const failed = useQuestFailures((state) => state[quest.id] !== undefined);
  const [saving, setSaving] = useState(false);
  const advance = async () => {
    // Not `disabled`: that would drop keyboard focus while saving.
    if (disabled || saving) return;
    setSaving(true);
    await onAdvance();
    setSaving(false);
  };
  const why = reason(quest, topic);
  return (
    <div className="space-y-3 px-6 py-4">
      <QuestSummary quest={quest} />
      {why && <p className="text-caption text-text-tertiary">{why}</p>}
      <div
        className="h-1.5 w-full overflow-hidden rounded-full bg-bg-elevated"
        role="progressbar"
        aria-label={`Progress for ${quest.objective}`}
        aria-valuemin={0}
        aria-valuemax={quest.target_count}
        aria-valuenow={quest.progress_count}
      >
        <div
          className="h-full bg-primary-500"
          style={{ width: `${Math.min(100, (quest.progress_count / quest.target_count) * 100 || 0)}%` }}
        />
      </div>
      {failed && (
        <p role="alert" className="text-small text-destructive">
          Progress was not saved.
        </p>
      )}
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="aria-disabled:opacity-60"
        aria-disabled={disabled || saving}
        onClick={() => void advance()}
      >
        {failed ? "Retry" : "Mark progress"}
      </Button>
    </div>
  );
}

export function TopicQuests({
  topic,
  quests,
  loading,
  onRefresh,
  onAdvance,
}: {
  topic: TopicWithCounts;
  quests: TopicQuestWithTopic[];
  loading: boolean;
  onRefresh: () => void;
  onAdvance: () => Promise<void>;
}) {
  useLocalDayKey(); // Re-renders at local midnight, when a quest can expire.
  const own = quests.filter((quest) => quest.topic_id === topic.id);
  const active = own.filter((quest) => questStatus(quest) === "active");
  const past = own.filter((quest) => questStatus(quest) !== "active");
  const heading = useRef<HTMLHeadingElement>(null);
  const advance = async () => {
    await onAdvance();
    // A completed quest takes its button with it.
    if (document.activeElement === document.body) heading.current?.focus();
  };
  return (
    <div className="bg-bg-surface border border-border-subtle rounded-xl shadow-sm">
      <div className="px-6 py-4 border-b border-border-subtle flex items-center justify-between gap-3">
        <div>
          <h3 ref={heading} tabIndex={-1} className="text-lg font-semibold text-text-primary">Topic Quests</h3>
          <p className="text-caption text-text-secondary">Small challenges to keep this topic moving.</p>
        </div>
        <Button type="button" size="sm" variant="ghost" disabled={loading} onClick={onRefresh} aria-label="Refresh topic quests">
          {loading ? "Refreshing…" : "Refresh"}
        </Button>
      </div>
      <div className="divide-y divide-border-subtle">
        {loading && own.length === 0 ? (
          <div className="space-y-2 px-6 py-4" role="status" aria-label="Loading quests">
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-1.5 w-full" />
          </div>
        ) : (
          active.length === 0 && (
            <p className="px-6 py-4 text-caption text-text-tertiary">
              {past.length ? "No active quest for this topic." : "No quests for this topic yet."}
            </p>
          )
        )}
        {active.map((quest) => (
          <ActiveQuest key={quest.id} quest={quest} topic={topic} disabled={loading} onAdvance={advance} />
        ))}
        {past.length > 0 && <History quests={past} />}
      </div>
    </div>
  );
}
