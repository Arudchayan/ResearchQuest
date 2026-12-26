import { useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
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
  const [selectedDate, setSelectedDate] = useState(days[days.length - 1].key);
  const [hoverDate, setHoverDate] = useState<string | null>(null);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const detachedFocus = useRef<string | null>(null);
  // Calendar keys survive a rolling-window shift. Clamp only dates that have
  // expired (or lie beyond the new end after a local clock correction).
  const selectedIndex = days.findIndex((day) => day.key === selectedDate);
  const cursor = selectedIndex >= 0 ? selectedIndex : selectedDate < days[0].key ? 0 : days.length - 1;
  const cursorDate = days[cursor].key;
  if (selectedDate !== cursorDate) setSelectedDate(cursorDate);
  const hover = hoverDate === null ? -1 : days.findIndex((day) => day.key === hoverDate);
  if (hoverDate !== null && hover < 0) setHoverDate(null);

  useLayoutEffect(() => {
    const previous = detachedFocus.current;
    detachedFocus.current = null;
    // A keyed cell that survives retains its DOM focus. If the focused cell
    // was actually removed, recover the roving stop before paint; never
    // move focus away from another control.
    if (previous && !buttons.current.has(previous) && document.activeElement === document.body) {
      buttons.current.get(cursorDate)?.focus();
    }
  });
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
    const targetDate = days[target]?.key;
    if (targetDate) buttons.current.get(targetDate)?.focus();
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
      <div data-activity-targets className="-mx-4 overflow-x-auto sm:mx-0" onMouseLeave={() => setHoverDate(null)}>
        <div className="grid min-w-[288px] max-w-96 grid-flow-col auto-cols-[minmax(24px,1fr)] grid-rows-7">
          {days.map(({ key, level }, index) => (
            <button
              key={key}
              ref={(button) => {
                if (button) buttons.current.set(key, button);
                else {
                  if (buttons.current.get(key) === document.activeElement) detachedFocus.current = key;
                  buttons.current.delete(key);
                }
              }}
              type="button"
              tabIndex={index === cursor ? 0 : -1}
              aria-label={labels[index]}
              aria-describedby={hint}
              title={labels[index]}
              onKeyDown={(event) => move(event, index)}
              onFocus={() => { setHoverDate(null); setSelectedDate(key); }}
              // Layout can synthesize enter/leave events without pointer movement.
              // Only a real move chooses another date; leave the grid clears it.
              onMouseMove={() => setHoverDate(key)}
              onClick={() => { setHoverDate(null); setSelectedDate(key); }}
              className="grid h-[24px] min-w-[24px] place-items-center rounded-sm focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:-outline-offset-2"
            >
              <span aria-hidden="true" className={`size-4 rounded-sm border ${LEVELS[level]}`} />
            </button>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 text-caption text-text-secondary">
        <p aria-hidden="true">{labels[hover >= 0 ? hover : cursor]}</p>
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
          <HeatmapGrid key={snapshot.owner} logs={snapshot.logs} date={snapshot.date} />
          {snapshot.refreshing && (
            <p role="status" className="text-small text-text-secondary">
              Refreshing activity history. Showing the last loaded activity while it loads.
            </p>
          )}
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
