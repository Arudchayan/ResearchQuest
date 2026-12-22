import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

test.beforeEach(async ({ context }) => {
  await enableDemoMode(context);
});

test("a related record is a real link: new tab leaves this one alone, Enter opens it here", async ({ context, page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await gotoDemoView(page, "/papers/paper-0001");
  const link = page.getByRole("link", { name: /^Navigate to note / }).first();
  await page.getByRole("button", { name: "Open context panel" }).click();
  await expect(link).toHaveAttribute("href", /^\/notes\/note-/);
  const href = await link.getAttribute("href");

  const opened = context.waitForEvent("page");
  await link.click({ button: "middle" });
  const tab = await opened;
  await expect(tab.getByRole("textbox", { name: "Note title" })).toBeVisible();
  await expect(page).toHaveURL(/\/papers\/paper-0001$/);
  await tab.close();

  await link.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`${href}$`));
  await expect(page.getByRole("textbox", { name: "Note title" })).toBeVisible();
});
