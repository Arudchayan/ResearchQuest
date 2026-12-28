import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

const KEY = "researchquest-focus-timer";
const TITLE = "Draft the confidential rebuttal";

test.beforeEach(async ({ context }) => enableDemoMode(context));

test("signing out sets the intention aside; a reload and signing back in keep it (#997)", async ({ page }) => {
  await gotoDemoView(page, "/focus");
  await page.getByLabel("Focus without an entity").fill(TITLE);
  await page.getByRole("button", { name: "Use", exact: true }).click();
  await page.getByRole("button", { name: "Start focus", exact: true }).click();
  await page.reload();
  await expect(page.getByText(TITLE).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue", exact: true })).toBeVisible();

  // The demo offers Exit demo instead, which would start over from the sample data.
  await page.evaluate(async (path) => {
    const { signOutOfWorkspace } = await import(path) as typeof import("../src/lib/signOut");
    await signOutOfWorkspace(undefined);
  }, "/src/lib/signOut.ts");
  await expect(page.getByLabel(/email/i)).toBeVisible();
  expect(await page.evaluate((key) => localStorage.getItem(key) ?? "", KEY)).not.toContain(TITLE);

  await page.getByLabel(/email/i).fill("back@example.com");
  await page.locator('input[type="password"]').fill("password123");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.locator("#main-content")).toBeVisible();
  await page.goto("/focus");
  await expect(page.getByText(TITLE).first()).toBeVisible();
});

test("a run another account left behind is not shown (#997)", async ({ context, page }) => {
  await context.addInitScript(([key, title]) => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem(key!, JSON.stringify({
      state: {
        ownerId: "another-account", status: "paused", sessionLength: 1500, remainingSec: 900,
        deadlineMs: null, runId: "theirs",
        selectedTarget: { type: "freeform", id: "freeform", title },
      },
      version: 0,
    }));
  }, [KEY, TITLE]);
  await gotoDemoView(page, "/focus");
  await expect(page.getByRole("button", { name: "Start focus", exact: true })).toBeDisabled();
  await expect(page.getByText(TITLE)).toHaveCount(0);
  await expect(page.getByLabel("Focus without an entity")).toHaveValue("");
});
