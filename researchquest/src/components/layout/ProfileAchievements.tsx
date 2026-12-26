import { useEffect, useState } from "react";
import { isDemoMode, supabase } from "../../lib/supabase";
import { readDemoBadges } from "../../lib/demoSupabase";
import { achievementGrantSettled, onAchievementsGranted } from "../../utils/achievementGrant";
import { ACHIEVEMENT_CATALOGUE as catalogue } from "../../utils/achievements";
import { Button } from "../ui/button";

type Earned = { user_id: string; achievement_type: string; earned_at: string | null; xp_awarded: number | null };
type State = { status: "loading" } | { status: "error" } | { status: "ready"; earned: Map<string, Earned> };

export function ProfileAchievements({ owner }: { owner: string }) {
  const [state, setState] = useState<State>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (isDemoMode) {
      const earned = new Map(readDemoBadges(owner).map((type) => [type, {
        user_id: owner, achievement_type: type, earned_at: null, xp_awarded: null,
      }]));
      setState({ status: "ready", earned });
      return;
    }
    let active = true;
    // Read after the profile-open grant settles so newly earned badges show
    // as unlocked without a locked flash; a failed grant still reads rows.
    const request = achievementGrantSettled(owner).then(() => supabase.from("research_achievements")
      .select("user_id,achievement_type,earned_at,xp_awarded").eq("user_id", owner));
    void request.then(({ data, error }) => {
      if (!active) return;
      if (error || !data) {
        setState({ status: "error" });
        return;
      }
      const earned = new Map<string, Earned>();
      for (const row of data as Earned[]) {
        if (row.user_id === owner && catalogue.some(({ type }) => type === row.achievement_type)) {
          earned.set(row.achievement_type, row);
        }
      }
      setState({ status: "ready", earned });
    }, () => { if (active) setState({ status: "error" }); });
    return () => { active = false; };
  }, [owner, attempt]);

  useEffect(() => {
    if (isDemoMode) return;
    return onAchievementsGranted((userId) => {
      if (userId === owner) setAttempt((value) => value + 1);
    });
  }, [owner]);

  return <section aria-label="Achievements">
    <h3 className="mb-3 flex items-center gap-2 font-semibold">
      Achievements
      {state.status === "ready" && <span className="font-normal text-text-secondary">
        ({state.earned.size} / {catalogue.length} unlocked)
      </span>}
    </h3>
    {state.status === "loading" && <p role="status">Loading achievements…</p>}
    {state.status === "error" && <div className="space-y-2">
      <p role="alert">Could not load achievements.</p>
      <Button variant="outline" onClick={() => {
        setState({ status: "loading" });
        setAttempt((value) => value + 1);
      }}>Retry achievements</Button>
    </div>}
    {state.status === "ready" && <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
      {catalogue.map((achievement) => {
        const earned = state.earned.get(achievement.type);
        const date = earned?.earned_at ? new Date(earned.earned_at) : undefined;
        return <article key={achievement.type}
          aria-label={`${achievement.title} - ${earned ? "Unlocked" : "Locked"}`}
          className={`rounded-surface border p-3 ${earned ? "border-border-moderate" : "border-border-subtle bg-bg-base"}`}>
          <div className="text-caption text-text-secondary">{earned ? "Unlocked" : "Locked"}</div>
          <h4 className="font-semibold">{achievement.title}</h4>
          <p className="text-text-secondary">{earned ? achievement.description : `To unlock: ${achievement.rule}`}</p>
          <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-caption text-text-secondary">
            {!isDemoMode && (earned ? (Number.isInteger(earned.xp_awarded) && <span>{earned.xp_awarded} XP awarded</span>)
              : <span>{achievement.xp} XP when unlocked</span>)}
            {date && Number.isFinite(date.valueOf()) && <time dateTime={date.toISOString()}>
              {date.toLocaleDateString()}
            </time>}
          </div>
        </article>;
      })}
    </div>}
  </section>;
}
