import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { enableDemoMode, gotoDemoView } from "./a11y";

// The normal demo stays empty. Seed through its client so this test exercises
// the real inbox query, realtime subscription, and writes without a live DB.
async function insertLeads(page: Page, titles: string[]) {
  await page.evaluate(async ({ modulePath, titles }) => {
    const { demoSupabase } = await import(modulePath);
    const { error } = await demoSupabase.from("feed_items").insert(
      titles.map((title, index) => ({
        id: title,
        user_id: "demo-user-0001",
        source_id: null,
        status: "new",
        type: "paper",
        title,
        url: "https://arxiv.org/abs/1706.03762",
        payload: { arxiv_id: "1706.03762" },
        published_at: new Date(Date.UTC(2025, 0, 1, 0, 0, index)).toISOString(),
      })),
    );
    if (error) throw new Error(error.message);
  }, { modulePath: "/src/lib/demoSupabase.ts", titles });
}

test("Feeds pages older leads, reconciles realtime counts, and undoes a promotion", async ({ page, context }) => {
  await enableDemoMode(context);
  await gotoDemoView(page, "/tasks");
  await expect(page.getByRole("heading", { name: "Task Manager" })).toBeVisible();
  const oldest = "Oldest demo lead";
  await insertLeads(page, [oldest, ...Array.from({ length: 100 }, (_, index) => `Lead ${index + 1}`)]);
  const library = page.getByRole("button", { name: "Library", exact: true });
  if (await library.isVisible()) await library.click();
  await page.getByRole("link", { name: "Feeds", exact: true }).click();
  const inbox = page.getByRole("region", { name: "Feed items", exact: true });
  const count = inbox.getByRole("status").filter({ hasText: /of \d+ items/ });
  await expect(count).toHaveText("100 of 101 items");
  await expect(inbox.getByRole("heading", { name: oldest })).toHaveCount(0);

  await inbox.getByRole("button", { name: "Load older (1 remaining)" }).click();
  await expect(count).toHaveText("101 of 101 items");
  await expect(inbox.getByRole("heading", { name: oldest })).toBeVisible();

  await insertLeads(page, ["Realtime demo lead"]);
  await expect(count).toHaveText("102 of 102 items");
  await expect(inbox.getByRole("heading", { name: "Realtime demo lead" })).toBeVisible();

  await inbox.getByRole("button", { name: `Promote ${oldest} to Paper` }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Link existing Paper" }).click();
  await expect(count).toHaveText("101 of 101 items");
  await expect(inbox.getByRole("heading", { name: oldest })).toHaveCount(0);
  await expect(page.getByText(/linked an existing paper/i)).toBeVisible();
  await page.getByRole("button", { name: "Undo", exact: true }).click();

  await expect(count).toHaveText("102 of 102 items");
  await expect(inbox.getByRole("heading", { name: oldest })).toBeVisible();
  await expect(inbox.getByRole("button", { name: /load older/i })).toHaveCount(0);
});

test("Feeds restores an archived lead to New and explains a backwards date range", async ({ page, context }) => {
  await enableDemoMode(context);
  await gotoDemoView(page, "/tasks");
  await expect(page.getByRole("heading", { name: "Task Manager" })).toBeVisible();
  await insertLeads(page, ["Restorable lead", "Other lead"]);
  const library = page.getByRole("button", { name: "Library", exact: true });
  if (await library.isVisible()) await library.click();
  await page.getByRole("link", { name: "Feeds", exact: true }).click();
  const inbox = page.getByRole("region", { name: "Feed items", exact: true });

  const from = page.getByLabel("Published or received from");
  const to = page.getByLabel("Published or received to");
  await from.fill("2025-02-01");
  await to.fill("2025-01-01");
  await expect(page.getByRole("alert").filter({ hasText: /on or before/i })).toBeVisible();
  await from.fill("");
  await to.fill("");
  await expect(page.getByRole("button", { name: "Archive all matching" })).toBeEnabled();

  await inbox.getByRole("button", { name: "Archive Restorable lead" }).click();
  await expect(inbox.getByRole("heading", { name: "Restorable lead" })).toHaveCount(0);
  await page.getByRole("button", { name: /^Archived/ }).click();
  await inbox.getByRole("button", { name: "Restore Restorable lead to New" }).click();
  await expect(inbox.getByRole("heading", { name: "Restorable lead" })).toHaveCount(0);
  await page.getByRole("button", { name: /^New/ }).click();
  await expect(inbox.getByRole("heading", { name: "Restorable lead" })).toBeVisible();
  await expect(inbox.getByRole("button", { name: "Promote Restorable lead to Task" })).toBeVisible();
});

test("Feeds searches past the first page, counts each status and undoes an archive", async ({ page, context }) => {
  await enableDemoMode(context);
  await gotoDemoView(page, "/tasks");
  await expect(page.getByRole("heading", { name: "Task Manager" })).toBeVisible();
  const oldest = "Needle 100% (a_b)* lead";
  await insertLeads(page, [oldest, ...Array.from({ length: 100 }, (_, index) => `Lead ${index + 1}`)]);
  const library = page.getByRole("button", { name: "Library", exact: true });
  if (await library.isVisible()) await library.click();
  await page.getByRole("link", { name: "Feeds", exact: true }).click();
  const inbox = page.getByRole("region", { name: "Feed items", exact: true });
  const count = inbox.getByRole("status").filter({ hasText: /of \d+ items?/ });
  const bucket = (name: string) => page.getByRole("button", { name: new RegExp(`^${name}\\b`) });
  await expect(count).toHaveText("100 of 101 items");
  await expect(bucket("New")).toHaveAccessibleName("New 101");

  // The only match is beyond page one, and its punctuation is taken literally.
  const search = page.getByRole("searchbox", { name: "Search titles and summaries" });
  await search.fill("100% (A_B)*");
  await expect(count).toHaveText("1 of 1 item");
  await expect(inbox.getByRole("heading", { name: oldest })).toBeVisible();
  await expect(bucket("New")).toHaveAccessibleName("New 1");
  page.once("dialog", (dialog) => {
    expect(dialog.message()).toContain("Archive 1 matching feed item?");
    expect(dialog.message()).toContain("title or summary containing “100% (A_B)*”");
    return dialog.dismiss();
  });
  await page.getByRole("button", { name: "Archive all matching" }).click();
  await search.fill("");
  await expect(count).toHaveText("100 of 101 items");

  // Undo returns a Triaged lead to Triaged, also after a reload.
  await inbox.getByRole("button", { name: "Mark Lead 100 as triaged" }).click();
  await expect(inbox.getByRole("article", { name: "Lead 99" })).toBeFocused();
  await expect(bucket("Triaged")).toHaveAccessibleName("Triaged 1");
  await expect(bucket("New")).toHaveAccessibleName("New 100");
  await bucket("Triaged").click();
  await inbox.getByRole("button", { name: "Archive Lead 100" }).click();
  await expect(bucket("Archived")).toHaveAccessibleName("Archived 1");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.getByText("Feed item restored to Triaged")).toBeVisible();
  await page.reload();
  await expect(bucket("Triaged")).toHaveAttribute("aria-pressed", "true");
  await expect(inbox.getByRole("heading", { name: "Lead 100" })).toBeVisible();

});

test("Feeds returns to the same lead after opening its saved result from the second page", async ({ page, context }) => {
  await enableDemoMode(context);
  await gotoDemoView(page, "/tasks");
  await expect(page.getByRole("heading", { name: "Task Manager" })).toBeVisible();
  const oldest = "Second page lead";
  await insertLeads(page, [oldest, ...Array.from({ length: 100 }, (_, index) => `Lead ${index + 1}`)]);
  const library = page.getByRole("button", { name: "Library", exact: true });
  if (await library.isVisible()) await library.click();
  await page.getByRole("link", { name: "Feeds", exact: true }).click();
  const inbox = page.getByRole("region", { name: "Feed items", exact: true });
  const all = page.getByRole("button", { name: /^All\b/ });
  await all.click();
  await inbox.getByRole("button", { name: "Load older (1 remaining)" }).click();
  await inbox.getByRole("button", { name: `Promote ${oldest} to Paper` }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Link existing Paper" }).click();
  await inbox.getByRole("link", { name: `Open saved Paper for ${oldest}` }).click();
  await expect(page).toHaveURL(/\/papers\//);
  await page.goBack();
  await expect(inbox.getByRole("article", { name: oldest })).toBeFocused();
  await expect(inbox.getByRole("article", { name: oldest })).toBeInViewport();
  await expect(all).toHaveAttribute("aria-pressed", "true");
});

test("Feeds keeps source management out of the way until asked, on a phone", async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await enableDemoMode(context);
  await gotoDemoView(page, "/feeds");
  const sources = page.getByRole("region", { name: "Feed sources" });
  await expect(page.getByRole("group", { name: "Status" })).toBeInViewport();
  await expect(sources).toBeHidden();
  await page.getByRole("button", { name: "Manage sources" }).click();
  await expect(sources).toBeVisible();
});

for (const source of ["DOI", "publisher URL"] as const) {
test(`Feeds links a later exact ${source} and Undo keeps both papers`, async ({ page, context }) => {
  await enableDemoMode(context);
  await gotoDemoView(page, "/tasks");
  await expect(page.getByRole("heading", { name: "Task Manager" })).toBeVisible();
  const title = "Lead with a shared URL";
  const modulePath = "/src/lib/demoSupabase.ts";
  await page.evaluate(async ({ modulePath, title, source }) => {
    const { demoSupabase } = await import(modulePath);
    const owner = "demo-user-0001";
    const url = source === "DOI"
      ? "https://example.org/shared-landing"
      : "https://publisher.example/articles/2501.54321";
    // The matching record belongs beyond the lookup's 500-row page boundary.
    const rows = Array.from({ length: 501 }, (_, index) => ({
      id: `doi-fixture-${String(index).padStart(3, "0")}`,
      user_id: owner,
      title: index === 0 ? "Wrong edition" : index === 500 ? "Exact edition" : `Other ${index}`,
      authors: [],
      doi: source === "DOI"
        ? index === 500 ? "https://doi.org/10.5555/EDITION-B" : `10.9999/edition-${index}`
        : null,
      source_url: index === 0 && source === "publisher URL"
        ? "https://arxiv.org/abs/2501.54321"
        : index === 0 || index === 500 ? url : null,
    }));
    const { error: papersError } = await demoSupabase.from("papers").insert(rows);
    if (papersError) throw new Error(papersError.message);
    const { error: leadError } = await demoSupabase.from("feed_items").insert({
      id: "lead-doi-precedence",
      user_id: owner,
      source_id: null,
      status: "new",
      type: "paper",
      title,
      url,
      payload: source === "DOI" ? { doi: "10.5555/edition-b" } : {},
      published_at: "2025-01-01T00:00:00Z",
    });
    if (leadError) throw new Error(leadError.message);
  }, { modulePath, title, source });
  const library = page.getByRole("button", { name: "Library", exact: true });
  if (await library.isVisible()) await library.click();
  await page.getByRole("link", { name: "Feeds", exact: true }).click();
  const inbox = page.getByRole("region", { name: "Feed items", exact: true });

  const readState = () => page.evaluate(async (path) => {
    const { demoSupabase } = await import(path);
    const [{ data: lead }, { data: papers }, { count }] = await Promise.all([
      demoSupabase.from("feed_items").select("*").eq("id", "lead-doi-precedence").single(),
      demoSupabase.from("papers").select("id,title").in("id", ["doi-fixture-000", "doi-fixture-500"]),
      demoSupabase.from("papers").select("id", { count: "exact", head: true }),
    ]);
    return { status: lead?.status, paperId: lead?.payload?.promotion?.entity_id, papers, count };
  }, modulePath);
  const before = await readState();
  expect(before.count).toBeGreaterThanOrEqual(501);
  await inbox.getByRole("button", { name: `Promote ${title} to Paper` }).click();
  const preview = page.getByRole("dialog");
  await expect(preview.getByRole("radio", { name: /reuse existing paper: exact edition/i })).toBeChecked();
  await preview.getByRole("button", { name: "Link existing Paper" }).click();
  await expect(page.getByText(/linked an existing paper/i)).toBeVisible();
  const linked = await readState();
  expect(linked).toMatchObject({ status: "promoted", paperId: "doi-fixture-500" });
  expect(before.papers).toHaveLength(2);
  expect(linked.papers).toEqual(before.papers);
  expect(linked.count).toBe(before.count);

  await page.getByRole("button", { name: "Undo", exact: true }).press("Enter");
  await expect(inbox.getByRole("heading", { name: title })).toBeVisible();
  expect(await readState()).toMatchObject({ status: "new", papers: linked.papers, count: linked.count });
});
}

test("Feeds expands a long summary from the keyboard and collapses it in place", async ({ page, context }) => {
  await enableDemoMode(context);
  await gotoDemoView(page, "/tasks");
  await expect(page.getByRole("heading", { name: "Task Manager" })).toBeVisible();
  const paragraphs = [
    "First paragraph: the abstract opens with the motivation for the study and the setting it addresses.",
    "Second paragraph: the method section describes the corpus, the annotation protocol and the evaluation splits used in the experiments.",
    "Third paragraph: the closing lines report the main result and the limitation that the authors themselves flag for follow-up work.",
  ];
  const summary = paragraphs.join("\n\n");
  await page.evaluate(async ({ modulePath, summary }) => {
    const { demoSupabase } = await import(modulePath);
    const { error } = await demoSupabase.from("feed_items").insert({
      id: "long-summary-lead",
      user_id: "demo-user-0001",
      source_id: null,
      status: "new",
      type: "paper",
      title: "Long summary lead",
      summary,
      url: "https://arxiv.org/abs/1706.03762",
      payload: {},
      published_at: "2025-01-01T00:00:00.000Z",
    });
    if (error) throw new Error(error.message);
  }, { modulePath: "/src/lib/demoSupabase.ts", summary });
  const library = page.getByRole("button", { name: "Library", exact: true });
  if (await library.isVisible()) await library.click();
  await page.getByRole("link", { name: "Feeds", exact: true }).click();
  const inbox = page.getByRole("region", { name: "Feed items", exact: true });
  await expect(inbox.getByRole("heading", { name: "Long summary lead" })).toBeVisible();

  // The name flips between "Show full summary" and "Show less", so match both.
  const toggle = inbox.getByRole("button", { name: /^(Show full summary|Show less)$/ });
  await toggle.focus();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.press("Enter");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(toggle).toHaveText("Show less");
  const text = inbox.locator("p[id]").filter({ hasText: "First paragraph" });
  expect(await text.evaluate((element) => element.textContent)).toBe(summary);

  await page.keyboard.press("Space");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(toggle).toBeFocused();
});


for (const width of [390, 1280]) {
  test(`review and export five selected feed leads at ${width}px`, async ({ page, context }) => {
    await enableDemoMode(context);
    await page.setViewportSize({ width, height: 844 });
    await gotoDemoView(page, "/tasks");
    const titles = Array.from({ length: 7 }, (_, i) => `Shortlist lead ${i}`);
    await insertLeads(page, titles);
    const library = page.getByRole("button", { name: "Library", exact: true });
    if (await library.isVisible()) await library.click();
    await page.getByRole("link", { name: "Feeds", exact: true }).click();
    const shortlist = page.getByRole("region", { name: "Reviewed lead shortlist" });
    const preview = shortlist.getByRole("button", { name: "Preview shortlist export" });
    await expect(preview).toBeDisabled();
    for (const title of titles.slice(0, 5)) await page.getByRole("checkbox", { name: `Select ${title} for shortlist` }).check();
    await preview.click();
    await expect(shortlist.getByText("5 selected for shortlist")).toBeVisible();
    const filePromise = page.waitForEvent("download");
    await shortlist.getByRole("button", { name: "Download shortlist JSON" }).click();
    const file = await filePromise;
    const path = await file.path();
    expect(path).not.toBeNull();
    const data = JSON.parse(await readFile(path!, "utf8"));
    expect(data.leads.map((item: { id: string }) => item.id).sort()).toEqual(titles.slice(0, 5).sort());
    expect(Object.keys(data.leads[0]).sort()).toEqual(["id", "source", "status", "title", "type"]);
    expect(data.leads.every((item: { source: { state: string }; status: string }) => item.source.state === "unattributed" && item.status === "new")).toBe(true);
    await page.getByRole("searchbox", { name: "Search titles and summaries" }).fill("Shortlist lead 6");
    await expect(shortlist.getByRole("button", { name: "Download shortlist JSON" })).toHaveCount(0);
    await expect(preview).toBeDisabled();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}
