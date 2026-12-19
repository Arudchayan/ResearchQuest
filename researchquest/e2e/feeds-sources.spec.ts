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

test("Feeds saves a manual lead, then triages it; cancel and an invalid URL create nothing", async ({ page, context }) => {
  const inbox = await openFeeds(page, context, {
    sources: [{ id: "src-alpha", name: "Alpha feed" }],
  });
  const count = inbox.getByRole("status").filter({ hasText: /of \d+ items?|Loading/ });
  const leadCount = () => page.evaluate(async (path) => {
    const { demoSupabase } = await import(path);
    const { count } = await demoSupabase.from("feed_items").select("id", { count: "exact", head: true });
    return count;
  }, MODULE_PATH);
  await expect(inbox.getByText("Nothing matches these filters")).toBeVisible();

  const form = page.getByRole("form", { name: "Add a lead manually" });
  await page.getByRole("button", { name: "Add lead" }).click();
  await form.getByLabel("Lead title").fill("Abandoned lead");
  await form.getByRole("button", { name: "Cancel" }).click();
  await expect(form).toHaveCount(0);
  expect(await leadCount()).toBe(0);

  await page.getByRole("button", { name: "Add lead" }).click();
  await form.getByLabel("Lead title").fill("Bad link lead");
  await form.getByLabel("Lead URL (optional)").fill("javascript:alert(1)");
  await form.getByRole("button", { name: "Save lead" }).click();
  await expect(form.getByRole("alert")).toContainText(/url/i);
  expect(await leadCount()).toBe(0);

  await form.getByLabel("Lead title").fill("Manual survey lead");
  await form.getByLabel("Lead type").selectOption("news");
  await form.getByLabel("Source").selectOption({ label: "Alpha feed" });
  await form.getByLabel("Lead URL (optional)").fill("https://example.org/survey");
  await form.getByRole("button", { name: "Save lead" }).click();
  await expect(form).toHaveCount(0);
  await expect(count).toHaveText("1 of 1 item");
  const card = inbox.locator("article", { has: page.getByRole("heading", { name: "Manual survey lead" }) });
  await expect(card).toContainText("Source: Alpha feed");
  await expect(card.getByRole("link", { name: /open source/i })).toHaveAttribute("href", "https://example.org/survey");
  expect(await leadCount()).toBe(1);

  await card.getByRole("button", { name: "Mark Manual survey lead as triaged" }).click();
  await expect(inbox.getByRole("heading", { name: "Manual survey lead" })).toHaveCount(0);
});

test("Feeds edits a source in place and keeps its leads attached", async ({ page, context }) => {
  const inbox = await openFeeds(page, context, {
    sources: [{ id: "src-alpha", name: "Alpha feed", url: "https://typo.example/feed.xml" }],
    leads: [{ id: "a1", title: "Alpha one", source_id: "src-alpha" }],
  });
  const card = inbox.locator("article", { has: page.getByRole("heading", { name: "Alpha one" }) });
  await expect(card).toContainText("Source: Alpha feed");

  await page.getByRole("button", { name: "Edit Alpha feed" }).click();
  const form = page.getByRole("form", { name: "Edit Alpha feed" });
  await form.getByLabel("Source name").fill("Alpha renamed");
  await form.getByLabel("Source URL (optional)").fill("https://alpha.example/feed.xml");
  await form.getByRole("button", { name: "Save" }).click();

  const sources = page.getByRole("region", { name: "Feed sources" });
  await expect(sources.getByText("Alpha renamed", { exact: true })).toBeVisible();
  await expect(sources.getByText("rss · https://alpha.example/feed.xml")).toBeVisible();
  await expect(card).toContainText("Source: Alpha renamed");

  await page.reload();
  const reloaded = page.getByRole("region", { name: "Feed items", exact: true });
  await expect(reloaded.locator("article", { has: page.getByRole("heading", { name: "Alpha one" }) }))
    .toContainText("Source: Alpha renamed");
  expect(await page.evaluate(async (path) => {
    const { demoSupabase } = await import(path);
    const { data } = await demoSupabase.from("feed_sources").select("id,name,config");
    return data;
  }, MODULE_PATH)).toEqual([
    expect.objectContaining({ id: "src-alpha", name: "Alpha renamed", config: { url: "https://alpha.example/feed.xml" } }),
  ]);
});

test("Feeds shows a distinct connection check per source and retries without adding a source", async ({ page, context }) => {
  let downAttempts = 0;
  await page.route("https://healthy.example.test/**", (route) => route.fulfill({ status: 200, body: "<rss/>", contentType: "application/xml" }));
  await page.route("https://down.example.test/**", (route) => {
    downAttempts += 1;
    return route.abort("connectionrefused");
  });
  await openFeeds(page, context, {
    sources: [
      { id: "src-ok", name: "Healthy source", url: "https://healthy.example.test/feed.xml" },
      { id: "src-down", name: "Unavailable source", url: "https://down.example.test/feed.xml" },
    ],
  });
  const sources = page.getByRole("region", { name: "Feed sources" });
  const healthy = sources.locator("li", { hasText: "Healthy source" });
  const down = sources.locator("li", { hasText: "Unavailable source" });
  await expect(healthy).toContainText("not checked yet");
  await expect(down).toContainText("not checked yet");

  await healthy.getByRole("button", { name: "Check connection for Healthy source" }).click();
  await expect(healthy).toContainText("Connection: healthy");
  await down.getByRole("button", { name: "Check connection for Unavailable source" }).click();
  await expect(down).toContainText("Connection: unavailable");
  await expect(down).not.toContainText("Connection: healthy");
  await expect(sources).toContainText("never starts ingestion");

  await down.getByRole("button", { name: "Retry connection check for Unavailable source" }).click();
  await expect.poll(() => downAttempts).toBe(2);
  await expect(down).toContainText("Connection: unavailable");
  await expect(sources.locator("li")).toHaveCount(2);

  await page.reload();
  const reloaded = page.getByRole("region", { name: "Feed sources" });
  await expect(reloaded.locator("li", { hasText: "Healthy source" })).toContainText("Connection: healthy");
  await expect(reloaded.locator("li", { hasText: "Unavailable source" })).toContainText("Connection: unavailable");
});
