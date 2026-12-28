import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

const title = "Compare the long-term reproducibility of retrieval methods across independent research groups";
const description = "Record the evidence from each independent research group and check the original measurements. ".repeat(5) + "Final evidence marker.";

test.use({ hasTouch: true });

for (const width of [320, 390]) {
  test(`long task card at ${width} CSS pixels`, async ({ page, context }) => {
    await page.setViewportSize({ width, height: 800 });
    await enableDemoMode(context);
    await gotoDemoView(page, "/tasks");
    await page.getByRole("button", { name: "New task", exact: true }).first().tap();
    await page.getByLabel("Title", { exact: true }).fill(title);
    await page.getByLabel("Description (Optional)", { exact: true }).fill(description);
    await page.locator("#task-priority").selectOption("high");
    await page.locator("#task-due-date").fill("2030-08-15");
    await page.getByRole("button", { name: "Create", exact: true }).tap();

    const heading = page.getByRole("heading", { name: title, exact: true });
    const card = page.locator("div.border").filter({ has: heading }).last();
    await expect(heading).toBeVisible();
    const titleWidth = await heading.evaluate((element) => element.getBoundingClientRect().width);
    const cardWidth = await card.evaluate((element) => element.getBoundingClientRect().width);
    // The title has the row to itself but for the checkbox; the actions are below it.
    expect(cardWidth - titleWidth).toBeLessThan(96);
    const edge = (element: Element) => element.getBoundingClientRect();
    expect((await card.getByRole("button", { name: "Edit", exact: true }).evaluate(edge)).top)
      .toBeGreaterThanOrEqual((await heading.evaluate(edge)).bottom);
    await expect(card.getByText("high", { exact: true })).toBeVisible();
    await expect(card.getByText("Aug 15, 2030")).toBeVisible();

    const disclosure = card.getByRole("button", { name: "Show description" });
    await expect(disclosure).toHaveAttribute("aria-expanded", "false");
    await disclosure.press("Enter");
    await expect(card.getByText(description)).toBeVisible();
    await card.getByRole("button", { name: "Hide description" }).tap();
    await expect(card.getByText(description)).toBeHidden();

    await card.getByRole("button", { name: "Edit", exact: true }).tap();
    await expect(page.locator("#task-description")).toHaveValue(description);
    await page.keyboard.press("Escape");
    await card.getByLabel("Mark task as complete", { exact: true }).press("Space");
    await card.getByLabel("Mark task as incomplete").tap();
    await card.getByRole("button", { name: /Open in Focus:/ }).press("Enter");
    await expect(page).toHaveURL(/focus/);
    await gotoDemoView(page, "/tasks");
    await card.getByLabel("Delete task").tap();
    await expect(heading).toHaveCount(0);
  });
}
