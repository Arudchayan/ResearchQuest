import { expect, test, type BrowserContext } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

// Hold only the missing paper's minimal title lookup, not the relationship
// reads or the cached note. Seed exclusively synthetic demo records.
async function seed(context: BrowserContext) {
  const path = "/__e2e__/held-related-title-fixture.js";
  await context.route("**/*", route => {
    const url = new URL(route.request().url());
    return url.hostname === "127.0.0.1" || url.hostname === "localhost"
      ? route.continue() : route.abort();
  });
  await context.route(`**${path}`, route => route.fulfill({
    contentType: "text/javascript",
    body: `
      import { demoSupabase } from "/src/lib/demoSupabase.ts";
      const from = demoSupabase.from.bind(demoSupabase);
      const { data } = await from("papers").select("*").eq("id", "paper-0006").single();
      await from("papers").insert(Array.from({ length: 105 }, (_, i) => ({
        ...data, id: "newer-paper-" + i, title: "Unrelated newer paper " + i,
        topic_ids: [], updated_at: new Date().toISOString(),
      })));
      window.__heldTitleReads = [];
      window.__releaseTitle = null;
      window.__released = false;
      demoSupabase.from = table => {
        const query = from(table);
        if (table !== "papers") return query;
        let columns = "", owner = null, ids = [];
        const select = query.select.bind(query);
        const eq = query.eq.bind(query);
        const inList = query.in.bind(query);
        const then = query.then.bind(query);
        query.select = value => { columns = value; return select(value); };
        query.eq = (key, value) => {
          if (key === "user_id") owner = value;
          return eq(key, value);
        };
        query.in = (key, values) => {
          if (key === "id") ids = values;
          return inList(key, values);
        };
        query.then = (resolve, reject) => {
          if (columns === "id,user_id,title,updated_at" && ids.includes("paper-0006")) {
            window.__heldTitleReads.push({ owner, ids });
            if (!window.__released) {
              return new Promise(done => {
                window.__releaseTitle = () => {
                  window.__released = true;
                  done({ data: null, error: { message: "Synthetic title unavailable" } });
                };
              }).then(resolve, reject);
            }
          }
          return then(resolve, reject);
        };
        return query;
      };
      await import("/src/main.tsx");
    `,
  }));
  await context.route("**/papers/paper-0003", async route => {
    if (route.request().resourceType() !== "document") return route.continue();
    const response = await route.fetch();
    const html = await response.text();
    if (!html.includes('src="/src/main.tsx"')) throw new Error("Expected Vite app entry");
    await route.fulfill({ response, body: html.replace('src="/src/main.tsx"', `src="${path}"`) });
  });
}

for (const width of [1280, 1600]) {
  test(`cached related note opens during held title read at ${width}px`, async ({ context, page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.clock.setFixedTime(new Date("2026-12-25T12:00:00Z"));
    await enableDemoMode(context);
    await seed(context);
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await gotoDemoView(page, "/papers/paper-0003");
    await page.getByRole("button", { name: "Open context panel" }).click();
    const panel = page.getByRole("heading", { name: /^Related(?: \d+)?$/ }).locator("..");
    const cached = panel.getByRole("link", { name: "Navigate to note Preregistration checklist" });
    await page.waitForFunction(() => !!Reflect.get(window, "__releaseTitle"));
    expect(await page.evaluate(() => Reflect.get(window, "__heldTitleReads"))).toEqual([
      { owner: "demo-user-0001", ids: ["paper-0006"] },
    ]);
    await expect(panel.getByText("Loading more related items...")).toBeVisible();
    await expect(cached).toBeVisible();
    await cached.focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/notes\/note-0003$/);
    await expect(page.getByRole("textbox", { name: "Note title" })).toHaveValue("Preregistration checklist");
    expect(errors).toEqual([]);
  });

  test(`cached link remains usable after held title failure and retry at ${width}px`, async ({ context, page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.clock.setFixedTime(new Date("2026-12-25T12:00:00Z"));
    await enableDemoMode(context);
    await seed(context);
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await gotoDemoView(page, "/papers/paper-0003");
    await page.getByRole("button", { name: "Open context panel" }).click();
    const panel = page.getByRole("heading", { name: /^Related(?: \d+)?$/ }).locator("..");
    const cached = panel.getByRole("link", { name: "Navigate to note Preregistration checklist" });
    await page.waitForFunction(() => !!Reflect.get(window, "__releaseTitle"));
    await expect(cached).toBeVisible();
    await cached.focus();
    await page.evaluate(() => Reflect.get(window, "__releaseTitle")());
    await expect(panel.getByText("Papers unavailable.", { exact: true })).toBeVisible();
    await expect(cached).toBeFocused();
    await panel.getByRole("button", { name: "Retry", exact: true }).click();
    await expect(panel.getByText("Papers unavailable.", { exact: true })).toHaveCount(0);
    await expect(cached).toBeVisible();
    await cached.focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/notes\/note-0003$/);
    expect(errors).toEqual([]);
  });
}
