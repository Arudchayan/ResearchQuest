import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { enableDemoMode, gotoDemoView } from "./a11y";

test.use({ timezoneId: "Europe/Zurich" });
for (const width of [390, 1280]) {
  test(`exports only a reviewed local date range at ${width}px`, async ({ page, context }) => {
    await enableDemoMode(context);
    await page.setViewportSize({ width, height: 844 });
    await page.clock.install({ time: new Date("2026-03-29T12:00:00+02:00") });
    await gotoDemoView(page, "/focus");
    await page.getByText("Export Focus history", { exact: true }).click();
    await page.getByLabel("From date").fill("2026-03-28");
    await page.getByLabel("Through date").fill("2026-03-29");
    const preview = page.getByRole("button", { name: "Preview Focus history" });
    const download = page.getByRole("button", { name: "Download Focus history JSON" });
    await preview.click();
    await expect(page.getByText("3 recorded sessions · 85 min")).toBeVisible();
    await page.getByLabel("From date").fill("2026-03-29");
    await expect(download).toHaveCount(0);
    await page.getByLabel("From date").fill("2026-03-28");
    await preview.click();
    const filePromise = page.waitForEvent("download");
    await download.click();
    const file = await filePromise;
    const path = await file.path();
    expect(path).not.toBeNull();
    const data = JSON.parse(await readFile(path!, "utf8"));
    expect(file.suggestedFilename()).toBe("focus-history-2026-03-28-2026-03-29.json");
    expect(data.range.start).toBe("2026-03-27T23:00:00.000Z");
    expect(data.range.end).toBe("2026-03-29T22:00:00.000Z");
    expect(data.sessions.map((row: { id: string }) => row.id).sort()).toEqual(["focus-0001", "focus-0002", "focus-0003"]);
    expect(Object.keys(data.sessions[0]).sort()).toEqual(["completed_at", "duration_seconds", "id", "target_type"]);
  });
}
