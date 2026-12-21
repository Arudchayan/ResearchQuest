import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

declare global {
  interface Window {
    focusRouteReturn: {
      respond?: () => void;
      writes: Array<{ id: string; completed_at: string }>;
      awards: number;
      rowCount: () => number;
    };
  }
}

// A first write whose response is held; the fixture decides how it settles.
const outcomes = [
  { outcome: "rejected" },
  { outcome: "response lost" },
] as const;

async function installFixture(context: import("@playwright/test").BrowserContext, outcome: string) {
  await context.route("**/src/lib/demoSupabase.ts", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      body: `${await response.text()}
        const outcome = ${JSON.stringify(outcome)};
        tables.focus_sessions = [];
        const control = window.focusRouteReturn = {
          writes: [],
          awards: 0,
          rowCount: () => tables.focus_sessions.length,
        };
        const originalRpc = demoSupabase.rpc.bind(demoSupabase);
        demoSupabase.rpc = (name, payload) => {
          if (name === "award_xp" && payload?.p_action === "complete_focus_session") control.awards += 1;
          return originalRpc(name, payload);
        };
        const originalFrom = demoSupabase.from.bind(demoSupabase);
        demoSupabase.from = (table) => {
          const query = originalFrom(table);
          if (table !== "focus_sessions") return query;
          const upsert = query.upsert.bind(query);
          query.upsert = (payload, options) => {
            control.writes.push(payload);
            if (control.writes.length > 1) return upsert(payload, options);
            const committed = outcome === "rejected" ? null : upsert(payload, options);
            return Promise.resolve(committed).then(result => new Promise((resolve, reject) => {
              control.respond = () => outcome === "rejected"
                ? resolve({ error: { message: "Fixture: write rejected" } })
                : reject(new Error("Fixture: response lost after commit"));
            }));
          };
          return query;
        };
      `,
    });
  });
}

async function completeRun(page: import("@playwright/test").Page) {
  await gotoDemoView(page, "/tasks");
  await page.getByRole("button", {
    name: "Open in Focus: Read RAG paper and capture three takeaways",
  }).click();
  await page.getByRole("button", { name: "Start focus", exact: true }).click();
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
  await page.clock.fastForward(25 * 60_000);
  await expect(page.getByText("Session complete", { exact: true })).toBeVisible();
  await page.waitForFunction(() => !!window.focusRouteReturn.respond && window.focusRouteReturn.awards === 1);
}

const receiptOf = (page: import("@playwright/test").Page) =>
  page.getByRole("status").filter({ hasText: /Saving session|Session recorded|Session save not confirmed/ });

for (const { outcome } of outcomes) {
  test(`a save that settles while Focus is unmounted can be retried with the same row: ${outcome}`, async ({ page, context }) => {
    await enableDemoMode(context);
    await page.clock.install({ time: new Date("2026-06-15T12:00:00") });
    await installFixture(context, outcome);
    await completeRun(page);

    await page.getByRole("link", { name: "Tasks", exact: true }).click();
    await expect(receiptOf(page)).toHaveCount(0);
    await page.evaluate(() => window.focusRouteReturn.respond?.());
    await page.getByRole("link", { name: /^Focus( Studio)?$/ }).click();
    await expect(receiptOf(page)).toHaveText("Session save not confirmed");

    await page.getByRole("button", { name: "Retry saving session" }).click();
    await expect(receiptOf(page)).toHaveText("Session recorded");

    const result = await page.evaluate(() => ({
      writes: window.focusRouteReturn.writes,
      rows: window.focusRouteReturn.rowCount(),
      awards: window.focusRouteReturn.awards,
    }));
    expect(result.writes).toHaveLength(2);
    expect(result.writes[1]).toEqual(result.writes[0]);
    expect(result.rows).toBe(1);
    expect(result.awards).toBe(1);
  });
}

test("a response that settles after Reset never republishes the receipt", async ({ page, context }) => {
  await enableDemoMode(context);
  await page.clock.install({ time: new Date("2026-06-15T12:00:00") });
  await installFixture(context, "response lost");
  await completeRun(page);

  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await page.evaluate(() => window.focusRouteReturn.respond?.());
  await expect(receiptOf(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Retry saving session" })).toHaveCount(0);
});
