import { expect, test, type Page } from "@playwright/test";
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

  page.once("dialog", (dialog) => dialog.accept());
  await inbox.getByRole("button", { name: `Promote ${oldest} to Paper` }).click();
  await expect(count).toHaveText("101 of 101 items");
  await expect(inbox.getByRole("heading", { name: oldest })).toHaveCount(0);
  await expect(page.getByText(/linked an existing paper/i)).toBeVisible();
  await page.getByRole("button", { name: "Undo", exact: true }).click();

  await expect(count).toHaveText("102 of 102 items");
  await expect(inbox.getByRole("heading", { name: oldest })).toBeVisible();
  await expect(inbox.getByRole("button", { name: /load older/i })).toHaveCount(0);
});
