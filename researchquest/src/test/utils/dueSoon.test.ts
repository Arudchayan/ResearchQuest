import { describe, it, expect } from "vitest";
import { selectDueSoonTasks } from "../../utils/dueSoon";

const now = new Date(2026, 11, 1, 15, 0, 0);
const t = (id: string, due: string | null, completed = false) => ({ id, due_date: due, completed });

describe("selectDueSoonTasks", () => {
  it("skips overdue work and orders upcoming deadlines chronologically", () => {
    const result = selectDueSoonTasks(
      [
        t("old1", "2026-10-04"),
        t("old2", "2026-10-08"),
        t("later", "2026-12-07"),
        t("today", "2026-12-01"),
        t("undated", null),
        t("done", "2026-12-02", true),
        t("far", "2027-02-01"),
        t("soon", "2026-12-03"),
      ],
      now,
    );
    expect(result.map((x) => x.id)).toEqual(["today", "soon", "later"]);
  });

  it("returns an empty list when only overdue items exist", () => {
    expect(selectDueSoonTasks([t("a", "2026-10-04")], now)).toEqual([]);
  });

  it("includes the last day of the window and excludes the next", () => {
    const result = selectDueSoonTasks([t("in", "2026-12-08"), t("out", "2026-12-09")], now);
    expect(result.map((x) => x.id)).toEqual(["in"]);
  });

  it("keeps the window correct across a daylight-saving change", () => {
    const march = new Date(2026, 2, 5, 12, 0, 0);
    const result = selectDueSoonTasks([t("a", "2026-03-12"), t("b", "2026-03-13")], march);
    expect(result.map((x) => x.id)).toEqual(["a"]);
  });
});
