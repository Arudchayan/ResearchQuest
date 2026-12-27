import { expect, test, type Page } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";
import { ideaRow, openIdea, rowMenu, sortIdeas } from "./ideas";
import { chooseMore } from "./inspector";

test.beforeEach(async ({ context }) => {
  await enableDemoMode(context);
});

const COMPANION = "A citation in an AI answer is not evidence that the source says it";
const ATTENTION = "Retrieving more passages makes an answer more accurate";
const LOOKUP = "Visible lookup steps make an assistant easier to audit";
const rows = (page: Page) => page.getByRole("list", { name: "Ideas" }).getByRole("listitem");
const rowOf = (page: Page, title: string) => page.getByRole("listitem").filter({ has: ideaRow(page, title) });
const filterTopic = async (page: Page, topic: string) => {
  await page.getByRole("button", { name: /^Filter/ }).click();
  await page.getByRole("combobox", { name: "Topic" }).selectOption({ label: topic });
  await page.getByRole("button", { name: "Done" }).click();
};

test("topic filter combines with search and clears back to every idea", async ({ page }) => {
  await gotoDemoView(page, "/ideas");
  await filterTopic(page, "AI Agents for Research");
  await expect(ideaRow(page, COMPANION)).toBeVisible();
  await expect(ideaRow(page, ATTENTION)).toBeVisible();
  await expect(ideaRow(page, LOOKUP)).toHaveCount(0);

  await page.getByRole("searchbox", { name: "Search ideas" }).fill("more passages");
  await expect(ideaRow(page, COMPANION)).toHaveCount(0);
  await expect(ideaRow(page, ATTENTION)).toBeVisible();

  await page.getByRole("button", { name: "Remove filter: AI Agents for Research" }).click();
  await page.getByRole("searchbox", { name: "Search ideas" }).fill("");
  await expect(ideaRow(page, LOOKUP)).toBeVisible();
});

test("pinned ideas keep their order across a reload and leave stages untouched", async ({ page }) => {
  await gotoDemoView(page, "/ideas");
  await rowMenu(page, ATTENTION, "Pin to the top");
  await expect(rows(page).first()).toContainText(ATTENTION);
  await rowMenu(page, COMPANION, "Pin to the top");
  await expect(rows(page).nth(1)).toContainText(COMPANION);
  await rowMenu(page, COMPANION, "Move up");
  await expect(rows(page).first()).toContainText(COMPANION);

  await page.reload();
  await expect(rows(page).first()).toContainText("Pinned (2)");
  await expect(rows(page).first()).toContainText(COMPANION);
  await expect(rows(page).nth(1)).toContainText(ATTENTION);
  await expect(rows(page).first()).toContainText("Developing");
  await expect(rows(page).nth(1)).toContainText("Developing");
});

test("ratings decide the order by priority, with the unrated ideas after it", async ({ page }) => {
  await gotoDemoView(page, "/ideas");
  const idea = await openIdea(page, ATTENTION);
  await idea.getByLabel(/^Impact/).selectOption("5");
  await idea.getByLabel(/^Effort/).selectOption("1");
  await idea.getByLabel(/^Confidence/).selectOption("4");
  await expect(idea.getByText("20.0", { exact: false }).first()).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");

  await sortIdeas(page, "Priority");
  await expect(rows(page).first()).toContainText("Highest priority first (1)");
  await expect(rows(page).first()).toContainText(ATTENTION);
  await expect(rows(page).first()).toContainText("Priority 20.0");
  await expect(rows(page).nth(1)).toContainText("Not rated");
});

test("list and board show every stage at 320px without horizontal page scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await gotoDemoView(page, "/ideas");
  await expect(ideaRow(page, COMPANION)).toBeVisible();
  await expect(ideaRow(page, "Judging first, before seeing the AI's answer, may reduce overreliance")).toBeVisible();
  const overflow = await page.evaluate(() =>
    [...document.querySelectorAll("main *, [role=main] *")]
      .filter((el) => {
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.right > window.innerWidth + 1 && !el.closest(".sr-only");
      })
      .map((el) => `${el.tagName}.${String(el.className).slice(0, 60)}`),
  );
  expect(overflow).toEqual([]);

  await page.getByRole("button", { name: /^Filter/ }).click();
  await page.getByRole("radio", { name: "Board" }).check();
  await page.getByRole("button", { name: "Done" }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const supported = page.getByRole("heading", { name: /^Supported/ });
  await supported.scrollIntoViewIfNeeded();
  await expect(supported).toBeInViewport();

  await page.reload();
  await page.getByRole("link", { name: `Open idea: ${COMPANION}` }).click();
  await expect(page.getByRole("heading", { name: COMPANION, level: 1 })).toBeVisible();
});

test("on the board the menu moves an idea, says so, and keeps the focus on it", async ({ page }) => {
  await gotoDemoView(page, "/ideas");
  await page.getByRole("radio", { name: "Board" }).check();
  await page.getByRole("button", { name: `More actions: ${ATTENTION}` }).focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowRight");
  await page.getByRole("menuitemradio", { name: "Seed" }).focus();
  await page.keyboard.press("Enter");
  const moved = page.getByRole("list", { name: "Seed" }).getByRole("link", { name: `Open idea: ${ATTENTION}` });
  await expect(moved).toBeFocused();
  await expect(page.getByRole("status").filter({ hasText: `${ATTENTION} moved to Seed` })).toBeAttached();

  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: ATTENTION, level: 1 })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(moved).toBeFocused();
});

test("dragging an idea onto another stage moves it", async ({ page }) => {
  await gotoDemoView(page, "/ideas");
  await page.getByRole("radio", { name: "Board" }).check();
  await page.getByRole("link", { name: `Open idea: ${LOOKUP}` }).dragTo(page.getByRole("region", { name: /^Developing/ }));
  await expect(page.getByRole("list", { name: "Developing" }).getByRole("link", { name: `Open idea: ${LOOKUP}` })).toBeVisible();
  await expect(page).toHaveURL(/\/ideas$/);
});

test("several selected ideas move together", async ({ page }) => {
  await gotoDemoView(page, "/ideas");
  await chooseMore(page, "Select ideas");
  await page.getByRole("checkbox", { name: `Select idea: ${ATTENTION}` }).check();
  await page.getByRole("checkbox", { name: `Select idea: ${LOOKUP}` }).check();
  const bar = page.getByRole("region", { name: "Selected ideas" });
  await bar.getByRole("combobox", { name: "New stage" }).selectOption("Supported");
  await bar.getByRole("button", { name: "Apply" }).click();
  await expect(bar.getByText("2 ideas moved to Supported.")).toBeVisible();
  await page.getByRole("button", { name: "Done" }).click();
  await expect(rowOf(page, ATTENTION)).toContainText("Supported");
});
