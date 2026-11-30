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
