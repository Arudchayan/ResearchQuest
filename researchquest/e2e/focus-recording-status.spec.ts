import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

declare global {
  interface Window {
    focusRecordingTest: {
      respond?: () => void;
      inserts: number;
      retries: number;
      samePayload: boolean;
      targetId: string | null;
      rowCount: () => number;
    };
  }
}

const outcomes = [
  { outcome: "confirmed", status: "Session recorded", rows: 1 },
  { outcome: "free focus", status: "Session recorded", rows: 1 },
  { outcome: "rejected", status: "Session save not confirmed", rows: 0 },
  { outcome: "response lost", status: "Session save not confirmed", rows: 1 },
] as const;

for (const { outcome, status, rows } of outcomes) {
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
            retries: 0,
            samePayload: true,
            targetId: null,
            rowCount: () => tables.focus_sessions.length,
          };
          let firstRow;
          const originalFrom = demoSupabase.from.bind(demoSupabase);
          demoSupabase.from = (table) => {
            const query = originalFrom(table);
            if (table !== "focus_sessions") return query;
            const insert = query.insert.bind(query);
            const upsert = query.upsert.bind(query);
            query.upsert = (payload, options) => {
              control.retries += 1;
              control.samePayload &&= JSON.stringify(payload) === firstRow;
              return upsert(payload, options);
            };
            query.insert = (payload) => {
              control.inserts += 1;
              control.targetId = payload.target_id;
              firstRow = JSON.stringify(payload);
              const committed = outcome === "rejected" ? null : insert(payload);
              return Promise.resolve(committed).then(result => new Promise((resolve, reject) => {
                control.respond = () => {
                  if (outcome === "response lost") {
                    reject(new Error("Fixture: response lost after commit"));
                  } else if (outcome === "rejected") {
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
    if (outcome === "free focus") {
      await page.getByRole("link", { name: /^Focus( Studio)?$/ }).click();
      await page.getByRole("textbox", { name: "Focus without an entity" }).fill("Writing");
      await page.getByRole("button", { name: "Use", exact: true }).click();
    } else {
      await page.getByRole("button", {
        name: "Open in Focus: Read RAG paper and capture three takeaways",
      }).click();
    }
    await page.getByRole("button", { name: "Start focus", exact: true }).click();
    await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
    await page.clock.fastForward(25 * 60_000);

    await expect(page.getByText("Session complete", { exact: true })).toBeVisible();
    const receipt = page.getByRole("status").filter({ hasText: /Saving session|Session recorded|Session save not confirmed/ });
    await expect(receipt).toHaveText("Saving session…");
    await page.waitForFunction(() => !!window.focusRecordingTest.respond);
    await page.getByRole("link", { name: "Tasks", exact: true }).click();
    await page.evaluate(() => window.focusRecordingTest.respond?.());
    await page.getByRole("link", { name: /^Focus( Studio)?$/ }).click();
    await expect(receipt).toHaveText(status);
    expect(await page.evaluate(() => window.focusRecordingTest.rowCount())).toBe(rows);
    const retry = page.getByRole("button", { name: "Retry save" });
    const didRetry = status === "Session save not confirmed";
    if (didRetry) {
      await retry.click();
      await expect(receipt).toHaveText("Session recorded");
    }
    await expect(retry).toHaveCount(0);
    if (outcome === "free focus") expect(await page.evaluate(() => window.focusRecordingTest.targetId)).toBeNull();
    await page.getByRole("button", { name: "Reset", exact: true }).click();
    await expect(receipt).toHaveCount(0);

    expect(await page.evaluate(() => ({
      inserts: window.focusRecordingTest.inserts,
      retries: window.focusRecordingTest.retries,
      samePayload: window.focusRecordingTest.samePayload,
      rows: window.focusRecordingTest.rowCount(),
    }))).toEqual({ inserts: 1, retries: didRetry ? 1 : 0, samePayload: true, rows: 1 });
  });
}
