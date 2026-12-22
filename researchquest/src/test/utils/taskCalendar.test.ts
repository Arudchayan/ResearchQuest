import { describe, expect, it } from "vitest";
import { tasksToCalendar } from "../../utils/taskCalendar";
import type { Task } from "../../types/database";

const task = (id: string, patch: Partial<Task> = {}): Task => ({
  id, user_id: "u", title: `Task ${id}`, completed: false, priority: "medium",
  created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z", ...patch,
});
const NOW = new Date("2026-03-04T05:06:07.890Z");
const unfold = (text: string) => text.replace(/\r\n /g, "");
const bytes = (line: string) => new TextEncoder().encode(line).length;

describe("tasksToCalendar", () => {
  it("writes one all-day event per dated task with an exclusive end and counts the undated", () => {
    const { content, events, undated } = tasksToCalendar(
      [task("a", { due_date: "2026-12-31" }), task("b", { due_date: "2028-02-28T00:00:00+00:00" }), task("c")],
      NOW,
    );
    expect({ events, undated }).toEqual({ events: 2, undated: 1 });
    expect(content.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:")).toBe(true);
    expect(content.endsWith("END:VEVENT\r\nEND:VCALENDAR\r\n")).toBe(true);
    expect(content).toContain("UID:task-a@researchquest\r\nDTSTAMP:20260304T050607Z\r\n");
    expect(content).toContain("DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101\r\n");
    expect(content).toContain("DTSTART;VALUE=DATE:20280228\r\nDTEND;VALUE=DATE:20280229\r\n");
    expect(content).not.toContain("Task c");
    expect(content.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
  });

  it("keeps the identity of a task across exports", () => {
    const uid = (at: Date) => tasksToCalendar([task("a", { due_date: "2026-05-01" })], at).content.match(/^UID:.*$/m)![0];
    expect(uid(new Date("2027-01-01T00:00:00Z"))).toBe(uid(NOW));
  });

  it("escapes text and folds long lines at 75 octets without splitting characters", () => {
    const title = `Read; annotate, then file \\ ${"é😀".repeat(40)}`;
    const { content } = tasksToCalendar([task("a", { title, description: "one\r\ntwo\nthree\u0007", due_date: "2026-05-01" })], NOW);
    for (const line of content.split("\r\n")) expect(bytes(line)).toBeLessThanOrEqual(75);
    const lines = unfold(content).split("\r\n");
    expect(lines).toContain(`SUMMARY:Read\\; annotate\\, then file \\\\ ${"é😀".repeat(40)}`);
    expect(lines).toContain("DESCRIPTION:one\\ntwo\\nthree");
    expect(content).not.toContain("�");
  });
});
