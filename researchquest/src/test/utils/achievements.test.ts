import { describe, expect, it } from "vitest";
import {
  ACHIEVEMENT_CATALOGUE,
  ACHIEVEMENT_CATALOGUE_VERSION,
  eligibleAchievements,
  type AchievementCounts,
} from "../../utils/achievements";
import { ACHIEVEMENTS } from "../../utils/gamification";

const zero: AchievementCounts = {
  papers: 0, insight_papers: 0, notes: 0, tasks_completed: 0, focus_sessions: 0, active_days: 0, streak: 0,
};

describe("achievement catalogue", () => {
  it("is a versioned list of 10-15 unique badges with rule text", () => {
    expect(ACHIEVEMENT_CATALOGUE_VERSION).toBe(2);
    expect(ACHIEVEMENT_CATALOGUE.length).toBeGreaterThanOrEqual(10);
    expect(ACHIEVEMENT_CATALOGUE.length).toBeLessThanOrEqual(15);
    expect(new Set(ACHIEVEMENT_CATALOGUE.map(({ type }) => type)).size).toBe(ACHIEVEMENT_CATALOGUE.length);
    for (const badge of ACHIEVEMENT_CATALOGUE) {
      expect(badge.type).toMatch(/^[a-z0-9_]{1,50}$/);
      expect(badge.rule.trim()).not.toBe("");
      expect(Number.isInteger(badge.xp) && badge.xp > 0).toBe(true);
      expect(badge.ruleKey.min).toBeGreaterThan(0);
    }
  });

  it("keeps the five award_achievement_xp badges unchanged", () => {
    for (const legacy of Object.values(ACHIEVEMENTS)) {
      expect(ACHIEVEMENT_CATALOGUE.find(({ type }) => type === legacy.type)).toMatchObject(legacy);
    }
  });

  it("unlocks each badge exactly at its threshold", () => {
    expect(eligibleAchievements(zero)).toEqual([]);
    for (const badge of ACHIEVEMENT_CATALOGUE) {
      const { key, min } = badge.ruleKey;
      expect(eligibleAchievements({ ...zero, [key]: min - 1 })).not.toContain(badge.type);
      expect(eligibleAchievements({ ...zero, [key]: min })).toContain(badge.type);
    }
  });
});
