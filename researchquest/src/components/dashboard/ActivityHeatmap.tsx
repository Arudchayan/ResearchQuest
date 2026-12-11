import { useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { isDemoMode } from "../../lib/supabase";
import { useActivityStore } from "../../store/activityStore";
import { buildActivityGrid, type ActivityLog } from "../../utils/activity";

const DATE = new Intl.DateTimeFormat(undefined, {
  weekday: "short", day: "numeric", month: "short", year: "numeric",
});
const LEVELS = [
  "bg-bg-elevated border-border-moderate",
  "bg-primary-500/25 border-border-moderate",
  "bg-primary-500/50 border-border-moderate",
  "bg-primary-500/75 border-border-moderate",
  "bg-primary-500 border-border-moderate",
] as const;

const daysText = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

function HeatmapGrid({ logs, date }: { logs: ActivityLog[]; date: Date }) {
  const { days, current, longest, activeDays } = useMemo(() => buildActivityGrid(logs, date), [logs, date]);
  const hint = useId();
  const [cursor, setCursor] = useState(days.length - 1);
  const [hover, setHover] = useState<number | null>(null);
  const buttons = useRef<Array<HTMLButtonElement | null>>([]);
  const labels = days.map(({ date, xp, level }) =>
    `${DATE.format(date)}: ${xp.toLocaleString()} XP, level ${level} of 4`);
  const move = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const row = index % 7;
    const targets: Record<string, number> = {
      ArrowUp: row > 0 ? index - 1 : index,
      ArrowDown: row < 6 ? index + 1 : index,
      ArrowLeft: index - 7,
      ArrowRight: index + 7,
      Home: row,
      End: days.length - 7 + row,
    };
    const target = targets[event.key];
    if (target === undefined) return;
    event.preventDefault();
    buttons.current[target]?.focus();
  };

  return (
    <>
      <p className="text-small text-text-secondary">
        {daysText(activeDays)} with XP in the last 12 weeks.
        {" "}Current activity streak: <strong>{daysText(current)}</strong>.
        {" "}Longest in this period: <strong>{daysText(longest)}</strong>.
      </p>
      <p id={hint} className="sr-only">
        Use the arrow keys to explore each day. Activity levels range from zero to four.
      </p>
      <div data-activity-targets className="-mx-4 overflow-x-auto sm:mx-0">
        <div className="grid min-w-[288px] max-w-96 grid-flow-col auto-cols-[minmax(24px,1fr)] grid-rows-7">
          {days.map(({ key, level }, index) => (
            <button
              key={key}
              ref={(button) => { buttons.current[index] = button; }}
              type="button"
              tabIndex={index === cursor ? 0 : -1}
              aria-label={labels[index]}
              aria-describedby={hint}
              title={labels[index]}
              onKeyDown={(event) => move(event, index)}
              onFocus={() => { setHover(null); setCursor(index); }}
              onMouseEnter={() => setHover(index)}
              onMouseLeave={() => setHover(null)}
              onClick={() => setCursor(index)}
              className="grid h-[24px] min-w-[24px] place-items-center rounded-sm focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:-outline-offset-2"
            >
              <span aria-hidden="true" className={`size-4 rounded-sm border ${LEVELS[level]}`} />
            </button>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 text-caption text-text-secondary">
        <p aria-hidden="true">{labels[hover ?? cursor]}</p>
        <p>0 = no XP · 4 = 100+ XP</p>
      </div>
      {activeDays === 0 && <p className="text-small text-text-secondary">No activity recorded in this period yet.</p>}
    </>
  );
}

export function ActivityHeatmap({ owner, profile = false }: { owner: string; profile?: boolean }) {
  const heading = useId();
  const Heading = profile ? "h3" : "h2";
  const snapshot = useActivityStore((state) =>
    state.snapshot?.owner === owner ? state.snapshot : null);
  return (
    <section aria-labelledby={heading} className="min-w-0 space-y-3 rounded-surface border border-border-subtle bg-bg-surface p-4">
      <Heading id={heading} className="font-serif text-body-lg font-bold text-text-primary">
        Research activity
      </Heading>
      {isDemoMode && <p className="text-caption text-text-secondary">Demo workspace activity</p>}
      {snapshot?.status === "ready" ? (
        <>
          <HeatmapGrid logs={snapshot.logs} date={snapshot.date} />
          {snapshot.refreshFailed && (
            <p role="status" className="text-small text-text-secondary">
              Could not refresh. Showing the last loaded activity; switch back to this tab to retry.
            </p>
          )}
        </>
      ) : (
        <p role="status" className="text-small text-text-secondary">
          {snapshot?.status === "error" ? "Activity history is temporarily unavailable." : "Loading activity history…"}
        </p>
      )}
    </section>
  );
}
