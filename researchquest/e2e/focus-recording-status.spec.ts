import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

declare global {
  interface Window {
    focusRecordingTest: {
      respond?: () => void;
      inserts: number;
      focusAwards: number;
      attempts: Array<{ id: string; completed_at: string }>;
      rowCount: () => number;
    };
  }
}

const outcomes = [
  { outcome: "confirmed", status: "Session recorded", rows: 1 },
  { outcome: "rejected", status: "Session save not confirmed", rows: 0 },
  { outcome: "response lost", status: "Session save not confirmed", rows: 1 },
  { outcome: "reset while pending", status: "", rows: 1 },
] as const;

for (const { outcome, status } of outcomes) {
  test(`shows the Focus session recording status for outcome: ${outcome}`, async ({ page, context }) => {
    await enableDemoMode(context);
    await page.clock.install({ time: new Date("2026-06-15T12:00:00") });
    await context.route("**/src/lib/demoSupabase.ts", async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        response,
        body: `${await response.text()}
          const outcome = ${JSON.stringify(outcome)};
          tables.focus_sessions = [];
          const control = window.focusRecordingTest = {
            inserts: 0,
            focusAwards: 0,
            attempts: [],
            rowCount: () => tables.focus_sessions.length,
          };
          const originalRpc = demoSupabase.rpc.bind(demoSupabase);
          demoSupabase.rpc = (name, payload) => {
            if (name === "award_xp" && payload?.p_action === "complete_focus_session") control.focusAwards += 1;
            return originalRpc(name, payload);
          };
          const originalFrom = demoSupabase.from.bind(demoSupabase);
          demoSupabase.from = (table) => {
            const query = originalFrom(table);
            if (table !== "focus_sessions") return query;
            const insert = query.insert.bind(query);
            query.insert = (payload) => {
              control.inserts += 1;
              control.attempts.push(payload);
              // Only the first attempt misbehaves; a retry reaches the store.
              const faulty = control.inserts === 1;
              const committed = faulty && outcome === "rejected" ? null : insert(payload);
              return Promise.resolve(committed).then(result => new Promise((resolve, reject) => {
                control.respond = () => {
                  if (faulty && outcome === "response lost") {
                    reject(new Error("Fixture: response lost after commit"));
                  } else if (faulty && outcome === "rejected") {
                    resolve({ error: { message: "Fixture: write rejected" } });
                  } else {
                    resolve(result);
                  }
                };
              }));
            };
            return query;
          };
        `,
      });
    });

    await gotoDemoView(page, "/tasks");
    await page.getByRole("button", {
      name: "Open in Focus: Read RAG paper and capture three takeaways",
    }).click();
    await page.getByRole("button", { name: "Start focus", exact: true }).click();
    await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
    await page.clock.fastForward(25 * 60_000);

    await expect(page.getByText("Session complete", { exact: true })).toBeVisible();
    const receipt = page.getByRole("status").filter({ hasText: /Saving session|Session recorded|Session save not confirmed/ });
    await expect(receipt).toHaveText("Saving session…");
    await page.waitForFunction(() => !!window.focusRecordingTest.respond && window.focusRecordingTest.focusAwards === 1);
    if (outcome === "reset while pending") {
      await page.getByRole("button", { name: "Reset", exact: true }).click();
      await page.evaluate(() => window.focusRecordingTest.respond?.());
      await expect(receipt).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Retry save", exact: true })).toHaveCount(0);
      return;
    }
    await page.getByRole("link", { name: "Tasks", exact: true }).click();
    await expect(receipt).toHaveCount(0);
    // Settle the request after the Focus route has actually unmounted.
    await page.evaluate(() => window.focusRecordingTest.respond?.());
    await page.getByRole("link", { name: /^Focus( Studio)?$/ }).click();
    await expect(receipt).toHaveText(status);
    const retry = page.getByRole("button", { name: "Retry save", exact: true });
    if (status === "Session recorded") {
      await expect(retry).toHaveCount(0);
    } else {
      // Retrying the same completed run lands exactly one row, even when the
      // first attempt had already committed before its response was lost.
      await retry.click();
      await expect(receipt).toHaveText("Saving session…");
      await page.waitForFunction(() => window.focusRecordingTest.inserts === 2);
      const attempts = await page.evaluate(() => window.focusRecordingTest.attempts);
      expect(attempts[1]).toEqual(attempts[0]);
      await page.evaluate(() => window.focusRecordingTest.respond?.());
      await expect(receipt).toHaveText("Session recorded");
      await expect(retry).toHaveCount(0);
    }
    await page.getByRole("button", { name: "Reset", exact: true }).click();
    await expect(receipt).toHaveCount(0);

    expect(await page.evaluate(() => ({
      inserts: window.focusRecordingTest.inserts,
      rows: window.focusRecordingTest.rowCount(),
      awards: window.focusRecordingTest.focusAwards,
    }))).toEqual({ inserts: status === "Session recorded" ? 1 : 2, rows: 1, awards: 1 });
  });
}
