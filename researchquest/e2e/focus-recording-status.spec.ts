import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

declare global {
  interface Window {
    focusRecordingTest: {
      respond?: () => void;
      responseReady?: boolean;
      writes: number;
      ids: string[];
      rowCount: () => number;
    };
  }
}

const outcomes = [
  { outcome: "confirmed", status: "Session recorded", rows: 1 },
  { outcome: "rejected", status: "Session save not confirmed", rows: 0 },
  { outcome: "response lost", status: "Session save not confirmed", rows: 1 },
  { outcome: "two failures", status: "Session save not confirmed", rows: 1 },
  { outcome: "focus moved during retry", status: "Session save not confirmed", rows: 1 },
  { outcome: "focus moved before success", status: "Session save not confirmed", rows: 1 },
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
          const failsTwice = outcome === "two failures" || outcome === "focus moved during retry";
          tables.focus_sessions = [];
          const control = window.focusRecordingTest = {
            writes: 0,
            ids: [],
            rowCount: () => tables.focus_sessions.length,
          };
          const originalFrom = demoSupabase.from.bind(demoSupabase);
          demoSupabase.from = (table) => {
            const query = originalFrom(table);
            if (table !== "focus_sessions") return query;
            const upsert = query.upsert.bind(query);
            query.upsert = (payload, options) => {
              control.ids.push(payload.id);
              const first = ++control.writes === 1;
              if (!first) {
                if (failsTwice && control.writes === 2) {
                  return new Promise(resolve => {
                    control.respond = () => resolve({ error: { message: "Fixture: retry rejected" } });
                  });
                }
                const saved = upsert(payload, options);
                if (outcome === "focus moved before success") {
                  return Promise.resolve(saved).then(result => new Promise(resolve => {
                    control.respond = () => resolve(result);
                    control.responseReady = true;
                  }));
                }
                return saved;
              }
              const committed = outcome === "rejected" ? null : upsert(payload, options);
              return Promise.resolve(committed).then(result => new Promise((resolve, reject) => {
                control.respond = () => {
                  if (outcome === "response lost" || failsTwice || outcome === "focus moved before success") {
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
    await page.getByRole("button", {
      name: "Open in Focus: Read RAG paper and capture three takeaways",
    }).click();
    await page.getByRole("button", { name: "Start focus", exact: true }).click();
    await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
    await page.clock.fastForward(25 * 60_000);

    await expect(page.getByText("Session complete", { exact: true })).toBeVisible();
    const receipt = page.getByRole("status").filter({ hasText: /Saving session|Session recorded|Session save not confirmed/ });
    await expect(receipt).toHaveText("Saving session…");
    await page.waitForFunction(() => !!window.focusRecordingTest.respond);
    await page.evaluate(() => window.focusRecordingTest.respond?.());
    await expect(receipt).toHaveText(status);

    await page.getByRole("link", { name: "Tasks", exact: true }).click();
    await page.getByRole("link", { name: /^Focus( Studio)?$/ }).click();
    await expect(receipt).toHaveText(status);
    const retry = page.getByRole("button", { name: "Retry saving session" });
    expect(await page.evaluate(() => window.focusRecordingTest.rowCount())).toBe(rows);
    const failsTwice = outcome === "two failures" || outcome === "focus moved during retry";
    if (failsTwice) {
      await retry.focus();
      await page.keyboard.press("Enter");
      await expect(receipt).toHaveText("Saving session…");
      await expect(retry).toBeFocused();
      await expect(retry).toHaveAttribute("aria-disabled", "true");
      await page.keyboard.press("Enter");
      expect(await page.evaluate(() => window.focusRecordingTest.writes)).toBe(2);
      const reset = page.getByRole("button", { name: "Reset", exact: true });
      if (outcome === "focus moved during retry") await reset.focus();
      await page.evaluate(() => window.focusRecordingTest.respond?.());
      await expect(receipt).toHaveText("Session save not confirmed");
      if (outcome === "focus moved during retry") {
        await expect(reset).toBeFocused();
        await retry.focus();
      }
      await expect(retry).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(receipt).toHaveText("Session recorded");
      await expect(reset).toBeFocused();
    } else if (outcome === "focus moved before success") {
      await retry.focus();
      await page.keyboard.press("Enter");
      await expect(receipt).toHaveText("Saving session…");
      const elsewhere = page.getByRole("button", { name: "Start focus", exact: true });
      await elsewhere.focus();
      await page.waitForFunction(() => window.focusRecordingTest.responseReady);
      await page.evaluate(() => window.focusRecordingTest.respond?.());
      await expect(receipt).toHaveText("Session recorded");
      await expect(elsewhere).toBeFocused();
    } else if (outcome !== "confirmed") {
      await retry.click();
      await expect(receipt).toHaveText("Session recorded");
    }
    await expect(retry).toHaveCount(0);
    expect(await page.evaluate(() => ({
      writes: window.focusRecordingTest.writes,
      distinctIds: new Set(window.focusRecordingTest.ids).size,
      rows: window.focusRecordingTest.rowCount(),
    }))).toEqual({ writes: outcome === "confirmed" ? 1 : failsTwice ? 3 : 2, distinctIds: 1, rows: 1 });

    await page.getByRole("button", { name: "Reset", exact: true }).click();
    await expect(receipt).toHaveCount(0);
    await expect(retry).toHaveCount(0);
  });
}
