import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";
import { backupDigest } from "../src/utils/backupIntegrity";

for (const width of [390, 1280]) {
  test(`large backup worker stays cancellable and a later file wins (${width}px)`, async ({ page, context }) => {
    await enableDemoMode(context);
    await page.setViewportSize({ width, height: 844 });
    await page.addInitScript(() => {
      // Exercise a real worker, holding just the first File message so
      // keyboard cancellation is deterministic even on a fast machine.
      const NativeWorker = window.Worker;
      const counts = { held: 0, posted: 0, terminated: 0 };
      Object.defineProperty(window, "backupWorkerReceipt", { value: counts });
      window.Worker = class extends NativeWorker {
        override postMessage(message: unknown, options?: Transferable[] | StructuredSerializeOptions) {
          if (message instanceof File && message.name === "held.json") {
            counts.held++;
            return;
          }
          if (message instanceof File) counts.posted++;
          if (Array.isArray(options)) super.postMessage(message, options);
          else super.postMessage(message, options);
        }
        override terminate() { counts.terminated++; super.terminate(); }
      };
    });
    await gotoDemoView(page, "/");
    await page.getByRole("button", { name: "Go to full workspace" }).click();
    if (width === 390) await page.getByRole("button", { name: "Open sidebar" }).click();
    await page.getByRole("button", { name: "Data & Backup" }).click();
    const dialog = page.getByRole("dialog", { name: "Data Management" });
    await dialog.getByRole("tab", { name: "Import Data" }).click();
    const fileInput = dialog.getByLabel("Select a ResearchQuest JSON backup");
    const seed = {
      metadata: { appName: "ResearchQuest", version: "1.0" },
      notes: [{ id: "e5c56336-9463-46c6-b592-f3476480b21c", title: "Synthetic worker backup", markdown_body: "a".repeat(4_800_000) }],
      papers: [], tasks: [], ideas: [], topics: [],
    };
    const digest = await backupDigest(seed);
    const contents = Buffer.from(JSON.stringify({ ...seed, metadata: { ...seed.metadata, integrity: { algorithm: "SHA-256", digest } } }));
    expect(contents.byteLength).toBeLessThan(5 * 1024 * 1024);
    await fileInput.setInputFiles({ name: "held.json", mimeType: "application/json", buffer: contents });
    const cancel = dialog.getByRole("button", { name: "Cancel backup check" });
    await expect(cancel).toBeVisible();
    await expect(dialog.getByText("Reading and validating backup…")).toBeVisible();
    await expect.poll(() => page.evaluate(() => Reflect.get(window, "backupWorkerReceipt").held)).toBe(1);
    await expect(dialog.getByRole("button", { name: /^Import \d/ })).toHaveCount(0);
    await cancel.press("Enter");
    await expect(dialog.getByRole("button", { name: "Select backup file", exact: true })).toBeFocused();
    await expect(cancel).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => Reflect.get(window, "backupWorkerReceipt").terminated)).toBe(1);

    // The next near-limit file is sent through the real browser worker.
    await fileInput.setInputFiles({ name: "fresh.json", mimeType: "application/json", buffer: contents });
    await expect(dialog.getByRole("heading", { name: "fresh.json" })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Import 1 new record" })).toBeEnabled();
    await expect(dialog.getByRole("heading", { name: "held.json" })).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => Reflect.get(window, "backupWorkerReceipt").posted)).toBe(1);
    await expect.poll(() => page.evaluate(() => Reflect.get(window, "backupWorkerReceipt").terminated)).toBe(2);
    await dialog.getByRole("button", { name: "Cancel without importing" }).click();
    await expect(dialog.getByText("Upload Backup File")).toBeVisible();

    // The same background path also serves a local-only health check.
    await dialog.getByRole("tab", { name: "Backup health" }).click();
    await dialog.getByLabel("Backup file to check").setInputFiles({ name: "health.json", mimeType: "application/json", buffer: contents });
    const panel = dialog.getByRole("tabpanel", { name: "Backup health" });
    await expect(panel.getByText(/^Integrity check passed/)).toBeVisible();
    await expect(panel.getByText("Checked on this device only. Use Import Data to compare it with your workspace.")).toBeVisible();
    expect(await page.evaluate(() => Reflect.get(window, "backupWorkerReceipt").posted)).toBe(2);
    await expect.poll(() => page.evaluate(() => Reflect.get(window, "backupWorkerReceipt").terminated)).toBe(3);
  });
}
