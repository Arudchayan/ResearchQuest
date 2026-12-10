import { describe, expect, it } from "vitest";
import { displayedResearchGoalProgress, prepareResearchGoal, researchGoalDaysRemaining } from "../../utils/researchGoals";

const input = { title: "  Read papers  ", description: "  ", targetValue: 30, targetDate: "2028-02-29", progress: 4, source: "manual" as const };

describe("research goal fields", () => {
  it("normalizes a valid optional description and calendar deadline", () => {
    expect(prepareResearchGoal(input).fields).toMatchObject({
      title: "Read papers", description: null, target_value: 30, target_date: "2028-02-29", progress: 4,
    });
  });

  it.each(["1999-12-31", "2027-02-29", "2028-02-30", "2027-2-01"])("rejects invalid or out-of-range day %s", targetDate => {
    expect(prepareResearchGoal({ ...input, targetDate }).error).toBeTruthy();
  });

  it.each([0, 10001, 1.5, NaN])("rejects invalid target %s", targetValue => {
    expect(prepareResearchGoal({ ...input, targetValue }).error).toBeTruthy();
  });

  it("does not save a manual draft count as linked progress", () => {
    expect(prepareResearchGoal({ ...input, source: "notes_created" }).fields).toMatchObject({ progress: 0, progress_source: "notes_created" });
  });

  it("distinguishes an unavailable linked counter from a confirmed zero", () => {
    const goal = { progress: 0, progress_source: "papers_added" as const };
    expect(displayedResearchGoalProgress(goal, {})).toBeNull();
    expect(displayedResearchGoalProgress(goal, { papers_added: 0 })).toBe(0);
  });

  it("counts calendar days across month and daylight-saving boundaries", () => {
    expect(researchGoalDaysRemaining("2027-03-29", "2027-03-27")).toBe(2);
    expect(researchGoalDaysRemaining("2027-03-27", "2027-03-29")).toBe(-2);
    expect(researchGoalDaysRemaining(null, "2027-03-29")).toBeNull();
  });
});
