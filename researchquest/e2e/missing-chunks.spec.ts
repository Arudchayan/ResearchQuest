import { expect, test } from "@playwright/test";

import { enableDemoMode, gotoDemoView } from "./a11y";
import { chooseAccount } from "./shell";

/** A file the server no longer has, or a connection that dropped, for as long as `failing` says. */
const missing = async (page: import("@playwright/test").Page, file: RegExp) => {
  const state = { failing: true };
  await page.route(file, (route) => (state.failing ? route.abort() : route.continue()));
  return state;
};

test("a demo that did not load says so, and loads on Try again", async ({ context, page }) => {
  await enableDemoMode(context);
  const demo = await missing(page, /demoSupabase/);
  await page.goto("/papers");
  await expect(page.getByRole("heading", { name: "The demo did not load" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("button", { name: "Leave the demo" })).toBeVisible();
  demo.failing = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("list", { name: "Papers" })).toBeVisible();
});

for (const part of ["AppToaster", "ShortcutsDialog", "ProfileDialog"]) {
  test(`the workspace goes on without ${part}`, async ({ context, page }) => {
    await enableDemoMode(context);
    await missing(page, new RegExp(`${part}\\.tsx`));
    // The one automatic reload of this tab is spent, so what fails now stays failed.
    await context.addInitScript(() => sessionStorage.setItem("rq_chunk_reload_attempted", "1"));
    await gotoDemoView(page, "/papers");
    if (part === "ProfileDialog") {
      await chooseAccount(page, "Profile");
      const dialog = page.getByRole("dialog", { name: "This did not open" });
      await expect(dialog.getByRole("button", { name: "Reload" })).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
    }
    await page.getByRole("link", { name: "Notes", exact: true }).click();
    await page.getByRole("link", { name: "Papers", exact: true }).click();
    await expect(page.getByRole("list", { name: "Papers" })).toBeVisible();
  });
}
