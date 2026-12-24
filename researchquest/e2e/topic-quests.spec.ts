import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

const TOPIC = "/topics/topic-ai-agents";

test.beforeEach(async ({ context }) => {
  await enableDemoMode(context);
  await context.addInitScript(() => sessionStorage.setItem("rq_demo_workspace_entered", "1"));
});

test("a finished quest moves from the active list into history, by keyboard", async ({ page }) => {
  await gotoDemoView(page, TOPIC);
  const mark = page.getByRole("button", { name: "Mark progress" });
  await mark.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("2 of 3 items")).toBeVisible();
  await expect(mark).toBeFocused();
  await expect(mark).toHaveAttribute("aria-disabled", "false");
  await page.keyboard.press("Enter");
  await expect(page.getByText("No active quest for this topic.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Topic Quests" })).toBeFocused();

  await page.getByText("Quest history (1)").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("3 of 3 items")).toBeVisible();
});

test("the starting paper opens from the topic and linked work is dated", async ({ page }) => {
  await gotoDemoView(page, TOPIC);
  const work = page.getByText("Last work added").locator("..");
  await expect(work).toContainText(/\d/);
  await page.getByLabel("Role of Attention Is All You Need in this topic").selectOption("starting_point");
  await page.getByRole("button", { name: "Open starting point" }).click();
  await expect(page).toHaveURL(/\/papers\/paper-0004/);
});
