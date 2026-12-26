import { expect, test, type BrowserContext } from "@playwright/test";
import { enableDemoMode } from "./a11y";

// Demo fixtures use local calendar times. Seeded Note A is at 08:10;
// filler rows get the insertion time. Keep their order independent of CI time.
test.use({ timezoneId: "UTC" });
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-05T12:00:00Z"));
});

async function limitLibraryList(
  context: BrowserContext,
  options: { deferLookup?: boolean; failFirstLookup?: boolean; denyLookup?: boolean } = {},
) {
  // Force the current signed-in list window in a disposable, signed-out demo.
  // ID reads still work because the fake server's range follows its filters.
  // The shipped CSP forbids inline scripts, so serve the fixture as a
  // same-origin module that loads before the application entry.
  const fixturePath = "/__e2e__/library-older-link-fixture.js";
  const script = `
        import { demoSupabase } from "/src/lib/demoSupabase.ts";
        const from = demoSupabase.from.bind(demoSupabase);
        window.__olderLibraryReads = [];
        window.__libraryPageReads = [];
        const hold = ${options.deferLookup === true}
          ? new Promise((resolve) => { window.__releaseOlderLibraryRead = resolve; })
          : Promise.resolve();
        demoSupabase.from = (table) => {
          const query = from(table);
          if (!["notes", "papers", "ideas"].includes(table)) return query;
          const filters = {};
          const eq = query.eq.bind(query);
          query.eq = (key, value) => {
            filters[key] = value;
            return eq(key, value);
          };
          const or = query.or.bind(query);
          query.or = (filter) => {
            window.__libraryPageReads.push({ table, ...filters, filter });
            return or(filter);
          };
          const maybeSingle = query.maybeSingle.bind(query);
          query.maybeSingle = async () => {
            if (${options.denyLookup === true}) {
              window.__olderLibraryReads.push({ table, ...filters });
              return { data: null, error: { message: "Not permitted", code: "42501" }, status: 403 };
            }
            if (${options.failFirstLookup === true} && !window.__failedOlderLibraryRead) {
              window.__failedOlderLibraryRead = true;
              window.__olderLibraryReads.push({ table, ...filters });
              return { data: null, error: { message: "Failed to fetch", code: "" }, status: 503 };
            }
            const result = await maybeSingle();
            window.__olderLibraryReads.push({ table, ...filters });
            await hold;
            window.__olderLibraryReadFinished = true;
            return result;
          };
          return query;
        };
        const keep = "library-cold-link-fixture";
        if (!sessionStorage.getItem(keep)) {
          sessionStorage.setItem(keep, "1");
          for (const table of ["notes", "papers", "ideas"]) {
            const { data } = await from(table).select("*").limit(1);
            await from(table).insert(Array.from({ length: 101 }, (_, i) => ({
              ...data[0],
              id: \`newer-\${table}-\${i}\`,
              title: \`Newer item \${i}\`,
              updated_at: new Date().toISOString(),
              linked_note_ids: [],
              linked_paper_ids: [],
              topic_ids: [],
            })));
          }
          const { data } = await from("notes").select("*").eq("id", "note-0001").single();
          await from("notes").insert({ ...data, id: "foreign-note", user_id: "another-owner", title: "Other owner private note" });
        }
        await import("/src/main.tsx");
    `;
  await context.route(`**${fixturePath}`, (route) =>
    route.fulfill({ contentType: "text/javascript", body: script }));
  await context.route(/\/(notes|papers|ideas)\/[a-z0-9-]+$/, async (route) => {
    if (route.request().resourceType() !== "document") return route.continue();
    const original = await route.fetch();
    const html = await original.text();
    if (!html.includes('src="/src/main.tsx"')) throw new Error("Expected Vite application HTML");
    await route.fulfill({
      response: original,
      body: html.replace(
        /<script type="module" src="\/src\/main\.tsx"><\/script>/,
        `<script type="module" src="${fixturePath}"></script>`,
      ),
    });
  });
}

test("opens an older saved note outside the default window from a cold link and after reload", async ({ context, page }) => {
  await enableDemoMode(context);
  await limitLibraryList(context);
  await page.goto("/notes/note-0001");
  const title = page.getByRole("textbox", { name: "Note title" });
  await expect(title).toHaveValue("RAG design notes");
  await expect.poll(() => page.evaluate(() =>
    Reflect.get(window, "__olderLibraryReads"),
  )).toEqual([{ table: "notes", id: "note-0001", user_id: expect.any(String) }]);
  await page.reload();
  await expect(title).toHaveValue("RAG design notes");
});

test("opens an older saved paper outside the default window from a cold link", async ({ context, page }) => {
  await enableDemoMode(context);
  await limitLibraryList(context);
  await page.goto("/papers/paper-0004");
  await expect(page.getByRole("heading", { name: "Attention Is All You Need", level: 1 })).toBeVisible();
});

test("opens an older saved idea outside the default window from a cold link", async ({ context, page }) => {
  await enableDemoMode(context);
  await limitLibraryList(context);
  await page.goto("/ideas/idea-0001");
  await expect(page.getByRole("heading", { name: "Retrieval grounding reduces unsupported statements but does not remove them", exact: true })).toBeVisible();
});

test("does not open a record owned by another account", async ({ context, page }) => {
  await enableDemoMode(context);
  await limitLibraryList(context);
  await page.goto("/notes/foreign-note");
  await expect.poll(() => page.evaluate(() =>
    Reflect.get(window, "__olderLibraryReads"),
  )).toEqual([{
    table: "notes",
    id: "foreign-note",
    user_id: expect.any(String),
  }]);
  await expect(page.getByRole("textbox", { name: "Note title" })).toHaveCount(0);
  await expect(page.getByText("Other owner private note")).toHaveCount(0);
});

for (const denyLookup of [false, true]) {
  test(`a ${denyLookup ? "denied" : "missing"} copied note stays unavailable without Retry`, async ({ context, page }) => {
    await enableDemoMode(context);
    await page.setViewportSize({ width: 390, height: 800 });
    await limitLibraryList(context, { denyLookup });
    await page.goto("/notes/missing-note");
    await expect(page.getByRole("heading", { name: "Note unavailable" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Try again", exact: true })).toHaveCount(0);
    expect(await page.evaluate(() => Reflect.get(window, "__olderLibraryReads"))).toEqual([
      { table: "notes", id: "missing-note", user_id: expect.any(String) },
    ]);
  });
}

test("retries a failed older-note lookup in place from a keyboard-accessible action", async ({ context, page }) => {
  await enableDemoMode(context);
  await limitLibraryList(context, { failFirstLookup: true });
  await page.goto("/notes/note-0001");
  const reads = () => page.evaluate(() => Reflect.get(window, "__olderLibraryReads"));
  const read = { table: "notes", id: "note-0001", user_id: expect.any(String) };
  await expect.poll(reads).toEqual([read]);
  const title = page.getByRole("textbox", { name: "Note title" });
  await expect(title).toHaveCount(0);

  const retry = page.getByRole("button", { name: "Try again", exact: true }).first();
  await expect(page.getByText("Couldn't open the linked note.", { exact: false }).first()).toBeVisible();
  await retry.focus();
  await page.keyboard.press("Enter");

  await expect(title).toHaveValue("RAG design notes");
  await expect(title).toHaveCount(1);
  await expect(page).toHaveURL(/\/notes\/note-0001$/);
  expect(await reads()).toEqual([read, read]);
  const [first, second] = await reads();
  expect(second.user_id).toBe(first.user_id);
});

test("ignores an older lookup that resolves after leaving the route", async ({ context, page }) => {
  await enableDemoMode(context);
  await limitLibraryList(context, { deferLookup: true });
  await page.goto("/notes/note-0001");
  await expect.poll(() => page.evaluate(() =>
    Reflect.get(window, "__olderLibraryReads"),
  )).toEqual([{ table: "notes", id: "note-0001", user_id: expect.any(String) }]);
  await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Tasks" }).click();
  await expect(page).toHaveURL(/\/tasks$/);
  await page.evaluate(() => Reflect.get(window, "__releaseOlderLibraryRead")());
  await expect.poll(() => page.evaluate(() => Reflect.get(window, "__olderLibraryReadFinished"))).toBe(true);
  const selected = await page.evaluate(async () => {
    const modulePath = "/src/store/libraryStore.ts";
    const { useLibraryStore } = await import(/* @vite-ignore */ modulePath);
    return useLibraryStore.getState().selectedNote?.id ?? null;
  });
  expect(selected).not.toBe("note-0001");
});

test("opens another older note within Notes and follows browser Back", async ({ context, page }) => {
  await enableDemoMode(context);
  await limitLibraryList(context);
  await page.goto("/notes/note-0001");
  const title = page.getByRole("textbox", { name: "Note title" });
  await expect(title).toHaveValue("RAG design notes");
  // Use a normal in-app anchor so this exercises the installed soft-nav
  // interceptor instead of remounting App via a full document navigation.
  await page.evaluate(() => {
    const link = document.createElement("a");
    link.href = "/notes/note-0002";
    link.textContent = "Open older Note B";
    link.style.cssText = "position:fixed;top:0;left:0;z-index:10000";
    document.body.append(link);
  });
  await page.getByRole("link", { name: "Open older Note B" }).click();
  await expect(page).toHaveURL(/\/notes\/note-0002$/);
  await expect(title).toHaveValue("Protocol: checking a cited claim");
  await page.goBack();
  await expect(page).toHaveURL(/\/notes\/note-0001$/);
  await expect(title).toHaveValue("RAG design notes");
  await expect.poll(() => page.evaluate(() =>
    Reflect.get(window, "__olderLibraryReads").map(({ id }: { id: string }) => id),
  )).toEqual(["note-0001", "note-0002"]);
});

for (const [table, id] of [["notes", "note-0001"], ["papers", "paper-0004"], ["ideas", "idea-0001"]]) {
  test(`loads older ${table} on demand while preserving the open route`, async ({ context, page }) => {
    await enableDemoMode(context);
    await limitLibraryList(context);
    await page.goto(`/${table}/${id}`);
    const load = page.getByRole("button", { name: "Load older", exact: true });
    await expect(load).toBeVisible();
    const reads = () => page.evaluate(() => Reflect.get(window, "__libraryPageReads"));
    expect(await reads()).toEqual([]);
    const title = page.getByRole("textbox", { name: "Note title" });
    const interview = page.getByRole("button", { name: /Open note: Protocol: checking/ });
    if (table === "notes") {
      await expect(title).toHaveValue("RAG design notes");
      await page.getByRole("searchbox", { name: "Search notes" }).fill("Protocol: checking");
      await expect(interview).toHaveCount(0);
    }
    await load.press("Enter");
    const finished = page.getByRole("button", { name: "All older items loaded" });
    await expect(finished).toHaveAttribute("aria-disabled", "true");
    await expect(finished).toBeFocused();
    if (table === "notes") {
      await expect(interview).toBeVisible();
      await expect(title).toHaveValue("RAG design notes");
    }
    await expect(page).toHaveURL(new RegExp(`/${table}/${id}$`));
    expect(await reads()).toEqual([{ table, user_id: "demo-user-0001", filter: expect.any(String) }]);
  });
}
