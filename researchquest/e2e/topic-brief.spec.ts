import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

async function openBrief(page: Page, keyboard = false) {
  const trigger = page.getByRole("button", { name: "Export topic", exact: true });
  if (keyboard) await trigger.press("Enter");
  else await trigger.click();
  const item = page.getByRole("menuitem", { name: "Export topic brief", exact: true });
  if (keyboard) await item.press("Enter");
  else await item.click();
  const dialog = page.getByRole("dialog", { name: "Export topic brief" });
  await expect(dialog).toBeVisible();
  return { dialog, trigger };
}

async function downloadBrief(page: Page) {
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download Markdown", exact: true }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^topic-brief-.*\.md$/);
  return readFile(await download.path(), "utf8");
}

test("a narrow topic brief downloads exactly the opt-in preview and restores keyboard focus", async ({ context, page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await enableDemoMode(context);
  await context.addInitScript(() => sessionStorage.setItem("rq_demo_workspace_entered", "1"));
  await gotoDemoView(page, "/topics/topic-repro");
  const { dialog, trigger } = await openBrief(page, true);
  await expect.poll(() => dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true);
  const preview = dialog.getByRole("region", { name: "Markdown preview" }).locator("pre");
  const note = dialog.getByRole("checkbox", { name: "Preregistration checklist" });
  const body = dialog.getByRole("checkbox", { name: "Include bodies of selected notes" });
  await expect(note).not.toBeChecked();
  await expect(body).not.toBeChecked();
  await note.check();
  await expect(preview).toContainText("Preregistration checklist");
  await expect(preview).not.toContainText("Specify hypotheses before analysis");
  await body.check();
  await dialog.getByRole("checkbox", { name: "Ten Simple Rules for Reproducible Computational Research" }).check();
  await expect(preview).toContainText("Specify hypotheses before analysis");
  await expect(preview).toContainText("https://doi.org/10.1371/journal.pcbi.1003285");
  await expect(preview).not.toContainText("Methods for reproducibility");
  await expect(preview).not.toContainText("Pin dependency versions");
  await expect(preview).not.toContainText("The CRediT Taxonomy");
  const text = await preview.textContent();
  expect(await downloadBrief(page)).toBe(text);
  await expect(trigger).toBeFocused();

  await trigger.press("Enter");
  const [summary] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("menuitem", { name: "Markdown", exact: true }).click(),
  ]);
  expect(summary.suggestedFilename()).not.toContain("brief");
  expect(await readFile(await summary.path(), "utf8")).not.toContain("Preregistration checklist");
});

test("a delayed previous topic or current read failure cannot populate a brief", async ({ context, page }) => {
  await page.setViewportSize({ width: 1280, height: 840 });
  await enableDemoMode(context);
  await context.addInitScript(() => sessionStorage.setItem("rq_demo_workspace_entered", "1"));
  await context.route("**/src/lib/demoSupabase.ts", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      body: `${await response.text()}
        const originalFrom = demoSupabase.from.bind(demoSupabase);
        const hold = new Promise((resolve) => { window.releaseTopicBrief = resolve; });
        demoSupabase.from = (table) => {
          const query = originalFrom(table);
          if (table !== "topic_notes") return query;
          let topicId;
          const eq = query.eq.bind(query);
          const run = query.then.bind(query);
          query.eq = (key, value) => {
            if (key === "topic_id") topicId = value;
            return eq(key, value);
          };
          query.then = (resolve, reject) => {
            if (topicId === "topic-repro") {
              window.topicBriefWaiting = true;
              return hold.then(() => {
                window.topicBriefReleased = true;
                return run(resolve, reject);
              });
            }
            if (topicId === "topic-hci") {
              return Promise.resolve({ data: null, error: { message: "Test notes unavailable" } }).then(resolve, reject);
            }
            return run(resolve, reject);
          };
          return query;
        };
      `,
    });
  });
  await gotoDemoView(page, "/topics/topic-repro");
  await expect.poll(() => page.evaluate(() => Reflect.get(window, "topicBriefWaiting"))).toBe(true);
  await page.getByRole("button", { name: "Open topic: Memory & Attention" }).click();
  const { dialog } = await openBrief(page);
  await dialog.getByRole("checkbox", { name: "Attention mechanisms literature map" }).check();
  await page.evaluate(() => Reflect.get(window, "releaseTopicBrief")());
  await expect.poll(() => page.evaluate(() => Reflect.get(window, "topicBriefReleased"))).toBe(true);
  await expect(dialog.getByRole("checkbox", { name: "Preregistration checklist" })).toHaveCount(0);
  const text = await downloadBrief(page);
  expect(text).toContain("Attention mechanisms literature map");
  expect(text).not.toContain("Preregistration checklist");

  await page.getByRole("button", { name: "Open topic: Human-Computer Interaction" }).click();
  const errorDialog = (await openBrief(page)).dialog;
  await expect(errorDialog.getByRole("alert")).toContainText("Could not load linked notes or papers");
  await expect(errorDialog.getByRole("button", { name: "Download Markdown" })).toBeDisabled();
  await expect(errorDialog.getByRole("region", { name: "Markdown preview" })).toHaveCount(0);
});
