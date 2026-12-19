import { expect, test, type Page } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

const MODULE_PATH = "/src/lib/demoSupabase.ts";
const OWNER = "demo-user-0001";

type Seed = {
  sources?: Array<{ id: string; name: string; url?: string }>;
  leads?: Array<{ id: string; title: string; source_id: string | null }>;
};

// The normal demo stays empty, so seed through its client before opening Feeds.
async function seed(page: Page, { sources = [], leads = [] }: Seed) {
  await page.evaluate(async ({ modulePath, owner, sources, leads }) => {
    const { demoSupabase } = await import(modulePath);
    if (sources.length) {
      const { error } = await demoSupabase.from("feed_sources").insert(
        sources.map((source) => ({
          id: source.id,
          user_id: owner,
          name: source.name,
          kind: "rss",
          config: source.url ? { url: source.url } : {},
          enabled: true,
        })),
      );
      if (error) throw new Error(error.message);
    }
    if (leads.length) {
      const { error } = await demoSupabase.from("feed_items").insert(
        leads.map((lead, index) => ({
          id: lead.id,
          user_id: owner,
          source_id: lead.source_id,
          status: "new",
          type: "paper",
          title: lead.title,
          url: "https://example.org/lead",
          payload: {},
          published_at: new Date(Date.UTC(2025, 0, 1, 0, 0, index)).toISOString(),
        })),
      );
      if (error) throw new Error(error.message);
    }
  }, { modulePath: MODULE_PATH, owner: OWNER, sources, leads });
}

async function openFeeds(page: Page, context: Parameters<typeof enableDemoMode>[0], data: Seed) {
  await enableDemoMode(context);
  await gotoDemoView(page, "/tasks");
  await expect(page.getByRole("heading", { name: "Task Manager" })).toBeVisible();
  await seed(page, data);
  const library = page.getByRole("button", { name: "Library", exact: true });
  if (await library.isVisible()) await library.click();
  await page.getByRole("link", { name: "Feeds", exact: true }).click();
  return page.getByRole("region", { name: "Feed items", exact: true });
}

test("Feeds labels each lead's source and filters counts and bulk archive by source", async ({ page, context }) => {
  const inbox = await openFeeds(page, context, {
    sources: [
      { id: "src-alpha", name: "Alpha feed" },
      { id: "src-beta", name: "Beta feed" },
    ],
    leads: [
      { id: "a1", title: "Alpha one", source_id: "src-alpha" },
      { id: "a2", title: "Alpha two", source_id: "src-alpha" },
      { id: "b1", title: "Beta one", source_id: "src-beta" },
      { id: "n1", title: "Loose one", source_id: null },
      { id: "g1", title: "Ghost one", source_id: "src-removed" },
    ],
  });
  const count = inbox.getByRole("status").filter({ hasText: /of \d+ items?/ });
  await expect(count).toHaveText("5 of 5 items");

  const card = (title: string) => inbox.locator("article", { has: page.getByRole("heading", { name: title }) });
  await expect(card("Alpha one")).toContainText("Source: Alpha feed");
  await expect(card("Loose one")).toContainText("Source: Unattributed");
  await expect(card("Ghost one")).toContainText("Source: Removed source");
  await expect(card("Ghost one").getByRole("link", { name: /open source/i })).toHaveAttribute("href", "https://example.org/lead");

  const filter = page.getByRole("combobox", { name: "Filter by source" });
  await filter.selectOption({ label: "Alpha feed" });
  await expect(count).toHaveText("2 of 2 items");
  await expect(inbox.getByRole("heading", { name: "Beta one" })).toHaveCount(0);

  await filter.selectOption({ label: "Unattributed" });
  await expect(count).toHaveText("1 of 1 item");
  await expect(inbox.getByRole("heading", { name: "Loose one" })).toBeVisible();

  await filter.selectOption({ label: "Beta feed" });
  await expect(count).toHaveText("1 of 1 item");
  page.once("dialog", (dialog) => {
    expect(dialog.message()).toContain("Archive 1 matching feed item");
    return dialog.accept();
  });
  await page.getByRole("button", { name: "Archive all matching" }).click();
  await expect(inbox.getByRole("heading", { name: "Beta one" })).toHaveCount(0);

  await filter.selectOption({ label: "All sources" });
  await expect(count).toHaveText("4 of 4 items");
  await expect(inbox.getByRole("heading", { name: "Alpha one" })).toBeVisible();
});
