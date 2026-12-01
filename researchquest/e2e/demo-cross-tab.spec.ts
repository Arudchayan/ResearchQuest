import { expect, test, type Page } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

const modulePath = "/src/lib/demoSupabase.ts";
const user = "demo-user-0001";

async function saveTopic(page: Page, name: string) {
  return page.evaluate(async ({ modulePath, user, name }) => {
    const { demoSupabase } = await import(modulePath);
    return demoSupabase.from("topics").insert({user_id: user, name}).select("id, name").single();
  }, { modulePath, user, name });
}

async function setQuestProgress(page: Page, progress: number) {
  return page.evaluate(async ({ modulePath, progress }) => {
    const { demoSupabase } = await import(modulePath);
    return demoSupabase.from("topic_quests").update({ progress_count: progress }).eq("id", "quest-0001")
      .select("id, progress_count").single();
  }, { modulePath, progress });
}

async function readQuestProgress(page: Page): Promise<number> {
  return page.evaluate(async (modulePath) => {
    const { demoSupabase } = await import(modulePath);
    const { data } = await demoSupabase.from("topic_quests").select("progress_count")
      .eq("id", "quest-0001").single();
    return data.progress_count;
  }, modulePath);
}

test("unrelated stale-tab writes and concurrent demo creations all survive a new tab", async ({ context, page: first }) => {
  await enableDemoMode(context);
  await gotoDemoView(first, "/tasks");
  const second = await context.newPage();
  await gotoDemoView(second, "/tasks");

  expect((await setQuestProgress(first, 2)).error).toBeNull();
  expect((await saveTopic(second, "Unrelated stale-tab save")).error).toBeNull();
  const saves = await Promise.all([saveTopic(first, "Concurrent A"), saveTopic(second, "Concurrent B")]);
  expect(saves.map(({error}) => error)).toEqual([null, null]);
  expect(await readQuestProgress(second)).toBe(2);

  await Promise.all([first.close(), second.close()]);
  const next = await context.newPage();
  await gotoDemoView(next, "/tasks");
  const names = await next.evaluate(async (modulePath) => {
    const { demoSupabase } = await import(modulePath);
    const result = await demoSupabase.from("topics").select("name");
    return result.data.map(({name}: {name: string}) => name);
  }, modulePath);
  expect(names).toEqual(expect.arrayContaining(["Unrelated stale-tab save", "Concurrent A", "Concurrent B"]));
  expect(await readQuestProgress(next)).toBe(2);
});

test("a stale edit of the same quest is rejected until it is refreshed", async ({ context, page: first }) => {
  await enableDemoMode(context);
  await gotoDemoView(first, "/tasks");
  const second = await context.newPage();
  await gotoDemoView(second, "/tasks");
  expect(await readQuestProgress(second)).toBe(1);
  expect((await setQuestProgress(first, 2)).error).toBeNull();
  const rejected = await setQuestProgress(second, 3);
  expect(rejected.error?.message).toMatch(/refresh/i);
  expect(await readQuestProgress(second)).toBe(2);
  expect((await setQuestProgress(second, 3)).error).toBeNull();
  expect(await readQuestProgress(first)).toBe(3);
});

test("keeps a legacy save on upgrade and isolates a later pre-update tab", async ({ context, page }) => {
  await enableDemoMode(context);
  await gotoDemoView(page, "/tasks");
  await page.evaluate(async (modulePath) => {
    const { buildDemoTables } = await import(modulePath);
    const seed = buildDemoTables();
    seed.topics.push({ id: "legacy-topic", user_id: "demo-user-0001", name: "Saved before upgrade" });
    localStorage.setItem("rq_demo_tables_v1", JSON.stringify(seed));
  }, "/src/lib/demoData.ts");
  await page.reload();
  expect((await saveTopic(page, "Saved after upgrade")).error).toBeNull();

  // Emulate an old bundle still persisting its stale v1 snapshot.
  await page.evaluate(() => {
    const legacy = JSON.parse(localStorage.getItem("rq_demo_tables_v1")!);
    legacy.topics.push({ id: "old-tab", user_id: "demo-user-0001", name: "Old tab late save" });
    localStorage.setItem("rq_demo_tables_v1", JSON.stringify(legacy));
  });
  await page.reload();
  const names = await page.evaluate(async (modulePath) => {
    const { demoSupabase } = await import(modulePath);
    const { data } = await demoSupabase.from("topics").select("name");
    return data.map(({name}: {name: string}) => name);
  }, modulePath);
  expect(names).toEqual(expect.arrayContaining(["Saved before upgrade", "Saved after upgrade"]));
  expect(names).not.toContain("Old tab late save");
});

test("does not claim to save shared demo data without a write lock", async ({ page, context }) => {
  await enableDemoMode(context);
  await context.addInitScript(() => {
    Object.defineProperty(navigator, "locks", { configurable: true, value: undefined });
  });
  await gotoDemoView(page, "/tasks");
  const result = await saveTopic(page, "Unsafe save");
  expect(result.error?.code).toBe("DEMO_WRITE_LOCK_UNAVAILABLE");
  await expect(page.getByText(/cannot safely coordinate demo saves/i)).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("rq_demo_tables_v2"))).toBeNull();
});

test("a topic saved in a stale tab preserves progress and Refresh sees the persisted quest", async ({ context, page: first }) => {
  await enableDemoMode(context);
  const path = "/topics/topic-ai-agents";
  await gotoDemoView(first, path);
  const second = await context.newPage();
  await gotoDemoView(second, path);
  await expect(first.getByText("1 of 3 items", {exact: true})).toBeVisible();
  await expect(second.getByText("1 of 3 items", {exact: true})).toBeVisible();

  await first.getByRole("button", { name: "Mark progress", exact: true }).click();
  await expect(first.getByText("2 of 3 items", {exact: true})).toBeVisible();
  await second.getByRole("button", { name: "New Topic", exact: true }).click();
  const title = second.getByRole("textbox", { name: "Topic name", exact: true });
  await title.fill("Demo cross-tab UI control");
  await title.press("Enter");
  await expect(second.getByRole("button", { name: "Open topic: Demo cross-tab UI control", exact: true })).toBeVisible();

  await second.goto(path);
  await expect(second.getByText("2 of 3 items", {exact: true})).toBeVisible();
  await second.getByRole("button", { name: "Mark progress", exact: true }).click();
  await expect(second.getByText("3 of 3 items", {exact: true})).toBeVisible();
  await first.getByRole("button", { name: "Refresh topic quests" }).click();
  await expect(first.getByText("3 of 3 items", {exact: true})).toBeVisible();
});
