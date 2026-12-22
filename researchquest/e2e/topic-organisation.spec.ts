import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

const PAPER = "Attention Is All You Need";

async function start(context: BrowserContext) {
  await enableDemoMode(context);
  await context.addInitScript(() => sessionStorage.setItem("rq_demo_workspace_entered", "1"));
}

async function openTopic(page: Page, id: string) {
  await gotoDemoView(page, `/topics/${id}`);
  await expect(page.getByRole("heading", { name: "Connected work" })).toBeVisible();
}

const paperRow = (page: Page) =>
  page.getByRole("list", { name: "Linked papers" }).getByRole("listitem").filter({ hasText: PAPER });

test("rationales and pins stay with their topic after reload", async ({ context, page }) => {
  await start(context);
  for (const [topic, why] of [
    ["topic-ai-agents", "Baseline architecture"],
    ["topic-memory", "Attention as memory"],
  ]) {
    await openTopic(page, topic!);
    await paperRow(page).getByRole("button", { name: "Add rationale" }).click();
    await page.getByRole("textbox", { name: `Rationale for ${PAPER} in this topic` }).fill(why!);
    await page.getByRole("button", { name: "Save rationale" }).click();
    await expect(paperRow(page)).toContainText(why!);
  }

  await openTopic(page, "topic-ai-agents");
  await paperRow(page).getByRole("button", { name: "Pin", exact: true }).click();
  await expect(paperRow(page).getByRole("button", { name: "Unpin" })).toBeVisible();
  await page.reload();

  const first = page.getByRole("list", { name: "Linked papers" }).getByRole("listitem").first();
  await expect(first).toContainText(PAPER);
  await expect(first).toContainText("Baseline architecture");
  await expect(first.getByRole("button", { name: "Unpin" })).toBeVisible();

  await openTopic(page, "topic-memory");
  await expect(paperRow(page)).toContainText("Attention as memory");
  await expect(paperRow(page).getByRole("button", { name: "Pin", exact: true })).toBeVisible();
});

test("Back to topic returns to the same topic and scroll position", async ({ context, page }) => {
  await start(context);
  await page.setViewportSize({ width: 1280, height: 500 });
  await openTopic(page, "topic-ai-agents");
  const panel = page.getByRole("heading", { name: "Connected work" }).locator(
    "xpath=ancestor::div[contains(@class,'overflow-y-auto')][1]",
  );
  const scrollTop = () => panel.evaluate((element) => element.scrollTop);

  for (const kind of ["notes", "papers", "ideas"] as const) {
    const row = page.getByRole("list", { name: `Linked ${kind}` }).getByRole("listitem").first();
    await row.scrollIntoViewIfNeeded();
    const open = row.getByRole("button").first();
    await expect(open).toBeInViewport();
    const before = await scrollTop();
    // Keyboard activation does not move the panel.
    await open.focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(new RegExp(`/${kind}/[^?]+\\?fromTopic=topic-ai-agents$`));

    await page.getByRole("button", { name: /^Back to topic/ }).click();
    await expect(page).toHaveURL(/\/topics\/topic-ai-agents$/);
    await expect.poll(async () => Math.abs((await scrollTop()) - before)).toBeLessThan(5);
  }
});

test("an existing topic can change kind and be filtered by it", async ({ context, page }) => {
  await start(context);
  for (const [topic, kind] of [
    ["topic-ai-agents", "area"],
    ["topic-memory", "subject"],
  ]) {
    await openTopic(page, topic!);
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await page.getByLabel("Topic kind").selectOption(kind!);
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("button", { name: "Edit", exact: true })).toBeVisible();
  }
  await page.reload();

  const cards = page.getByRole("button", { name: /^Open topic:/ });
  await expect(cards.first()).toBeVisible();
  const all = await cards.count();
  const filter = page.getByRole("combobox", { name: "Filter topics by kind" });
  await filter.selectOption("area");
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText("AI Agents for Research");
  await page.getByRole("searchbox", { name: "Search topics" }).fill("agents");
  await expect(cards).toHaveCount(1);
  await filter.selectOption("subject");
  await expect(cards).toHaveCount(0);
  await expect(page.getByText("No matches found")).toBeVisible();
  await page.getByRole("button", { name: "Reset" }).click();
  await expect(cards).toHaveCount(all);
});

test("the reading breakdown follows a linked paper without changing membership", async ({ context, page }) => {
  await start(context);
  await openTopic(page, "topic-ai-agents");
  const progress = page.getByRole("group", { name: "Reading progress" });
  await expect(progress).toHaveText(/Linked papers: \d+ To Read · \d+ Reading · \d+ Read$/);
  const before = (await progress.textContent())!.match(/\d+/g)!.map(Number);

  await paperRow(page).getByRole("button", { name: PAPER }).click();
  const status = page.getByRole("combobox", { name: "Change reading status" });
  const next = (await status.inputValue()) === "Reading" ? "Read" : "Reading";
  await status.selectOption(next);
  await expect(page.getByText(`Marked paper as ${next}`)).toBeVisible();
  await page.getByRole("button", { name: /^Back to topic/ }).click();

  await expect(progress).not.toHaveText(new RegExp(`${before[0]} To Read · ${before[1]} Reading · ${before[2]} Read`));
  const after = (await progress.textContent())!.match(/\d+/g)!.map(Number);
  expect(after.reduce((sum, n) => sum + n)).toBe(before.reduce((sum, n) => sum + n));
});

test("a link to a removed topic says so and leads back to the list", async ({ context, page }) => {
  await start(context);
  await gotoDemoView(page, "/topics/topic-no-longer-here");
  await expect(page.getByRole("alert")).toContainText("Topic unavailable");
  await page.getByRole("button", { name: "Back to topics" }).click();
  await expect(page).toHaveURL(/\/topics$/);
  await expect(page.getByRole("alert")).toHaveCount(0);

  await openTopic(page, "topic-ai-agents");
  await expect(page.getByRole("alert")).toHaveCount(0);
});
