import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";
import { inspector } from "./inspector";

const title = "Attention Is All You Need";

async function openNested(page: Page) {
  const card = page.getByRole("button", { name: `Open paper: ${title}`, exact: true });
  const details = inspector(page);
  const headerCite = details.getByRole("button", { name: "Cite paper", exact: true }).first();
  const citation = page.getByRole("dialog", { name: "Cite paper", exact: true });
  await card.click();
  await headerCite.click();
  return { card, details, headerCite, citation };
}

test.use({ viewport: { width: 1363, height: 936 } });
test.beforeEach(async ({ context, page }) => {
  await enableDemoMode(context);
  await gotoDemoView(page, "/papers");
});

test("back-to-back Escape closes nested Cite and Details and returns to the card", async ({ page }, testInfo) => {
  await page.evaluate(() => {
    const events: Array<{ event: string; time: number; element: string }> = [];
    Object.assign(window, { __rq904Events: events });
    const label = (name: string) => {
      const active = document.activeElement;
      events.push({ event: name, time: performance.now(), element:
        active?.getAttribute("aria-label") ?? active?.tagName ?? "none" });
    };
    document.addEventListener("focusin", () => label("focus"), true);
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") label("Escape");
    }, true);
  });

  const { card, details, citation } = await openNested(page);
  try {
    // No locator assertion, timer, or focus wait between the two real key presses.
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expect(citation).toBeHidden();
    await expect(details).toBeHidden();
    await expect(card).toBeFocused({ timeout: 900 });
  } finally {
    const events = await page.evaluate(() =>
      (window as Window & { __rq904Events?: unknown }).__rq904Events);
    await testInfo.attach("focus-and-escape-timestamps", { body: JSON.stringify(events, null, 2), contentType: "application/json" });
  }
});

test("settled Escape closes only Cite, returns to its header button, then closes Details", async ({ page }) => {
  const { card, details, headerCite, citation } = await openNested(page);
  await expect(citation).toBeVisible();
  await expect.poll(() => citation.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(citation).toBeHidden();
  await expect(details).toBeVisible();
  await expect(headerCite).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(details).toBeHidden();
  await expect(card).toBeFocused();
});

test("dismissing a paper opened from a topic puts keyboard focus in the Library", async ({ page }) => {
  const paperTitle = "Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks";
  await gotoDemoView(page, "/topics/topic-ai-agents");
  await page.getByRole("button").filter({ has: page.getByText(paperTitle, { exact: true }) }).press("Enter");
  await expect(page).toHaveURL(/\/papers\/paper-0001\?fromTopic=topic-ai-agents$/);

  const details = inspector(page);
  const card = page.getByRole("button", { name: `Open paper: ${paperTitle}`, exact: true });
  await expect(details).toBeVisible();
  await expect.poll(() => details.evaluate((el) => el.contains(document.activeElement))).toBe(true);

  await page.keyboard.press("Escape");
  await expect(details).toBeHidden();
  await expect(card).toBeFocused();
  // The list is one tab stop and the last on the page, so its neighbour is behind it.
  await page.keyboard.press("Shift+Tab");
  await expect.poll(() => card.evaluate((el) =>
    document.activeElement !== el && Boolean(el.closest("main")?.contains(document.activeElement)),
  )).toBe(true);
});
