import { logger } from "../../utils/logger";
import { useEffect, useState, useMemo } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Trophy, X, Flame, Star, Medal, Award, Calendar } from "lucide-react";
import { useAppStore } from "../../store/appStore";
import { supabase } from "../../lib/supabase";
import {
  ACHIEVEMENTS,
  getLevelTitle,
} from "../../utils/gamification";
import type { Achievement } from "../../types/database";
import { ActivityHeatmap } from "../dashboard/ActivityHeatmap";
import { Skeleton } from "../../components/ui/Skeleton";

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

  const [earnedAchievements, setEarnedAchievements] = useState<Set<string>>(
    new Set(),
  );
  const [achievementDates, setAchievementDates] = useState<
    Record<string, string>
  >({});
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (open && user) {
      fetchAchievements();
    }
  }, [open, user]);

  const fetchAchievements = async () => {
    if (!user) return;
    setLoading(true);

    try {
      const { data, error } = await supabase
        .from("research_achievements")
        .select("*")
        .eq("user_id", user.id);

      if (error) throw error;

      const earned = new Set<string>();
      const dates: Record<string, string> = {};

      data?.forEach((a: Achievement) => {
        earned.add(a.achievement_type);
        dates[a.achievement_type] = a.earned_at;
      });

      setEarnedAchievements(earned);
      setAchievementDates(dates);
    } catch (err) {
      logger.error("Failed to fetch achievements", err);
    } finally {
      setLoading(false);
    }
  };

  const currentLevel = user?.current_level || 1;
  const totalXP = user?.total_xp || 0;
  const xpInLevel = totalXP % 500; // Assuming 500 XP per level as per gamification.ts
  const progressPercent = Math.min(100, (xpInLevel / 500) * 100);

  const allAchievements = useMemo(() => {
    return Object.values(ACHIEVEMENTS);
  }, []);

  const AchievementsSkeleton = () => (
    <>
      {Array.from({ length: 6 }).map((_, i) => (
        <div
          key={i}
          className="p-4 rounded-xl border border-border-subtle bg-bg-base/50 space-y-3"
        >
          <div className="flex items-center gap-3">
            <Skeleton className="w-10 h-10 rounded-lg shrink-0" />
            <div className="space-y-2 flex-1">
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-3 w-1/2" />
            </div>
          </div>
          <Skeleton className="h-12 w-full rounded-md" />
          <div className="flex justify-between pt-2">
            <Skeleton className="h-3 w-12" />
            <Skeleton className="h-3 w-20" />
          </div>
        </div>
      ))}
    </>
  );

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

          <div className="space-y-6 p-4 sm:space-y-8 sm:p-6">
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
                  <Award className="h-4 w-4 text-purple" />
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

            {user && <ActivityHeatmap owner={user.id} profile />}

            {/* Achievements Section */}
            <section>
              <h3 className="text-lg font-semibold text-text-primary mb-4 flex items-center gap-2">
                <Medal className="w-5 h-5 text-primary-500" />
                Achievements
                <span className="text-sm font-normal text-text-tertiary ml-2">
                  ({earnedAchievements.size} / {allAchievements.length}{" "}
                  unlocked)
                </span>
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {loading ? (
                  <AchievementsSkeleton />
                ) : (
                  allAchievements.map((achievement) => {
                    const isUnlocked = earnedAchievements.has(achievement.type);
                    const earnedDate = achievementDates[achievement.type];

                    return (
                      <article
                        key={achievement.type}
                        aria-label={`${achievement.title} - ${isUnlocked ? "Unlocked" : "Locked"}`}
                        className={`relative p-4 rounded-xl border transition-all duration-200 ${
                          isUnlocked
                        ? "bg-bg-surface border-border-moderate shadow-sm"
                            : "bg-bg-base/50 border-border-subtle opacity-70 grayscale-[0.5]"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3 mb-2">
                          <div
                            className={`p-2 rounded-lg ${
                              isUnlocked
                                ? "bg-primary-100 text-primary-600 dark:bg-primary-900/30 dark:text-primary-400"
                                : "bg-bg-elevated text-text-tertiary"
                            }`}
                          >
                            <Medal className="w-5 h-5" />
                          </div>
                          {isUnlocked && (
                            <span className="text-xs font-bold px-2 py-1 rounded-full bg-success-bg text-success border border-success/20">
                              Unlocked
                            </span>
                          )}
                        </div>

                        <h4
                          className={`font-bold mb-1 ${isUnlocked ? "text-text-primary" : "text-text-secondary"}`}
                        >
                          {achievement.title}
                        </h4>
                        <p className="text-sm text-text-secondary mb-3 line-clamp-2">
                          {achievement.description}
                        </p>

                        <div className="flex items-center justify-between text-caption pt-3 border-t border-border-subtle/50">
                          <span
                            className={`font-semibold ${isUnlocked ? "text-primary-500" : "text-text-tertiary"}`}
                          >
                            +{achievement.xp} XP
                          </span>
                          {isUnlocked && earnedDate && (
                            <span className="text-text-tertiary flex items-center gap-1">
                              <Calendar className="w-3 h-3" />
                              {new Date(earnedDate).toLocaleDateString()}
                            </span>
                          )}
                        </div>
                      </article>
                    );
                  })
                )}
              </div>
            </section>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
