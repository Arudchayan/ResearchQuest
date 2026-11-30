import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

for (const via of ["Search button", "Ctrl+K"] as const) {
  test(`Escape restores the prior keyboard focus after opening search with ${via}`, async ({ page, context, isMobile }) => {
    test.skip(isMobile, "This follows the desktop keyboard tab order");
    await enableDemoMode(context);
    await gotoDemoView(page, "/tasks");
    const search = page.getByRole("button", { name: "Search or type a command" });
    const today = page.getByRole("link", { name: "Today", exact: true });
    const opener = via === "Search button" ? search : today;
    await opener.focus();
    await page.keyboard.press("Tab");
    const nextId = await page.evaluate(() => {
      const next = document.activeElement;
      next?.setAttribute("data-test-next-focus", "");
      return next?.tagName;
    });
    expect(nextId).toBeTruthy();

    await opener.focus();
    await page.keyboard.press(via === "Search button" ? "Enter" : "Control+k");
    const input = page.getByRole("combobox", { name: "Command Menu" });
    await expect(input).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(input).toHaveCount(0);
    await expect(opener).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.locator("[data-test-next-focus]")).toBeFocused();
  });
}

for (const source of ["/tasks", "/notes"] as const) {
  test(`Enter activates a search result from ${source} without restoring the opener`, async ({ page, context, isMobile }) => {
    test.skip(isMobile, "This follows desktop keyboard navigation");
    await enableDemoMode(context);
    await gotoDemoView(page, source);
    const opener = page.getByRole("button", { name: "Search or type a command" });
    await opener.focus();
    await page.keyboard.press("Enter");
    const input = page.getByRole("combobox", { name: "Command Menu" });
    await input.fill("jointly");
    const result = page.getByRole("option", { name: /RAG design notes.*jointly/i });
    await expect(result).toBeVisible();
    await input.press("End");
    await expect(result).toHaveAttribute("aria-selected", "true");
    await input.press("Enter");

    await expect(page).toHaveURL(/\/notes\/note-0001$/);
    await expect(page.getByRole("textbox", { name: "Note title" })).toHaveValue("RAG design notes");
    await expect(input).toHaveCount(0);
    if (source === "/tasks") {
      await expect(page.locator("#main-content")).toBeFocused();
    }
    // Let dialog cleanup run. Same-view activation must not use Escape's
    // restore-to-opener path, without making its current body focus a contract.
    await page.evaluate(() => new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    }));
    await expect(opener).not.toBeFocused();
  });
}
