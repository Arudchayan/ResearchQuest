import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

test("Papers stays usable during a failed refresh and retries in place", async ({ page, context, isMobile }) => {
  await enableDemoMode(context);
  await context.route("**/src/lib/demoSupabase.ts", async (route) => {
    const response = await route.fetch();
    // Fail the ordered list read only. The app still uses its real cache,
    // route, and retry handler, and the next read goes to the normal demo.
    await route.fulfill({
      response,
      body: `${await response.text()}
        const originalFrom = demoSupabase.from.bind(demoSupabase);
        demoSupabase.from = (table) => {
          const query = originalFrom(table);
          if (table === "papers") {
            const order = query.order.bind(query);
            const run = query.then.bind(query);
            let ordered = false;
            query.order = (...args) => {
              ordered = true;
              return order(...args);
            };
            // A single read can order by several columns. Count executions,
            // not calls that configure the query builder.
            query.then = (resolve, reject) => {
              if (ordered) {
                window.paperListReads = (window.paperListReads ?? 0) + 1;
                if (sessionStorage.getItem("failPapersRead")) {
                  return Promise.resolve({
                    data: null, error: { message: "Paper refresh unavailable" },
                  }).then(resolve, reject);
                }
              }
              return run(resolve, reject);
            };
          }
          return query;
        };
      `,
    });
  });

  await gotoDemoView(page, "/papers");
  const title = "Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks";
  await expect(page.getByRole("button", { name: `Open paper: ${title}` })).toBeVisible();
  await expect.poll(() => page.evaluate(async (modulePath) => {
    const { readListCache, cacheKeyForList } = await import(modulePath);
    const cached = await readListCache(cacheKeyForList("papers", "demo-user-0001"));
    return cached?.data.length ?? 0;
  }, "/src/lib/idbCache.ts")).toBeGreaterThan(0);

  const retryPage = await context.newPage();
  await retryPage.addInitScript(() => sessionStorage.setItem("failPapersRead", "1"));
  await gotoDemoView(retryPage, "/papers");
  const paper = retryPage.getByRole("button", { name: `Open paper: ${title}` });
  const error = retryPage.getByRole("alert").filter({ hasText: "Failed to load papers." });
  await expect(error).toBeVisible();
  await expect(paper).toBeVisible();

  const reads = await retryPage.evaluate(() => Reflect.get(window, "paperListReads"));
  await retryPage.evaluate(() => sessionStorage.removeItem("failPapersRead"));
  const retry = retryPage.getByRole("button", { name: "Try again", exact: true });
  if (isMobile) await retry.tap();
  else await retry.press("Enter");
  await expect(error).toHaveCount(0);
  await expect.poll(() => retryPage.evaluate(() => Reflect.get(window, "paperListReads"))).toBe(reads + 1);
  await expect(paper).toBeVisible();
  await expect(retryPage).toHaveURL(/\/papers$/);
});
