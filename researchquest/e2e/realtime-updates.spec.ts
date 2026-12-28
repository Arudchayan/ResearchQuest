import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

/**
 * Same-page live updates: writes merge into the store through the demo
 * workspace's subscriptions and render with no reload.
 */
test.describe("realtime live updates", () => {
  test.beforeEach(async ({ context }) => {
    await enableDemoMode(context);
  });

  test("created task renders with no reload", async ({ page }) => {
    const title = `E2E Live Task ${Date.now()}`;
    await gotoDemoView(page, "/tasks");

    await page.getByRole("button", { name: "New task" }).first().click();
    await page.locator("#task-title").fill(title);
    await page.getByRole("button", { name: "Create" }).click();

    // No reload, no navigation: the live store merge must render the row
    // (.first() — the demo realtime echo can render it twice, see the
    // filed bug referenced in authenticated-crud.spec.ts).
    await expect(page.getByText(title).first()).toBeVisible({
      timeout: 15_000,
    });
    expect(page.url()).toContain("/tasks");
  });

  test("created note appears in the sidebar with no reload", async ({
    page,
  }) => {
    const title = `E2E Live Note ${Date.now()}`;
    await gotoDemoView(page, "/notes");

    await page.getByRole("button", { name: "New note", exact: true }).first().click();
    await page.getByRole("textbox", { name: "Content (Markdown)" }).fill("Seed text");
    await page.getByRole("button", { name: "Create note", exact: true }).click();
    await page.waitForURL((url) => url.pathname.startsWith("/notes/"), {
      timeout: 15_000,
    });
    await page.getByLabel("Note title").fill(title);

    await expect(page.getByText("Saved")).toBeVisible({ timeout: 15_000 });
    const backToList = page.getByRole("button", { name: "Back to notes list" });
    if (await backToList.isVisible()) await backToList.click();
    await expect(
      page.locator("[data-row-key]", { hasText: title }),
    ).toBeVisible({ timeout: 15_000 });
  });
});
