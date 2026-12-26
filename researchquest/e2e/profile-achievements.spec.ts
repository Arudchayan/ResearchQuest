import { expect, test } from "@playwright/test";
import { DEMO_USER_ID } from "../src/lib/demo";
import { buildDemoTables } from "../src/lib/demoData";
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
  await expect(firstPaper.getByText(/XP awarded/)).toHaveCount(0);
  await expect(badges.getByRole("article", { name: "Task Warrior - Locked" })).toBeVisible();
  await expect(badges.getByRole("article", { name: / - Locked$/ }).first()).toBeVisible();
  // Newer catalogue badges are computed locally from the seeded focus session.
  await expect(badges.getByRole("article", { name: "Deep Focus - Unlocked" })).toBeVisible();
  await expect(badges.getByRole("article", { name: "Focus Regular - Locked" })).toContainText("To unlock:");
  await page.keyboard.press("Escape");
  await expect(profile).toBeHidden();
  await expect(opener).toBeFocused();
  await opener.press("Enter");
  await expect(overview).toHaveAttribute("aria-selected", "true");
  expect(backendRequests).toBe(0);
});

test("demo Task Warrior uses saved tasks, not the pre-awarded badge", async ({ context, page }) => {
  const backend: string[] = [];
  await page.route("https://example.supabase.co/**", route => {
    backend.push(route.request().url());
    return route.abort();
  });
  await enableDemoMode(context);
  const data = buildDemoTables();
  data.tasks = Array.from({ length: 25 }, (_, i) => ({
    ...data.tasks[0], id: `test-task-${i}`, user_id: DEMO_USER_ID, title: `Test task ${i}`, completed: i < 24,
  }));
  data.research_achievements = [{ user_id: DEMO_USER_ID, achievement_type: "task_warrior", xp_awarded: 500 }];
  await context.addInitScript((tables) => {
    const key = "rq_demo_tables_v1";
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(tables));
  }, data);
  await gotoDemoView(page, "/tasks");
  const openBadges = async () => {
    await page.getByRole("button", { name: "User profile", exact: true }).first().click();
    const profile = page.getByRole("dialog", { name: "Researcher profile", exact: true });
    await profile.getByRole("tab", { name: "Achievements", exact: true }).click();
    return profile;
  };
  await expect((await openBadges()).getByRole("article", { name: "Task Warrior - Locked" })).toBeVisible();
  const before = await page.evaluate(() => {
    const key = "rq_demo_tables_v1";
    const data = JSON.parse(localStorage.getItem(key)!);
    data.tasks[24].completed = true;
    localStorage.setItem(key, JSON.stringify(data));
    return data;
  });
  await page.reload();
  const earned = (await openBadges()).getByRole("article", { name: "Task Warrior - Unlocked" });
  await expect(earned).toBeVisible();
  await expect(earned.getByText(/XP awarded/)).toHaveCount(0);
  const after = await page.evaluate(() => JSON.parse(localStorage.getItem("rq_demo_tables_v1")!));
  for (const key of ["research_achievements", "xp_activities", "user_profiles"]) {
    expect(after[key]).toEqual(before[key]);
  }
  expect(backend).toEqual([]);
});
