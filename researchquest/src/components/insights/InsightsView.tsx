import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type Ref } from "react";
import { useShallow } from "zustand/react/shallow";
import { useLibraryStore } from "../../store/libraryStore";
import { useTasksStore } from "../../store/tasksStore";
import { useTopicsStore } from "../../store/topicsStore";
import {
  aggregateInsights, INSIGHT_RANGES, insightStart,
  type FocusInsightRow, type InsightRange,
} from "../../utils/insights";
import { parseDateInput, todayKey } from "../../utils/time";
import { PageHeader } from "../ui/PageHeader";
import { readFocusHistory, readFocusTopicBreakdown } from "./focusHistory";
import { FocusWeekBreakdown } from "./FocusWeekBreakdown";

type Point = { id?: string; label: string; value: number };
type FocusSnapshot = {
  key: string;
  rows: FocusInsightRow[];
  failed: boolean;
};

type FocusTopicsSnapshot = {
  source: FocusSnapshot;
  attempt: number;
  rows: FocusInsightRow[] | null;
};

const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
const noFocus: FocusInsightRow[] = [];

function Chart({ title, summary, values, unit = "Count", summaryRef, headingRef }: {
  title: string; summary: string; values: Point[]; unit?: string; summaryRef?: Ref<HTMLElement>; headingRef?: Ref<HTMLHeadingElement>;
}) {
  const heading = useId();
  const max = values.reduce((largest, point) => Math.max(largest, point.value), 0);
  return (
    <section aria-labelledby={heading} className="min-w-0 rounded-lg border border-border-subtle bg-bg-surface p-4">
      <h2 id={heading} ref={headingRef} tabIndex={headingRef ? -1 : undefined} className="font-serif text-lg font-bold">{title}</h2>
      <p className="mt-1 text-sm text-text-secondary">{summary}</p>
      {max > 0 ? (
        <div aria-hidden="true" className="mt-4">
          <div className="flex h-24 items-end gap-0.5 border-b border-border-subtle">
            {values.map(({ id, label, value }) => (
              <svg key={id ?? label} viewBox="0 0 1 100" preserveAspectRatio="none" className="h-full min-w-0 flex-1 text-primary-500">
                <rect x="0" y={100 - value / max * 100} width="1" height={value / max * 100} fill="currentColor" />
              </svg>
            ))}
          </div>
          <div className="mt-1 flex justify-between gap-1 text-xs text-text-secondary">
            {values.length <= 5
              ? values.map(({ id, label, value }) => (
                <span key={id ?? label} className="min-w-0 flex-1 break-words text-center">
                  {label}<br />{number.format(value)}
                </span>
              ))
              : <><span>{values[0]?.label}</span><span>{values[values.length - 1]?.label}</span></>}
          </div>
        </div>
      ) : <p className="mt-4 text-sm text-text-secondary">No activity to show.</p>}
      {values.length > 0 && (
        <details className="mt-3 text-sm">
          <summary ref={summaryRef} className="min-h-8 cursor-pointer rounded py-1 text-text-primary focus-visible:outline-2 focus-visible:outline-focus">
            Data table <span className="sr-only">for {title}</span>
          </summary>
          <table className="mt-2 w-full text-left">
            <caption className="sr-only">{title}</caption>
            <thead><tr><th scope="col">Label</th><th scope="col" className="text-right">{unit}</th></tr></thead>
            <tbody>
              {values.map(({ id, label, value }) => (
                <tr key={id ?? label} className="border-t border-border-subtle">
                  <th scope="row" className="break-words py-1 pr-3 font-normal">{label}</th>
                  <td className="py-1 text-right tabular-nums">{number.format(value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </section>
  );
}

function FocusTopicStatus({ failed, loading, onRetry, retryRef }: {
  failed: boolean; loading: boolean; onRetry: () => void; retryRef: Ref<HTMLButtonElement>;
}) {
  const heading = useId();
  return (
    <section aria-labelledby={heading} className="rounded-lg border border-border-subtle p-4">
      <h2 id={heading} className="font-serif text-lg font-bold">Focus by topic</h2>
      <p role="status" className="mt-1 text-sm text-text-secondary">
        {loading ? "Loading focus by topic…" : "Couldn’t load the focus topic breakdown."}
      </p>
      {failed && (
        <button ref={retryRef} type="button" aria-disabled={loading} onClick={() => { if (!loading) onRetry(); }} className="min-h-10 rounded px-2 underline focus-visible:outline-2 focus-visible:outline-focus">
          Retry focus topic breakdown
        </button>
      )}
    </section>
  );
}

export default function InsightsView({ owner }: { owner: string | undefined }) {
  const [weeks, setWeeks] = useState<InsightRange>(12);
  // An owner transition retires both history and selection, including A → B → A.
  return <OwnerInsights key={owner} owner={owner} weeks={weeks} setWeeks={setWeeks} />;
}

function OwnerInsights({ owner, weeks, setWeeks }: {
  owner: string | undefined; weeks: InsightRange; setWeeks: (range: InsightRange) => void;
}) {
  const { notes, ideas, papers } = useLibraryStore(useShallow(({ notes, ideas, papers }) => ({ notes, ideas, papers })));
  const tasks = useTasksStore((state) => state.tasks);
  const topics = useTopicsStore((state) => state.topics);
  const [day, setDay] = useState(() => todayKey());
  const [retry, setRetry] = useState(0);
  const [snapshot, setSnapshot] = useState<FocusSnapshot | null>(null);
  const [topicRetry, setTopicRetry] = useState(0);
  const [topicSnapshot, setTopicSnapshot] = useState<FocusTopicsSnapshot | null>(null);
  const retryButton = useRef<HTMLButtonElement>(null);
  const topicSummary = useRef<HTMLElement>(null);
  const topicHeading = useRef<HTMLHeadingElement>(null);
  const focusAfterRetry = useRef<FocusSnapshot | null>(null);
  const now = useMemo(() => parseDateInput(day)!, [day]);
  const key = JSON.stringify([owner, day, weeks, retry]);

  useEffect(() => {
    const updateDay = () => setDay(todayKey());
    // Also catch a tab that was suspended over midnight.
    const interval = window.setInterval(updateDay, 30_000);
    window.addEventListener("focus", updateDay);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", updateDay);
    };
  }, []);

  useEffect(() => {
    if (!owner) return;
    const controller = new AbortController();
    const end = new Date(now);
    end.setDate(end.getDate() + 1);
    void readFocusHistory(owner, insightStart(now, weeks), end, controller.signal).then(
      (rows) => {
        if (!controller.signal.aborted) setSnapshot({ key, rows, failed: false });
      },
      () => {
        if (!controller.signal.aborted) setSnapshot({ key, rows: [], failed: true });
      },
    );
    return () => controller.abort();
  }, [owner, now, weeks, key]);

  const focus = snapshot?.key === key ? snapshot : null;
  const refreshing = !focus && snapshot !== null && !snapshot.failed;
  const topicResult = topicSnapshot?.source === focus ? topicSnapshot : null;
  const topicRows = topicResult?.attempt === topicRetry ? topicResult.rows : null;

  useEffect(() => {
    if (!owner || !focus || focus.failed) return;
    const controller = new AbortController();
    const finish = (rows: FocusInsightRow[] | null) => {
      if (controller.signal.aborted) return;
      // Only replace focus still held by Retry, not focus the user moved elsewhere.
      if (rows && retryButton.current && document.activeElement === retryButton.current) {
        focusAfterRetry.current = focus;
      }
      setTopicSnapshot({ source: focus, attempt: topicRetry, rows });
    };
    void readFocusTopicBreakdown(owner, focus.rows, controller.signal).then(finish, () => finish(null));
    return () => controller.abort();
  }, [owner, focus, topicRetry]);

  useLayoutEffect(() => {
    if (!topicRows || focusAfterRetry.current !== focus) return;
    focusAfterRetry.current = null;
    // Commit removed the focused button; don't override a different focused element.
    if (document.activeElement === document.body) {
      (topicSummary.current ?? topicHeading.current)?.focus();
    }
  }, [focus, topicRows]);

  const data = useMemo(() => aggregateInsights({
    papers: papers.filter((row) => row.user_id === owner),
    notes: notes.filter((row) => row.user_id === owner),
    ideas: ideas.filter((row) => row.user_id === owner),
    tasks: tasks.filter((row) => row.user_id === owner),
    topics: topics.filter((row) => row.user_id === owner),
    focus: topicRows ?? focus?.rows ?? noFocus,
  }, weeks, now), [owner, papers, notes, ideas, tasks, topics, focus, topicRows, weeks, now]);

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title="Insights" description="See how your research activity changes over time." />
      <div className="space-y-4 p-4 sm:p-6">
        <label className="flex w-fit flex-wrap items-center gap-2 text-sm font-medium">
          Weekly date range
          <select value={weeks} onChange={(event) => {
            const value = INSIGHT_RANGES.find((range) => String(range) === event.target.value);
            if (value) setWeeks(value);
          }} className="min-h-10 rounded border border-border-subtle bg-bg-surface px-2 text-text-primary focus-visible:outline-2 focus-visible:outline-focus">
            {INSIGHT_RANGES.map((range) => <option key={range} value={range}>Last {range} weeks</option>)}
          </select>
        </label>
        <p className="text-sm text-text-secondary">Library and task charts count only the records loaded in this workspace. Load older library records to include them.</p>
        <div className="grid gap-4 md:grid-cols-2">
          <Chart title="Papers added" summary="Last 12 calendar months, including this month." values={data.month} />
          <Chart title="Paper reading status" summary="Current status of loaded papers, not a reading history." values={data.status} />
          <Chart title="Notes created" summary="By week, using local dates. Table labels show the start of each week." values={data.week.map(({ label, notes }) => ({ label, value: notes }))} />
          <Chart title="Ideas created" summary="By week, using local dates." values={data.week.map(({ label, ideas }) => ({ label, value: ideas }))} />
          <Chart title="Idea stages" summary="Current stage of loaded ideas." values={data.stages} />
          <Chart title="Completed tasks by last update" summary="Tasks do not store a completion date. These weeks use the last edit date of tasks currently marked complete." values={data.week.map(({ label, tasks }) => ({ label, value: tasks }))} />
          {focus && !focus.failed && (
            <Chart title="Focus time" summary="Minutes from completed sessions by week, using local dates." unit="Minutes" values={data.week.map(({ label, focusSeconds }) => ({ label, value: focusSeconds / 60 }))} />
          )}
          {/* Keep the same selector mounted during a same-owner refresh. Old
              totals remain hidden; focus never needs to be stolen back. */}
          <FocusWeekBreakdown rows={focus && !focus.failed ? focus.rows : null} refreshing={refreshing} now={now} range={weeks} />
          {focus && !focus.failed ? (
            topicRows ? (
              <Chart title="Focus by topic" summaryRef={topicSummary} headingRef={topicHeading} summary="Top five loaded topics by minutes. Uses current topic links for focused notes and papers. A session can count under more than one topic." unit="Minutes" values={data.focusTopics.map(({ id, label, seconds }) => ({ id, label, value: seconds / 60 }))} />
            ) : (
              <FocusTopicStatus
                retryRef={retryButton}
                failed={topicResult !== null && topicResult.rows === null}
                loading={topicResult?.attempt !== topicRetry}
                onRetry={() => setTopicRetry((attempt) => attempt + 1)}
              />
            )
          ) : focus?.failed ? (
            <div role="status" className="rounded-lg border border-border-subtle p-4">
              <p>Couldn’t load focus history.</p>
              <button type="button" onClick={() => setRetry((attempt) => attempt + 1)} className="min-h-10 rounded px-2 underline focus-visible:outline-2 focus-visible:outline-focus">Retry focus history</button>
            </div>
          ) : refreshing ? null : <p role="status" className="text-sm text-text-secondary">Loading focus history…</p>}
        </div>
      </div>
    </div>
  );
}
