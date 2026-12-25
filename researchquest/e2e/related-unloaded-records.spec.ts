import { expect, test, type BrowserContext } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

// Seed a real demo library page with enough newer unlinked records to place
// the related seeded notes outside the loaded window, without changing links.
async function seedOlderRelatedNotes(context: BrowserContext) {
  const path = "/__e2e__/older-related-fixture.js";
  await context.route(`**${path}`, route => route.fulfill({
    contentType: "text/javascript",
    body: `
      import { demoSupabase } from "/src/lib/demoSupabase.ts";
      const from = demoSupabase.from.bind(demoSupabase);
      const { data } = await from("notes").select("*").eq("id", "note-0003").single();
      await from("notes").insert(Array.from({ length: 105 }, (_, i) => ({
        ...data, id: "newer-note-" + i, title: "Unrelated newer note " + i,
        linked_entity_ids: [], updated_at: new Date().toISOString(),
      })));
      window.__relatedTitleReads = [];
      demoSupabase.from = table => {
        const query = from(table);
        if (table !== "notes") return query;
        let columns = "";
        let owner = null;
        const select = query.select.bind(query);
        const eq = query.eq.bind(query);
        const inList = query.in.bind(query);
        query.select = value => { columns = value; return select(value); };
        query.eq = (key, value) => {
          if (key === "user_id") owner = value;
          return eq(key, value);
        };
        query.in = (key, values) => {
          if (columns === "id,user_id,title,updated_at" && key === "id") {
            window.__relatedTitleReads.push({ owner, ids: values });
          }
          return inList(key, values);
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
  test(`open a related note outside the loaded library page at ${width}px`, async ({ context, page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.clock.setFixedTime(new Date("2026-12-25T12:00:00Z"));
    await enableDemoMode(context);
    await seedOlderRelatedNotes(context);
    await gotoDemoView(page, "/papers/paper-0003");
    await page.getByRole("button", { name: "Open context panel" }).click();
    const link = page.getByRole("link", { name: "Navigate to note Preregistration checklist" });
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute("href", "/notes/note-0003");
    const reads = await page.evaluate(() => Reflect.get(window, "__relatedTitleReads") as { owner: string; ids: string[] }[]);
    expect(reads.some(read => !!read.owner && read.ids.includes("note-0003"))).toBe(true);
    // Metadata lookup must not inject foreign or partial records into the library store.
    const cached = await page.evaluate(async () => {
      const modulePath = "/src/store/libraryStore.ts";
      const { useLibraryStore } = await import(/* @vite-ignore */ modulePath);
      return useLibraryStore.getState().notes.some((row: { id: string }) => row.id === "note-0003");
    });
    expect(cached).toBe(false);
    await link.focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/notes\/note-0003$/);
    await expect(page.getByRole("textbox", { name: "Note title" })).toHaveValue("Preregistration checklist");
  });
}
