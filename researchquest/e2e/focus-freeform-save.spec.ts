import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

test("Free Focus records a null target and Today still counts it after reload", async ({ page, context }) => {
  await enableDemoMode(context);
  await page.clock.install({ time: new Date("2026-06-15T12:00:00") });
  await gotoDemoView(page, "/focus");
  await page.getByRole("link", { name: "Today", exact: true }).click();
  const total = page.getByText("Today's focus", { exact: true }).locator("../..").getByText(/^\d+ min$/);
  await expect(total).toHaveText("70 min");
  await page.getByRole("link", { name: /^Focus( Studio)?$/ }).click();

  const intention = page.getByRole("textbox", { name: "Focus without an entity" });
  await intention.fill("Read the synthetic draft");
  await intention.press("Enter");
  await page.getByRole("button", { name: "Start focus", exact: true }).click();
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
  await page.clock.fastForward(25 * 60_000);
  await expect(page.getByText("Session recorded", { exact: true })).toBeVisible();

  await page.getByRole("link", { name: "Today", exact: true }).click();
  await expect(total).toHaveText("95 min");
  await page.reload();
  await expect(total).toHaveText("95 min");
  const rows = await page.evaluate(() => {
    const persisted = JSON.parse(localStorage.getItem("rq_demo_tables_v1") ?? "{}");
    return (persisted.focus_sessions ?? []).filter((row: { target_type: string }) => row.target_type === "freeform");
  });
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ target_type: "freeform", target_id: null, duration_seconds: 1500 });
  expect(rows[0].id).toMatch(/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i);
});
