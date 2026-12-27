import { expect, test } from "@playwright/test";
import { AXE_THEMES, enableDemoMode, expectAxeTheme, expectNoAxeViolations, gotoDemoView } from "./a11y";

for (const theme of AXE_THEMES) {
  test.describe(`Insights · ${theme}`, () => {
    test.use({ colorScheme: theme, viewport: { width: theme === "light" ? 1280 : 360, height: 800 } });

    test("opens through navigation and shows the demo counts in accessible tables", async ({ page, context }, testInfo) => {
      await enableDemoMode(context);
      await gotoDemoView(page, "/tasks");
      if (theme === "dark") await page.getByRole("button", { name: "Library", exact: true }).click();
      await page.getByRole("link", { name: "Insights", exact: true }).click();
      await expect(page).toHaveURL(/\/insights$/);
      await expect(page).toHaveTitle("Insights | ResearchQuest");
      await expectAxeTheme(page, theme);
      const opening = async (name: string) => {
        const chart = page.getByRole("region", { name, exact: true });
        await chart.locator("summary").focus();
        await page.keyboard.press("Enter");
        return chart.getByRole("table", { name });
      };
      await expect((await opening("Paper reading status")).getByRole("row", { name: /^Read 11$/ })).toBeVisible();
      await expect((await opening("Focus time")).getByRole("row").last()).toContainText("125");
      await expect((await opening("Focus by topic")).getByRole("row", { name: /Memory.*60/ })).toBeVisible();
      await page.getByLabel("Weekly date range").selectOption("4");
      await expect((await opening("Notes created")).getByRole("row")).toHaveCount(5);
      await expect(page.getByRole("region", { name: "Focus time" })).toBeVisible();
      await expectNoAxeViolations(page, { testInfo });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
    });
  });
}

for (const moveFocus of [false, true]) {
test(`Focus topic retry keeps totals and ${moveFocus ? "does not steal moved focus" : "moves focus into the result"}`, async ({ page, context }) => {
  await enableDemoMode(context);
  await page.route("https://example.supabase.co/**", (route) => route.abort());
  await context.route("**/src/lib/demoSupabase.ts", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      body: `${await response.text()}
        let failNoteLinks = true;
        let holdRetry = true;
        const retryHeld = new Promise(done => { window.finishInsightRetry = done; });
        window.insightsFixtureReads = { sessions: 0, noteLinks: 0 };
        const originalFrom = demoSupabase.from.bind(demoSupabase);
        demoSupabase.from = (table) => {
          const query = originalFrom(table);
          const select = query.select.bind(query);
          const execute = query.then.bind(query);
          let columns;
          query.select = (value, ...args) => { columns = value; return select(value, ...args); };
          query.then = (resolve, reject) => {
            if (table === "focus_sessions" && columns === "id,duration_seconds,target_type,target_id,completed_at") {
              window.insightsFixtureReads.sessions++;
            }
            if (table === "topic_notes" && columns === "id,topic_id,note_id") {
              window.insightsFixtureReads.noteLinks++;
              if (failNoteLinks) {
                failNoteLinks = false;
                return Promise.resolve({ data: null, error: { message: "Synthetic links unavailable" } }).then(resolve, reject);
              }
              if (holdRetry) {
                holdRetry = false;
                return retryHeld.then(() => execute(resolve, reject));
              }
            }
            return execute(resolve, reject);
          };
          return query;
        };
      `,
    });
  });

  await gotoDemoView(page, "/insights");
  await expect(page.getByText("Couldn’t load the focus topic breakdown.")).toBeVisible();
  const weekly = page.getByRole("region", { name: "Focus time", exact: true });
  await weekly.locator("summary").press("Enter");
  await expect(weekly.getByRole("row").last()).toContainText("125");
  const before = await page.evaluate(() => Reflect.get(window, "insightsFixtureReads"));
  const retry = page.getByRole("button", { name: "Retry focus topic breakdown" });
  await retry.press("Enter");
  await expect(retry).toBeFocused();
  if (moveFocus) await weekly.locator("summary").focus();
  await page.evaluate(() => Reflect.get(window, "finishInsightRetry")());
  const topic = page.getByRole("region", { name: "Focus by topic", exact: true });
  await expect(topic.locator("summary")).toBeVisible();
  await expect((moveFocus ? weekly : topic).locator("summary")).toBeFocused();
  await topic.locator("summary").press("Enter");
  await expect(topic.getByRole("row", { name: /Memory.*60/ })).toBeVisible();
  await expect(weekly.getByRole("row").last()).toContainText("125");
  const after = await page.evaluate(() => Reflect.get(window, "insightsFixtureReads"));
  expect(after.sessions).toBe(before.sessions);
  expect(after.noteLinks).toBeGreaterThan(before.noteLinks);
});
}
