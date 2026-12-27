import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";
import { chooseAccount } from "./shell";

test("keeps the chooser focused during a rejected backup and permits a keyboard retry", async ({ page, context }) => {
  test.setTimeout(12000);
  // Keep file-chooser interception on for the whole test. Playwright toggles
  // interception (without awaiting it) as the first `filechooser` listener is
  // added and the last removed, so between the two waitForEvent calls below it
  // switches off and back on; a keyboard retry can win that race, open an
  // unintercepted native dialog, and never emit `filechooser`.
  page.on("filechooser", () => {});
  await enableDemoMode(context);
  await gotoDemoView(page, "/notes");
  await chooseAccount(page, "Data and backup");
  const dialog = page.getByRole("dialog", { name: "Data Management" });
  await dialog.getByRole("tab", { name: "Import Data" }).click();
  const chooser = dialog.getByRole("button", { name: "Select backup file", exact: true });
  await page.evaluate(() => {
    const original = File.prototype.text;
    File.prototype.text = async function () {
      if (this.name === "slow-malformed.json") await new Promise(resolve => setTimeout(resolve, 800));
      return original.call(this);
    };
  });
  await chooser.focus();
  const opening = page.waitForEvent("filechooser");
  await chooser.press("Enter");
  await (await opening).setFiles({ name: "slow-malformed.json", mimeType: "application/json", buffer: Buffer.from("{") });
  await expect(dialog.getByText("Checking the backup for matching records…")).toBeVisible();
  await expect(chooser).toBeFocused();
  await expect(dialog.getByRole("alert")).toHaveText("This file is not valid JSON.");
  await expect(chooser).toBeFocused({ timeout: 1500 });
  await expect(chooser).toBeEnabled();
  const retry = page.waitForEvent("filechooser");
  await page.keyboard.press("Enter");
  await (await retry).setFiles({ name: "wrong-shape.json", mimeType: "application/json", buffer: Buffer.from("{}") });
  await expect(dialog.getByRole("alert")).toHaveText("This is not a valid ResearchQuest backup.");
  await expect(chooser).toBeFocused();
});
