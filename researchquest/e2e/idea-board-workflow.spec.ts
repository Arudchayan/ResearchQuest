import { expect, test, type Page } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

test.beforeEach(async ({ context }) => {
  await enableDemoMode(context);
});

const COMPANION = "Retrieval grounding reduces unsupported statements but does not remove them";
const ATTENTION = "Where a source sits in a long prompt changes whether a model uses it";
const open = (page: Page, title: string) =>
  page.getByRole("button", { name: `Open idea: ${title}`, exact: true });

test("topic filter combines with search and clears back to every idea", async ({ page }) => {
  await gotoDemoView(page, "/ideas");
  await page.getByLabel("Filter by topic").selectOption({ label: "AI Agents for Research" });
  await expect(open(page, COMPANION)).toBeVisible();
  await expect(open(page, ATTENTION)).toBeVisible();
  await expect(open(page, "Visible lookup steps make an assistant easier to audit")).toHaveCount(0);

  await page.getByRole("textbox", { name: "Search ideas" }).fill("long prompt");
  await expect(open(page, ATTENTION)).toBeVisible();
  await expect(open(page, COMPANION)).toHaveCount(0);

  await page.getByLabel("Filter by topic").selectOption({ label: "All topics" });
  await page.getByRole("textbox", { name: "Search ideas" }).fill("");
  await expect(open(page, "Visible lookup steps make an assistant easier to audit")).toBeVisible();
});

test("pinned ideas keep their order across a reload and leave stages untouched", async ({ page }) => {
  await gotoDemoView(page, "/ideas");
  await page.getByRole("button", { name: `Pin ${ATTENTION}` }).click();
  await page.getByRole("button", { name: `Pin ${COMPANION}` }).click();
  const shortlist = page.getByRole("region", { name: "Pinned ideas" });
  await shortlist.getByRole("button", { name: `Move ${COMPANION} earlier in pinned list` }).click();
  await expect(shortlist.getByRole("listitem").first()).toContainText(COMPANION);

  await page.reload();
  const items = page.getByRole("region", { name: "Pinned ideas" }).getByRole("listitem");
  await expect(items.first()).toContainText(COMPANION);
  await expect(items.nth(1)).toContainText(ATTENTION);
  await expect(page.getByLabel(`Change stage for ${ATTENTION}`)).toHaveValue("Seed");
  await expect(page.getByLabel(`Change stage for ${COMPANION}`)).toHaveValue("Supported");
});

test("ratings feed the priority view with factors and an unscored section", async ({ page }) => {
  await gotoDemoView(page, "/ideas");
  await open(page, ATTENTION).click();
  const details = page.getByRole("dialog", { name: "Idea Details" });
  await details.getByLabel(/^Impact/).selectOption("5");
  await details.getByLabel(/^Effort/).selectOption("1");
  await details.getByLabel(/^Confidence/).selectOption("4");
  await expect(details.getByText("Score: 20.00.")).toBeVisible();
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Priority", exact: true }).click();
  const ranked = page.getByRole("region", { name: "Ranked ideas" });
  await expect(ranked.getByText("Score 20.00")).toBeVisible();
  await expect(ranked.getByText("Impact 5")).toBeVisible();
  await expect(page.getByRole("region", { name: "Unscored ideas" }).getByText(COMPANION)).toBeVisible();
});

test("compact list shows every stage at 320px without horizontal scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await gotoDemoView(page, "/ideas");
  await page.getByRole("button", { name: "Compact list" }).click();
  await expect(open(page, COMPANION)).toBeVisible();
  await expect(open(page, "Recording your own judgement before seeing the AI's reduces overreliance")).toBeVisible();
  const overflow = await page.evaluate(() =>
    [...document.querySelectorAll("main *, [role=main] *")]
      .filter((el) => {
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.right > window.innerWidth + 1 && !el.closest(".sr-only");
      })
      .map((el) => `${el.tagName}.${String(el.className).slice(0, 60)}`),
  );
  expect(overflow).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await open(page, COMPANION).click();
  await expect(page.getByRole("dialog", { name: "Idea Details" })).toBeVisible();
});

test("stage jump scrolls to Supported and focuses its heading on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  await gotoDemoView(page, "/ideas");
  await page.getByRole("navigation", { name: "Jump to stage" }).getByRole("button", { name: /^Supported/ }).click();
  await expect(page.locator("#idea-stage-heading-Supported")).toBeFocused();
  await expect(page.locator("#idea-stage-Supported")).toBeInViewport();
});

test("keyboard move keeps focus on the moved card and Escape leaves cards alone", async ({ page }) => {
  await gotoDemoView(page, "/ideas");
  const select = page.getByLabel(`Change stage for ${ATTENTION}`);
  await select.selectOption("Developing");
  await expect(page.getByLabel(`Change stage for ${ATTENTION}`)).toBeFocused();
  await expect(page.getByRole("status", { name: "Idea board announcements" })).toHaveText(
    `${ATTENTION} moved to Developing`,
  );

  const grip = page.getByRole("button", { name: /^Pick up Visible lookup steps/ });
  await grip.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Escape");
  await expect(page.getByLabel("Change stage for Visible lookup steps make an assistant easier to audit")).toHaveValue("Seed");
});

test("dragging a card onto another stage moves it", async ({ page }) => {
  await gotoDemoView(page, "/ideas");
  const card = page.locator("div.group").filter({ has: open(page, "Visible lookup steps make an assistant easier to audit") });
  await card.dragTo(page.locator("#idea-stage-Developing"));
  await expect(page.getByLabel("Change stage for Visible lookup steps make an assistant easier to audit")).toHaveValue("Developing");
});

test("bulk move shifts selected ideas to a stage", async ({ page }) => {
  await gotoDemoView(page, "/ideas");
  await page.getByLabel(`Select ${ATTENTION} for bulk move`).check();
  await page.getByLabel("Select Visible lookup steps make an assistant easier to audit for bulk move").check();
  const bar = page.getByRole("region", { name: "Bulk move" });
  await bar.getByLabel("Move to").selectOption("Developing");
  await bar.getByRole("button", { name: "Move selected" }).click();
  await expect(bar.getByText(/Moved 2 to Developing/)).toBeVisible();
  await expect(page.getByLabel(`Change stage for ${ATTENTION}`)).toHaveValue("Developing");
});
