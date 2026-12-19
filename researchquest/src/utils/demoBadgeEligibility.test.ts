import { describe, expect, it } from "vitest";
import { demoBadgeEligibility as badges } from "./demoBadgeEligibility";

const a = { user_id: "a" };
const b = { user_id: "b" };
const now = new Date(2026, 10, 1, 9);
const many = (n: number, row: Record<string, unknown>) => Array.from({ length: n }, () => ({ ...row }));
const days = ["2026-10-25","2026-10-26","2026-10-27","2026-10-28","2026-10-29","2026-10-30","2026-10-31"];

describe("demo badge eligibility", () => {
  it("counts the first owned paper only", () => {
    expect(badges({ papers: [b] }, "a", now)).toEqual([]);
    expect(badges({ papers: [a, b] }, "a", now)).toEqual(["first_paper"]);
  });
  it("counts exactly fifty owned notes", () => {
    expect(badges({ notes: [...many(49, a), b] }, "a", now)).toEqual([]);
    expect(badges({ notes: many(50, a) }, "a", now)).toEqual(["note_master"]);
  });
  it("counts only completed owned tasks", () => {
    const tasks = [...many(24, {...a, completed: true}), {...a, completed: false}, {...b, completed: true}];
    expect(badges({tasks}, "a", now)).toEqual([]);
    expect(badges({tasks: [...tasks, {...a, completed: true}]}, "a", now)).toEqual(["task_warrior"]);
  });
  it("requires ten owned papers with non-blank insights", () => {
    const papers = [...many(9, {...a, key_insights: " note "}), {...a, key_insights: "  "}, {...b, key_insights: "note"}];
    expect(badges({papers}, "a", now)).toEqual(["first_paper"]);
    expect(badges({papers: [...papers, {...a, key_insights: "new"}]}, "a", now)).toEqual(["first_paper","insight_collector"]);
  });
  it("counts calendar dates across DST, but not gaps or another owner's activity", () => {
    const daily_logs = days.map(date => ({...a, date}));
    expect(badges({daily_logs}, "a", now)).toEqual(["research_streak_7"]);
    expect(badges({daily_logs}, "b", now)).toEqual([]);
    expect(badges({daily_logs: daily_logs.filter((_, i) => i !== 3)}, "a", now)).toEqual([]);
    expect(badges({daily_logs: [...daily_logs.slice(1), daily_logs[1]]}, "a", now)).toEqual([]);
    expect(badges({daily_logs}, "a", new Date(2026, 10, 2, 9))).toEqual([]);
  });
});
