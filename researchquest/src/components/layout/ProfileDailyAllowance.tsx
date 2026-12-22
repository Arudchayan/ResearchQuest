import { useEffect, useState } from "react";
import { isDemoMode, supabase } from "../../lib/supabase";
import { ACTIVITIES, remainingAllowance, type AllowanceEvent } from "../../utils/dailyAllowance";
import { XP_DAILY_CAPS } from "../../utils/gamification";
import { todayKey } from "../../utils/time";

type Remaining = Map<string, number> | null | undefined;
const demoOrUndefined = (): Remaining => (isDemoMode ? null : undefined);

/** Server-reported daily XP allowance; refreshes when `total_xp` changes. */
export function ProfileDailyAllowance({ owner, totalXp }: { owner: string; totalXp: number }) {
  const [remaining, setRemaining] = useState<Remaining>(demoOrUndefined());
  const [day, setDay] = useState(todayKey());

  useEffect(() => {
    // The demo workspace has no XP ledger, so there is nothing to report.
    if (isDemoMode) return;
    let active = true;
    const today = todayKey();
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    void Promise.resolve(supabase.from("xp_events").select("action,xp,local_day,created_at")
      .eq("user_id", owner).or(`local_day.eq.${today},created_at.gte.${since}`))
      .then(({ data, error }) => {
        if (!active) return;
        setDay(today);
        setRemaining(error || !Array.isArray(data) ? null : remainingAllowance(data as AllowanceEvent[], today, Date.now()));
      }, () => { if (active) setRemaining(null); });
    return () => { active = false; };
  }, [owner, totalXp]);

  return <section aria-label="Daily XP allowance" className="rounded-surface border border-border-subtle bg-bg-base p-4">
    <h3 className="text-sm font-semibold text-text-secondary">Daily XP allowance</h3>
    <p className="mb-3 text-caption text-text-tertiary">
      Each activity credits up to a daily limit. Remaining credit for <time dateTime={day}>{day}</time>:
    </p>
    <dl className="grid grid-cols-1 gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
      {ACTIVITIES.map(([action, label]) => {
        const left = remaining?.get(action);
        const text = remaining === undefined ? "Checking…" : left === undefined ? "Unavailable" : `${left} of ${XP_DAILY_CAPS[action]} XP left`;
        return <div key={action} className="flex justify-between gap-2">
          <dt className="text-text-secondary">{label}</dt>
          <dd className="font-semibold text-text-primary">
            {text}
          </dd>
        </div>;
      })}
    </dl>
  </section>;
}
