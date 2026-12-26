import * as Dialog from "@radix-ui/react-dialog";
import * as Tabs from "@radix-ui/react-tabs";
import { Trophy, X, Flame, Star, Award } from "lucide-react";
import { useEffect } from "react";
import { isDemoMode } from "../../lib/supabase";
import { useAppStore } from "../../store/appStore";
import { requestAchievementGrant } from "../../utils/achievementGrant";
import { getLevelTitle } from "../../utils/gamification";
import { ActivityHeatmap } from "../dashboard/ActivityHeatmap";
import { ProfileAchievements } from "./ProfileAchievements";
import { ProfileDailyAllowance } from "./ProfileDailyAllowance";

interface ProfileDialogProps {
  open: boolean;
  onClose: () => void;
  onCloseAutoFocus?: (event: Event) => void;
}

export function ProfileDialog({ open, onClose, onCloseAutoFocus }: ProfileDialogProps) {
  // ⚡ PERFORMANCE OPTIMIZATION:
  // Using a direct selector for a single property instead of subscribing to the entire store.
  // This prevents ProfileDialog from unnecessarily re-rendering on other state changes.
  const user = useAppStore((state) => state.user);
  const userId = user?.id;

  // Opening the profile asks the server to grant any badge already earned
  // (e.g. from activity before badges existed). Demo badges are local only.
  useEffect(() => {
    if (open && userId && !isDemoMode) void requestAchievementGrant(userId, { immediate: true });
  }, [open, userId]);

  const currentLevel = user?.current_level || 1;
  const totalXP = user?.total_xp || 0;
  const xpInLevel = totalXP % 500; // Assuming 500 XP per level as per gamification.ts
  const progressPercent = Math.min(100, (xpInLevel / 500) * 100);
  const profileTab = "rounded-control px-3 py-2 text-sm font-semibold text-text-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500 data-[state=active]:bg-bg-base data-[state=active]:text-text-primary";

  return (
    <Dialog.Root open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-tooltip bg-overlay backdrop-blur-xs animate-in fade-in duration-fast" />
        <Dialog.Content onCloseAutoFocus={onCloseAutoFocus} className="fixed left-1/2 top-1/2 z-tooltip max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-4xl -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-surface border border-border-subtle bg-bg-surface shadow-lg outline-hidden animate-in zoom-in-95 duration-fast">
          {/* Header */}
          <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-border-subtle bg-bg-elevated px-4 py-4 sm:px-6">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control bg-primary-500 text-bg-surface shadow-sm">
                <Trophy className="w-5 h-5" />
              </div>
              <div>
                <Dialog.Title className="text-xl font-bold text-text-primary">
                  Researcher profile
                </Dialog.Title>
                <Dialog.Description className="text-sm text-text-secondary">
                  Your progress, stats, and badges
                </Dialog.Description>
              </div>
            </div>
            <Dialog.Close asChild>
              <button
                className="p-2 rounded-full text-text-secondary hover:text-text-primary hover:bg-bg-base transition-colors"
                aria-label="Close profile"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </Dialog.Close>
          </div>

          <Tabs.Root defaultValue="overview" key={user?.id} className="p-4 sm:p-6">
            <Tabs.List aria-label="Profile sections" className="mb-4 flex flex-wrap gap-2 border-b border-border-subtle pb-2">
              <Tabs.Trigger className={profileTab} value="overview">Overview</Tabs.Trigger>
              {user && <Tabs.Trigger className={profileTab} value="achievements">Achievements</Tabs.Trigger>}
            </Tabs.List>
            <Tabs.Content value="overview" className="space-y-6 sm:space-y-8">
            {/* Stats Section */}
            <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* Level Card */}
              <div className="flex flex-col gap-3 rounded-surface border border-border-subtle bg-bg-base p-4">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-text-secondary">
                    Current Rank
                  </span>
                  <Star className="h-4 w-4 fill-warning text-warning" />
                </div>
                <div>
                  <div className="text-2xl font-bold text-text-primary">
                    {getLevelTitle(currentLevel)}
                  </div>
                  <div className="text-sm text-text-tertiary">
                    Level {currentLevel}
                  </div>
                </div>
                <div className="mt-auto pt-2 space-y-1">
                  <div className="flex justify-between text-caption text-text-secondary">
                    <span>{xpInLevel} XP</span>
                    <span>500 XP</span>
                  </div>
                  <div
                    className="h-2 bg-bg-elevated rounded-full overflow-hidden"
                    role="progressbar"
                    aria-valuenow={xpInLevel}
                    aria-valuemin={0}
                    aria-valuemax={500}
                    aria-label="Level Progress"
                  >
                    <div
                      className="h-full bg-primary-500 transition-all duration-500"
                      style={{ width: `${progressPercent}%` }}
                    />
                  </div>
                </div>
              </div>

              {/* Streak Card */}
              <div className="flex flex-col gap-3 rounded-surface border border-border-subtle bg-bg-base p-4">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-text-secondary">
                    Consistency
                  </span>
                  <Flame className="h-4 w-4 fill-warning text-warning" />
                </div>
                <div>
                  <div className="text-2xl font-bold text-text-primary">
                    {user?.current_streak || 0} Days
                  </div>
                  <div className="text-sm text-text-tertiary">
                    Current Streak
                  </div>
                </div>
                <div className="mt-auto text-caption text-text-secondary">
                  Longest streak:{" "}
                  <span className="font-semibold">
                    {user?.longest_streak || 0} days
                  </span>
                </div>
              </div>

              {/* Total XP Card */}
              <div className="flex flex-col gap-3 rounded-surface border border-border-subtle bg-bg-base p-4">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-text-secondary">
                    Lifetime Impact
                  </span>
                  <Award className="h-4 w-4 text-text-secondary" />
                </div>
                <div>
                  <div className="text-2xl font-bold text-text-primary">
                    {totalXP.toLocaleString()} XP
                  </div>
                  <div className="text-sm text-text-tertiary">
                    Total Experience
                  </div>
                </div>
                <div className="mt-auto text-caption text-text-secondary">
                  Keep creating to level up
                </div>
              </div>
            </section>

            {user && open && <ProfileDailyAllowance owner={user.id} totalXp={totalXP} />}

            {user && <ActivityHeatmap owner={user.id} profile />}

            </Tabs.Content>
            {user && (
              <Tabs.Content value="achievements">
                {open && <ProfileAchievements owner={user.id} />}
              </Tabs.Content>
            )}
          </Tabs.Root>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
