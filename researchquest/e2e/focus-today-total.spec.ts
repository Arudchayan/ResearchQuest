import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

declare global {
  interface Window {
    focusResponseTest: {
      releaseInitial?: () => void;
      releaseSave?: () => void;
      reads: number;
    };
  }
}

for (const order of ["save first", "realtime read first", "stale read last", "reset before response"] as const) {
  test(`Today shows one saved Focus session with ${order}`, async ({ page, context }) => {
    await enableDemoMode(context);
    await page.clock.install({ time: new Date("2026-06-15T12:00:00") });
    await context.route("**/src/lib/demoSupabase.ts", async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        response,
        body: `${await response.text()}
          const order = ${JSON.stringify(order)};
          const control = window.focusResponseTest = { reads: 0 };
          const freshPage = !sessionStorage.getItem("focus-response-test-started");
          sessionStorage.setItem("focus-response-test-started", "1");
          if (freshPage) tables.focus_sessions = [];

          let saved = false;
          const holdInitial = new Promise(done => { control.releaseInitial = done; });
          const originalFrom = demoSupabase.from.bind(demoSupabase);
          demoSupabase.from = (table) => {
            const query = originalFrom(table);
            if (table !== "focus_sessions") return query;
            const execute = query.then.bind(query);
            query.then = (resolve, reject) => execute((result) => {
              if (query.operation === "insert") {
                saved = true;
                if (freshPage && (order === "realtime read first" || order === "reset before response")) {
                  return new Promise(done => { control.releaseSave = () => done(result); });
                }
                return result;
              }
              control.reads += 1;
              if (freshPage && order === "stale read last" && !saved) {
                return holdInitial.then(() => result);
              }
              return result;
            }).then(resolve, reject);
            return query;
          };

          if (order === "save first" || order === "reset before response") {
            const originalChannel = demoSupabase.channel.bind(demoSupabase);
            demoSupabase.channel = (name) => {
              const channel = originalChannel(name);
              if (name.startsWith("focus_sessions_sync_")) channel.on = () => channel;
              return channel;
            };
          }
        `,
      });
    });

    await gotoDemoView(page, "/tasks");
    await expect.poll(() => page.evaluate(() => window.focusResponseTest.reads)).toBeGreaterThan(0);

    await page.getByRole("button", {
      name: "Open in Focus: Read RAG paper and capture three takeaways",
    }).click();
    await page.getByRole("button", { name: "Start focus", exact: true }).click();
    await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
    await page.clock.fastForward(25 * 60_000);
    await expect(page.getByText("Session complete", { exact: true })).toBeVisible();
    await page.clock.runFor(750);
    if (order === "reset before response") {
      await page.waitForFunction(() => !!window.focusResponseTest.releaseSave);
      await page.getByRole("button", { name: "Reset", exact: true }).click();
      await expect(page.getByText("Session complete", { exact: true })).toHaveCount(0);
    }
    await page.getByRole("link", { name: "Today", exact: true }).click();

    const total = page.getByText("Today's focus", { exact: true }).locator("../..").getByText(/^\d+ min$/);
    if (order === "reset before response") {
      await expect(total).toHaveText("0 min");
      await page.evaluate(() => window.focusResponseTest.releaseSave?.());
    }
    await expect(total).toHaveText("25 min");
    if (order === "realtime read first" || order === "stale read last") {
      // Release the older response only after Today has displayed the saved row.
      await page.evaluate(async (release) => {
        window.focusResponseTest[release]!();
        await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      }, order === "realtime read first" ? "releaseSave" : "releaseInitial");
      await expect(total).toHaveText("25 min");
    }

    if (order === "reset before response") {
      await page.getByRole("link", { name: /^Focus( Studio)?$/ }).click();
      await expect(page.getByText("Session recorded", { exact: true })).toHaveCount(0);
      await page.getByRole("link", { name: "Today", exact: true }).click();
    }
    await page.reload();
    await expect(total).toHaveText("25 min");
    expect(await page.evaluate(() => {
      const persisted = JSON.parse(localStorage.getItem("rq_demo_tables_v1") ?? "{}");
      return persisted.focus_sessions.length;
    })).toBe(1);
  });
}
