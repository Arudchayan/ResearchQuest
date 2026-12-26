import * as Tabs from "@radix-ui/react-tabs";
import { useEffect } from "react";
import { useShallow } from "zustand/react/shallow";

import { isDemoMode } from "../../lib/supabase";
import { useAppStore } from "../../store/appStore";
import { useGamificationStore } from "../../store/gamificationStore";
import { requestAchievementGrant } from "../../utils/achievementGrant";
import { getLevelTitle, getXPForLevel, XP_REWARDS } from "../../utils/gamification";
import { ActivityHeatmap } from "../dashboard/ActivityHeatmap";
import { Dialog, DialogContent } from "../ui/Dialog";
import { Progress } from "../ui/Progress";
import { Section } from "../ui/Section";
import { ProfileAchievements } from "./ProfileAchievements";
import { ProfileDailyAllowance } from "./ProfileDailyAllowance";

interface ProfileDialogProps {
  open: boolean;
  onClose: () => void;
  onCloseAutoFocus?: (event: Event) => void;
}

const XP_PER_LEVEL = 500;

/** What earns points, in the words the rest of the app uses. */
const EARNING: [string, number][] = [
  ["Move an idea to its next stage", XP_REWARDS.ADVANCE_IDEA_STAGE],
  ["Finish a task", XP_REWARDS.COMPLETE_TASK],
  ["Start an idea", XP_REWARDS.CREATE_IDEA],
  ["Add a paper", XP_REWARDS.CREATE_PAPER],
  ["Record what a paper taught you", XP_REWARDS.ADD_PAPER_INSIGHTS],
  ["Write a note", XP_REWARDS.CREATE_NOTE],
  ["Focus for a minute, in sessions of 25 or more", XP_REWARDS.FOCUS_SESSION_MINUTE],
];

const plural = (n: number, noun: string) => `${n.toLocaleString()} ${noun}${n === 1 ? "" : "s"}`;

function Stat({ term, children }: { term: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-caption text-text-secondary">{term}</dt>
      <dd>{children}</dd>
    </div>
  );
}

export function ProfileDialog({ open, onClose, onCloseAutoFocus }: ProfileDialogProps) {
  const user = useAppStore((state) => state.user);
  const { freezeTokens, restDays, boost, boostLeft } = useGamificationStore(useShallow((state) => ({
    freezeTokens: state.streakFreezeTokens,
    restDays: state.restDays,
    boost: state.activeBoost,
    boostLeft: state.boostCountdown,
  })));
  const userId = user?.id;

  // Opening the profile asks the server to grant any badge already earned
  // (e.g. from activity before badges existed). Demo badges are local only.
  useEffect(() => {
    if (open && userId && !isDemoMode) void requestAchievementGrant(userId, { immediate: true });
  }, [open, userId]);

  const level = user?.current_level || 1;
  const totalXP = user?.total_xp || 0;
  const xpInLevel = totalXP % XP_PER_LEVEL;
  const saved = [
    freezeTokens > 0 && plural(freezeTokens, "streak freeze"),
    restDays > 0 && plural(restDays, "rest day"),
    boost && `${boost.label ?? "Focus boost"}${boostLeft ? `, ${boostLeft} left` : ""}`,
  ].filter(Boolean);
  const tab = "control-size rounded-control border border-transparent px-3 font-semibold text-text-secondary hover:bg-bg-elevated data-[state=active]:border-primary-500 data-[state=active]:bg-primary-50 data-[state=active]:text-text-primary";

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent
        title="Researcher profile"
        description={isDemoMode ? "Progress in the demo stays in this browser." : undefined}
        size="lg"
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <Tabs.Root defaultValue="overview" key={userId}>
          <Tabs.List aria-label="Profile sections" className="mb-4 flex flex-wrap gap-1">
            <Tabs.Trigger className={tab} value="overview">Overview</Tabs.Trigger>
            {user && <Tabs.Trigger className={tab} value="achievements">Achievements</Tabs.Trigger>}
          </Tabs.List>
          <Tabs.Content value="overview">
            <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-3">
              <Stat term="Level">{level}, {getLevelTitle(level)}</Stat>
              <Stat term="Streak">{plural(user?.current_streak || 0, "day")}, longest {user?.longest_streak || 0}</Stat>
              <Stat term="Total">{totalXP.toLocaleString()} XP</Stat>
              {saved.length > 0 && <Stat term="Saved up">{saved.join(" · ")}</Stat>}
            </dl>
            <div className="mt-4">
              <Progress label="Level Progress" value={xpInLevel} max={XP_PER_LEVEL} />
              <p className="mt-1 text-caption text-text-secondary">
                {xpInLevel} of {XP_PER_LEVEL} XP. Level {level + 1}, {getLevelTitle(level + 1)}, starts at {getXPForLevel(level).toLocaleString()} XP.
              </p>
            </div>
            {user && open && <ProfileDailyAllowance owner={user.id} totalXp={totalXP} />}
            {user && <div className="mt-6"><ActivityHeatmap owner={user.id} profile /></div>}
            <Section title="What earns XP" level={3} className="mt-6">
              <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
                {EARNING.map(([action, xp]) => (
                  <div key={action} className="flex justify-between gap-2">
                    <dt className="text-text-secondary">{action}</dt>
                    <dd className="shrink-0">{xp} XP</dd>
                  </div>
                ))}
              </dl>
            </Section>
          </Tabs.Content>
          {user && (
            <Tabs.Content value="achievements">
              {open && <ProfileAchievements owner={user.id} />}
            </Tabs.Content>
          )}
        </Tabs.Root>
      </DialogContent>
    </Dialog>
  );
}
