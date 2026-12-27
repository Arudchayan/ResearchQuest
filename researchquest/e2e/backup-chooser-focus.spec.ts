import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";
import { chooseAccount } from "./shell";

test("keeps the chooser focused during a rejected backup and permits a keyboard retry", async ({ page, context }) => {
  // Keep file-chooser interception on for the whole test. Playwright toggles
  // interception (without awaiting it) as the first `filechooser` listener is
  // added and the last removed, so between the two waitForEvent calls below it
  // switches off and back on; a keyboard retry can win that race, open an
  // unintercepted native dialog, and never emit `filechooser`.
  page.on("filechooser", () => {});
  await enableDemoMode(context);
  // Hold the file on its way to the parser so the "in progress" state stays on
  // screen for as long as it is being asserted.
  await context.addInitScript(() => {
    const NativeWorker = window.Worker;
    window.Worker = class extends NativeWorker {
      override postMessage(message: unknown, options?: Transferable[] | StructuredSerializeOptions) {
        const send = () => Array.isArray(options) ? super.postMessage(message, options) : super.postMessage(message, options);
        if (message instanceof File && message.name === "slow-malformed.json") {
          Reflect.set(window, "releaseBackupCheck", send);
        } else send();
      }
    };
  });
  await gotoDemoView(page, "/notes");
  await chooseAccount(page, "Data and backup");
  const dialog = page.getByRole("dialog", { name: "Data Management" });
  await dialog.getByRole("tab", { name: "Import Data" }).click();
  const chooser = dialog.getByRole("button", { name: "Select backup file", exact: true });
  await chooser.focus();
  const opening = page.waitForEvent("filechooser");
  await chooser.press("Enter");
  await (await opening).setFiles({ name: "slow-malformed.json", mimeType: "application/json", buffer: Buffer.from("{") });
  await expect(dialog.getByText("Reading and validating backup…")).toBeVisible();
  await expect(chooser).toBeFocused();
  await page.waitForFunction(() => "releaseBackupCheck" in window);
  await page.evaluate(() => (Reflect.get(window, "releaseBackupCheck") as () => void)());
  await expect(dialog.getByRole("alert")).toHaveText("This file is not valid JSON.");
  await expect(chooser).toBeFocused();
  await expect(chooser).toBeEnabled();
  const retry = page.waitForEvent("filechooser");
  await page.keyboard.press("Enter");
  await (await retry).setFiles({ name: "wrong-shape.json", mimeType: "application/json", buffer: Buffer.from("{}") });
  await expect(dialog.getByRole("alert")).toHaveText("This is not a valid ResearchQuest backup.");
  await expect(chooser).toBeFocused();
});
