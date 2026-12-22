import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

test("a delayed Today save does not clear another tab’s newer draft", async ({ page, context }) => {
  await enableDemoMode(context);
  // This test runs on the dev server, where the synthetic demo adapter is an
  // independently served module. No application requests touch live services.
  await page.route("**/src/lib/demoSupabase.ts", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      body: `${await response.text()}
        const from = demoSupabase.from.bind(demoSupabase);
        const state = window.todayDraftTest = { calls: 0, waiting: false };
        const gate = new Promise(resolve => { state.release = resolve; });
        demoSupabase.from = table => {
          const query = from(table);
          if (table !== "tasks") return query;
          const insert = query.insert.bind(query);
          query.insert = (...args) => {
            if (JSON.stringify(args).includes("Save from tab A")) {
              state.calls++;
              const then = query.then.bind(query);
              query.then = (resolve, reject) => {
                state.waiting = true;
                return gate.then(() => then(resolve, reject), reject);
              };
            }
            return insert(...args);
          };
          return query;
        };
      `,
    });
  });
  await gotoDemoView(page, "/tasks");
  await page.getByRole("link", { name: "Today", exact: true }).click();
  const box = (tab: typeof page) => tab.getByRole("region", { name: "Today" });
  const draft = (tab: typeof page) => box(tab).getByLabel("Add what you will do today");
  await draft(page).fill("Save from tab A");
  const second = await context.newPage();
  await gotoDemoView(second, "/tasks");
  await second.getByRole("link", { name: "Today", exact: true }).click();
  await box(page).getByRole("button", { name: "Add", exact: true }).click();
  await expect.poll(() => page.evaluate(() => Reflect.get(window, "todayDraftTest")?.waiting)).toBe(true);
  await draft(second).fill("Save from tab A revised");
  await page.evaluate(() => Reflect.get(window, "todayDraftTest").release());
  await expect(box(page).getByRole("button", { name: "Open task: Save from tab A", exact: true })).toHaveCount(1);
  await expect(draft(page)).toHaveValue("");
  await second.reload();
  await expect(draft(second)).toHaveValue("Save from tab A revised");
  expect(await page.evaluate(() => Reflect.get(window, "todayDraftTest").calls)).toBe(1);
});

test("manually clearing a stale Today input preserves the other tab's newer draft", async ({ page, context }) => {
  await enableDemoMode(context);
  const open = async (tab: typeof page) => {
    await gotoDemoView(tab, "/tasks");
    await tab.getByRole("link", { name: "Today", exact: true }).click();
  };
  const draft = (tab: typeof page) => tab.getByRole("region", { name: "Today" }).getByLabel("Add what you will do today");
  await open(page);
  await draft(page).fill("Old draft");
  const second = await context.newPage();
  await open(second);
  await draft(second).fill("Newer still-unsaved draft");

  await draft(page).clear();
  await expect(draft(page)).toHaveValue("");
  await second.reload();
  await expect(draft(second)).toHaveValue("Newer still-unsaved draft");

  await draft(second).clear();
  await second.reload();
  await expect(draft(second)).toHaveValue("");
});
