import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";

const { RQ_BACKUP_HEALTH_EMAIL: email, RQ_BACKUP_HEALTH_PASSWORD: password } = process.env;
test("signed-in Backup health inspects files without writes or reminder changes", async ({ page, context }) => {
  test.skip(!email || !password, "Requires a disposable signed-in fixture account");
  await context.route("**/*", route => new URL(route.request().url()).hostname === "127.0.0.1"
    ? route.continue() : route.abort());
  await page.goto("/");
  await page.getByLabel(/^Email$/).fill(email!);
  await page.getByLabel(/^Password$/).fill(password!);
  await page.getByRole("button", { name: /^Sign In$/i }).click();
  await page.getByRole("button", { name: "Data & Backup" }).click();
  const dialog = page.getByRole("dialog", { name: "Data Management" });
  const download = page.waitForEvent("download");
  await dialog.getByRole("button", { name: /^Download Backup/ }).click();
  const data = JSON.parse(await readFile(await (await download).path(), "utf8"));
  expect(data.metadata.consistency).toBe("verified");
  expect([data.tasks.length, data.notes.length, data.papers.length, data.researchGoals.length]).toEqual([1, 2, 1, 1]);
  const writes: string[] = [];
  page.on("request", r => {
    const path = new URL(r.url()).pathname;
    if (path.startsWith("/rest/v1/") && ["POST", "PUT", "PATCH", "DELETE"].includes(r.method())) writes.push(path);
  });
  const before = await page.evaluate(() => {
    const state = Object.entries(localStorage);
    const storageWrites: string[] = [];
    for (const method of ["setItem", "removeItem", "clear"] as const) {
      const original = Storage.prototype[method];
      Object.defineProperty(Storage.prototype, method, { configurable: true, value: function (...args: unknown[]) {
        storageWrites.push(method);
        return Reflect.apply(original, this, args);
      }});
    }
    Object.defineProperty(window, "healthStorageWrites", { value: storageWrites });
    return state;
  });
  await dialog.getByRole("tab", { name: "Backup health" }).click();
  const panel = dialog.getByRole("tabpanel", { name: "Backup health" });
  await expect(panel.getByText("Verified", { exact: true })).toBeVisible();
  for (const [label, count] of [["Tasks", 1], ["Notes", 2], ["Papers", 1], ["Research goals", 1]] as const) {
    await expect(panel.getByText(label, { exact: true }).locator("..")).toHaveText(`${label}${count}`);
  }
  const picker = panel.getByLabel("Backup file to check");
  const buffer = (value: unknown) => ({ name: "renamed.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(value)) });
  await picker.setInputFiles(buffer(data));
  await expect(panel.getByText(/Restore Preview: 5 items already exist here/)).toBeVisible();
  await picker.setInputFiles(buffer({ ...data, metadata: { ...data.metadata, consistency: "unverified" } }));
  await expect(panel.getByText("Unverified", { exact: true })).toBeVisible();
  await picker.setInputFiles({ name: "broken.json", mimeType: "application/json", buffer: Buffer.from("{") });
  await expect(panel.getByRole("alert")).toHaveText("This file is not valid JSON.");
  await expect(panel.locator("dl")).toHaveCount(0);
  expect(writes).toEqual([]);
  expect(await page.evaluate(() => Object.entries(localStorage))).toEqual(before);
  expect(await page.evaluate(() => Reflect.get(window, "healthStorageWrites"))).toEqual([]);
});
