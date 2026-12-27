import { expect, test } from "@playwright/test";
import { buildDemoTables } from "../src/lib/demoData";
import { enableDemoMode, gotoDemoView } from "./a11y";

test("workspace search scopes narrow by type, task state and paper year", async ({ page, context, isMobile }) => {
  const tables = buildDemoTables();
  const note = tables.notes[0];
  const paper = tables.papers[0];
  const task = tables.tasks[0];
  const paperRow = (id: string, title: string, publication_date: string | null) => ({
    ...paper, id, title, publication_date, abstract: "", authors: ["Ada Zqscope"], doi: null,
  });
  tables.notes.unshift(
    ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22].map((n) => ({
      ...note, id: `scope-note-${n}`, title: `zqscope note ${n}`, markdown_body: "",
    })),
  );
  tables.papers.unshift(
    paperRow("scope-paper-in", "Deep zqscope paper", "2020-03-01"),
    paperRow("scope-paper-out", "Old zqscope paper", "2015-03-01"),
    paperRow("scope-paper-none", "Undated zqscope paper", null),
  );
  // Equal matches are ordered by date, so the tasks must be newer than the 22 notes.
  const updated_at = new Date().toISOString();
  tables.tasks.unshift(
    { ...task, id: "scope-task-open", title: "zqscope open task", completed: false, updated_at },
    { ...task, id: "scope-task-done", title: "zqscope done task", completed: true, updated_at },
  );
  await enableDemoMode(context);
  await context.addInitScript((seed) => localStorage.setItem("rq_demo_tables_v1", seed), JSON.stringify(tables));
  await gotoDemoView(page, "/tasks");

  await page.getByRole("button", { name: isMobile ? "Open search" : "Search or type a command" }).click();
  const input = page.getByRole("combobox", { name: "Command Menu" });
  const dialog = page.getByRole("dialog").filter({ has: input });
  await input.fill("zqscope");
  const scope = dialog.getByRole("group", { name: "Search scope" });
  const type = scope.getByRole("combobox", { name: "Search scope type" });

  await type.selectOption("paper");
  await expect(dialog.getByRole("option", { name: /Deep zqscope paper/ })).toBeVisible();
  await expect(dialog.getByRole("option", { name: /zqscope note/ })).toHaveCount(0);

  await scope.getByRole("textbox", { name: "Published from year" }).fill("2019");
  await scope.getByRole("textbox", { name: "Published to year" }).fill("2021");
  await expect(dialog.getByRole("option", { name: /Deep zqscope paper/ })).toBeVisible();
  await expect(dialog.getByRole("option", { name: /Old zqscope paper|Undated zqscope paper/ })).toHaveCount(0);
  await expect(dialog.getByText("Papers without a publication year are excluded.")).toBeVisible();

  await type.selectOption("open");
  await expect(dialog.getByRole("option", { name: /zqscope open task/ })).toBeVisible();
  await expect(dialog.getByRole("option", { name: /zqscope done task/ })).toHaveCount(0);

  await scope.getByRole("button", { name: "Clear scope" }).click();
  await expect(dialog.getByRole("option", { name: /zqscope done task/ })).toBeVisible();
  await expect(dialog.getByRole("option", { name: /zqscope open task/ })).toBeVisible();
});
