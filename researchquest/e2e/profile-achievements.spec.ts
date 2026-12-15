import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

test("the demo profile shows earned and locked badges without contacting Supabase", async ({ context, page }) => {
  let backendRequests = 0;
  await page.route("https://example.supabase.co/**", (route) => {
    backendRequests++;
    return route.abort();
  });
  await enableDemoMode(context);
  await gotoDemoView(page, "/tasks");
  const opener = page.getByRole("button", { name: "User profile", exact: true }).first();
  await opener.focus();
  await page.keyboard.press("Enter");
  const profile = page.getByRole("dialog", { name: "Researcher profile", exact: true });
  const overview = profile.getByRole("tab", { name: "Overview", exact: true });
  const achievements = profile.getByRole("tab", { name: "Achievements", exact: true });
  await expect(overview).toHaveAttribute("aria-selected", "true");
  await expect(profile.getByRole("region", { name: "Achievements", exact: true })).toHaveCount(0);
  await overview.focus();
  await page.keyboard.press("ArrowRight");
  await expect(achievements).toBeFocused();
  await expect(achievements).toHaveAttribute("aria-selected", "true");
  const badges = profile.getByRole("region", { name: "Achievements", exact: true });
  const firstPaper = badges.getByRole("article", { name: "First Paper - Unlocked" });
  await expect(firstPaper.getByText("50 XP awarded")).toBeVisible();
  await expect(badges.getByRole("article", { name: / - Locked$/ }).first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(profile).toBeHidden();
  await expect(opener).toBeFocused();
  await opener.press("Enter");
  await expect(overview).toHaveAttribute("aria-selected", "true");
  expect(backendRequests).toBe(0);
});
