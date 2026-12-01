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
  await expect(page.getByText(/Reload other open demo tabs/i)).toBeVisible();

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

test("reading another note or only an ID does not make a stale note edit safe", async ({ context, page: first }) => {
  // Exercise the adapter without the app's startup library reads.
  await context.route("**/demo-cross-tab-fixture", (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Demo adapter</title>" }));
  await first.goto("/demo-cross-tab-fixture");
  const second = await context.newPage();
  await second.goto("/demo-cross-tab-fixture");
  const getNote = (page: Page, id: string) => page.evaluate(async ({ modulePath, id }) => {
    const { demoSupabase } = await import(modulePath);
    return demoSupabase.from("notes").select("title").eq("id", id).single();
  }, { modulePath, id });
  const edit = (page: Page, title: string) => page.evaluate(async ({ modulePath, title }) => {
    const { demoSupabase } = await import(modulePath);
    return demoSupabase.from("notes").update({ title }).eq("id", "note-0001")
      .select("title").single();
  }, { modulePath, title });
  expect((await getNote(second, "note-0001")).data.title).not.toBe("A's saved edit");
  expect((await edit(first, "A's saved edit")).error).toBeNull();
  expect((await getNote(second, "note-0002")).error).toBeNull();
  const lookup = await second.evaluate(async (modulePath) => {
    const { demoSupabase } = await import(modulePath);
    return demoSupabase.from("notes").select("id").eq("id", "note-0001").single();
  }, modulePath);
  expect(lookup.data).toEqual({ id: "note-0001" });
  expect((await edit(second, "B's stale edit")).error?.code).toBe("DEMO_STALE_WRITE");
  expect((await getNote(second, "note-0001")).data.title).toBe("A's saved edit");
  expect((await edit(second, "B's refreshed edit")).error).toBeNull();
});

test("a full storage quota leaves legacy data intact and reports the save failure", async ({ page, context }) => {
  await enableDemoMode(context);
  await gotoDemoView(page, "/tasks");
  await page.evaluate(async (modulePath) => {
    const { buildDemoTables } = await import(modulePath);
    const seed = buildDemoTables();
    seed.topics.push({ id: "quota-control", user_id: "demo-user-0001", name: "Original quota control" });
    localStorage.setItem("rq_demo_tables_v1", JSON.stringify(seed));
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === "rq_demo_tables_v2") throw new DOMException("Storage full", "QuotaExceededError");
      return write.call(this, key, value);
    };
  }, "/src/lib/demoData.ts");

  expect((await saveTopic(page, "Quota rejected save")).error?.code).toBe("DEMO_PERSIST_FAILED");
  await expect(page.getByText(/could not save.*storage/i)).toBeVisible();
  const readNames = () => page.evaluate(async (modulePath) => {
    const { demoSupabase } = await import(modulePath);
    const { data } = await demoSupabase.from("topics").select("name");
    return data.map(({name}: {name: string}) => name);
  }, modulePath);
  expect(await readNames()).toContain("Original quota control");
  expect(await readNames()).not.toContain("Quota rejected save");
  await page.reload();
  expect(await readNames()).toContain("Original quota control");
  expect(await readNames()).not.toContain("Quota rejected save");
});

test("a mounted demo editor does not overwrite a newer title after a full background read", async ({ context, page: first }) => {
  await enableDemoMode(context);
  const path = "/notes/note-0001";
  await gotoDemoView(first, path);
  const second = await context.newPage();
  await gotoDemoView(second, path);
  const title = second.getByRole("textbox", { name: "Note title" });
  await expect(title).toHaveValue("RAG design notes");
  const save = await first.evaluate(async (modulePath) => {
    const { demoSupabase } = await import(modulePath);
    return demoSupabase.from("notes").update({ title: "Other tab's newer title" })
      .eq("id", "note-0001").select().single();
  }, modulePath);
  expect(save.error).toBeNull();
  await second.evaluate(async (modulePath) => {
    const { demoSupabase } = await import(modulePath);
    return demoSupabase.from("notes").select("*").eq("id", "note-0001").single();
  }, modulePath);
  await title.fill("This tab's older draft");
  await expect(second.getByText(/changed in another tab/i).first()).toBeVisible();
  await expect(title).toHaveValue("This tab's older draft");
  await first.reload();
  const freshTitle = first.getByRole("textbox", { name: "Note title" });
  await expect(freshTitle).toHaveValue("Other tab's newer title");

  // A freshly loaded editor can save again without reopening between its own saves.
  const persistedTitle = () => first.evaluate(async (modulePath) => {
    const { demoSupabase } = await import(modulePath);
    const { data } = await demoSupabase.from("notes").select("title").eq("id", "note-0001").single();
    return data.title;
  }, modulePath);
  for (const text of ["First save after reload", "Second save without reload"]) {
    await freshTitle.fill(text);
    await expect.poll(persistedTitle).toBe(text);
  }
});
