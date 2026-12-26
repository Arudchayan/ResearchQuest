import { expect, test } from "./demoNetwork";
import { enableDemoMode, gotoDemoView } from "./a11y";

const first = "Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks";
const existing = "Attention Is All You Need";
const last = "ReAct: Synergizing Reasoning and Acting in Language Models";
const selectedDois = ["10.48550/arxiv.2005.11401", "10.48550/arxiv.2210.03629"];

for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
  test(`keyword batch review preserves single search and commits chosen works at ${viewport.width}px`, async ({ context, page }) => {
    await page.setViewportSize(viewport);
    await enableDemoMode(context);
    await context.addInitScript(() => sessionStorage.setItem("rq_demo_workspace_entered", "1"));
    await gotoDemoView(page, "/papers");
    const open = () => page.getByRole("button", { name: "Add Paper", exact: true }).first().click();
    await open();
    const dialog = page.getByRole("dialog", { name: "Add New Paper" });
    // Persist a disposable demo snapshot; leave one existing DOI in the
    // keyword fixture and make the other two eligible for this controlled test.
    await dialog.getByRole("tab", { name: "Manual Entry" }).click();
    await dialog.getByLabel("Title").fill("Keyword batch fixture seed");
    await dialog.getByRole("button", { name: "Add Paper", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => {
      const raw = localStorage.getItem("rq_demo_tables_v1");
      return !!raw && JSON.parse(raw).tasks.some((task: { title: string }) => task.title === "Read: Keyword batch fixture seed");
    })).toBe(true);
    const autoTasks = viewport.width === 1280;
    const initial = await page.evaluate(({ selectedDois, autoTasks }) => {
      const key = "rq_demo_tables_v1";
      const tables = JSON.parse(localStorage.getItem(key)!);
      tables.papers = tables.papers.filter((row: { doi?: string }) => !selectedDois.includes(row.doi?.toLowerCase() ?? ""));
      for (const profile of tables.user_profiles) profile.auto_create_reading_tasks = autoTasks;
      localStorage.setItem(key, JSON.stringify(tables));
      return { papers: tables.papers.length, tasks: tables.tasks.length };
    }, { selectedDois, autoTasks });

    await gotoDemoView(page, "/papers");
    await open();
    await dialog.getByRole("tab", { name: "Keyword Search" }).click();
    const query = dialog.getByLabel("Search by Keywords or Title");
    await query.fill("retrieval");
    await query.press("Enter");
    await expect(dialog.getByRole("button", { name: "Add to library" })).toBeVisible();
    await dialog.getByRole("button", { name: "Select multiple papers" }).click();
    await expect(dialog.getByRole("button", { name: "Save selected papers (0)" })).toBeDisabled();
    await expect(dialog.getByRole("checkbox", { name: `Select ${existing}` })).toBeDisabled();
    const firstCheck = dialog.getByRole("checkbox", { name: `Select ${first}` });
    await firstCheck.focus();
    await page.keyboard.press("Space");
    await dialog.getByRole("checkbox", { name: `Select ${last}` }).check();
    await dialog.getByRole("button", { name: `Remove ${last} from selection` }).click();
    await expect(dialog.getByRole("button", { name: "Save selected papers (1)" })).toBeEnabled();
    await dialog.getByRole("checkbox", { name: `Select ${last}` }).check();
    await dialog.getByRole("button", { name: "Save selected papers (2)" }).click();
    await expect(dialog.getByText("2 saved, 0 already in library, 0 invalid, 0 failed.")).toBeVisible();
    // The batch path never navigates the user away from the current results.
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Save selected papers (0)" })).toBeDisabled();
    await expect.poll(() => page.evaluate(() => {
      const tables = JSON.parse(localStorage.getItem("rq_demo_tables_v1")!);
      return { papers: tables.papers.length, tasks: tables.tasks.length };
    })).toEqual({ papers: initial.papers + 2, tasks: initial.tasks + (autoTasks ? 2 : 0) });
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await page.reload();
    await expect(page.locator("#main-content")).toBeVisible();
    const matches = await page.evaluate(selectedDois => {
      const tables = JSON.parse(localStorage.getItem("rq_demo_tables_v1")!);
      return selectedDois.map(doi => tables.papers.filter((row: { doi?: string }) => row.doi?.toLowerCase() === doi).length);
    }, selectedDois);
    expect(matches).toEqual([1, 1]);
  });
}
