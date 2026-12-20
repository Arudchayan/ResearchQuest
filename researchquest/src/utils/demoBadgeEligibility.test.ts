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
    expect(badges({ notes: [...many(49, a), b] }, "a", now)).toEqual(["first_note", "note_taker_10"]);
    expect(badges({ notes: many(50, a) }, "a", now)).toEqual(["note_master", "first_note", "note_taker_10"]);
  });
  it("counts only completed owned tasks", () => {
    const tasks = [...many(24, {...a, completed: true}), {...a, completed: false}, {...b, completed: true}];
    expect(badges({tasks}, "a", now)).toEqual(["first_task_done"]);
    expect(badges({tasks: [...tasks, {...a, completed: true}]}, "a", now)).toEqual(["task_warrior", "first_task_done"]);
  });
  it("requires ten owned papers with non-blank insights", () => {
    const papers = [...many(9, {...a, key_insights: " note "}), {...a, key_insights: "  "}, {...b, key_insights: "note"}];
    expect(badges({papers}, "a", now)).toEqual(["first_paper"]);
    expect(badges({papers: [...papers, {...a, key_insights: "new"}]}, "a", now)).toEqual(["first_paper","insight_collector"]);
  });
  it("counts calendar dates across DST, but not gaps or another owner's activity", () => {
    const daily_logs = days.map(date => ({...a, date}));
    expect(badges({daily_logs}, "a", now)).toEqual(["research_streak_7"]);
    expect(badges({daily_logs: [...daily_logs, ...daily_logs]}, "a", now)).toEqual(["research_streak_7"]);
    expect(badges({daily_logs}, "b", now)).toEqual([]);
    expect(badges({daily_logs: daily_logs.filter((_, i) => i !== 3)}, "a", now)).toEqual([]);
    expect(badges({daily_logs: [...daily_logs.slice(1), daily_logs[1]]}, "a", now)).toEqual([]);
    expect(badges({daily_logs}, "a", new Date(2026, 10, 2, 9))).toEqual([]);
  });
  it("matches the server thresholds for the newer badges", () => {
    expect(badges({ notes: [b] }, "a", now)).toEqual([]);
    expect(badges({ notes: [a] }, "a", now)).toEqual(["first_note"]);
    expect(badges({ notes: many(9, a) }, "a", now)).toEqual(["first_note"]);
    expect(badges({ tasks: [{ ...a, completed: false }] }, "a", now)).toEqual([]);
    expect(badges({ papers: many(24, a) }, "a", now)).toEqual(["first_paper"]);
    expect(badges({ papers: many(25, a) }, "a", now)).toEqual(["first_paper", "library_builder_25"]);
  });
  it("counts only owned focus sessions of at least 25 minutes", () => {
    const short = { ...a, duration_seconds: 1499 };
    const full = { ...a, duration_seconds: 1500 };
    expect(badges({ focus_sessions: [short, { ...b, duration_seconds: 3000 }] }, "a", now)).toEqual([]);
    expect(badges({ focus_sessions: [short, full] }, "a", now)).toEqual(["first_focus"]);
    expect(badges({ focus_sessions: many(4, full) }, "a", now)).toEqual(["first_focus"]);
    expect(badges({ focus_sessions: many(5, full) }, "a", now)).toEqual(["first_focus", "focus_regular_5"]);
  });
  it("counts thirty distinct owned activity days, with or without gaps", () => {
    const logs = (n: number) => Array.from({ length: n }, (_, i) => ({ ...a, date: `2026-01-${String(i + 1).padStart(2, "0")}` }));
    expect(badges({ daily_logs: [...logs(29), ...logs(29), { ...b, date: "2026-02-01" }] }, "a", now)).toEqual([]);
    expect(badges({ daily_logs: logs(30) }, "a", now)).toEqual(["active_days_30"]);
  });
});
