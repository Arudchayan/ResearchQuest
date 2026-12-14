import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";
const { shortcuts } = JSON.parse(
  readFileSync(new URL("../public/manifest.json", import.meta.url), "utf8"),
) as { shortcuts: { name: string; url: string }[] };

for (const { name, url } of shortcuts) {
  test(`cold-launches the manifest shortcut for ${name}`, async ({ page, context }) => {
    await enableDemoMode(context);
    await gotoDemoView(page, url);
    await expect(page).toHaveURL(new RegExp(`${url}$`));
    await expect(page.locator("#main-content").getByRole("heading", { name, exact: true }).first()).toBeVisible();
  });
}
