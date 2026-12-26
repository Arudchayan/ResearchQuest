import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { DEMO_USER_ID } from "../src/lib/demo";
import { buildDemoTables } from "../src/lib/demoData";

const userId = "00000000-0000-4000-8000-000000001511";
const user = {
  id: userId, aud: "authenticated", role: "authenticated",
  app_metadata: { provider: "email" }, user_metadata: {},
  email: "synthetic@example.test", created_at: "2026-12-10T12:00:00Z",
};

/** A signed-in workspace on a synthetic backend that can be disconnected. */
async function signIn(context: BrowserContext, page: Page) {
  const tables = buildDemoTables();
  const backend = { online: true, writes: [] as string[] };
  await context.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.hostname === "127.0.0.1") return route.continue();
    if (url.hostname !== "example.supabase.co") return route.abort();
    // An error status stands in for the disconnect: the client spends several
    // seconds retrying reads that are aborted outright.
    if (!backend.online) return route.fulfill({ status: 500, json: { message: "Unreachable" } });
    if (url.pathname === "/auth/v1/token") {
      const token = "eyJhbGciOiJub25lIn0." + Buffer.from(JSON.stringify({
        sub: userId, exp: Math.floor(Date.now() / 1000) + 3600,
      })).toString("base64url") + ".";
      return route.fulfill({ json: { access_token: token, refresh_token: "synthetic", token_type: "bearer", expires_in: 3600, user } });
    }
    if (url.pathname === "/auth/v1/logout") return route.fulfill({ status: 204 });
    if (url.pathname === "/auth/v1/user") return route.fulfill({ json: { user } });
    const name = url.pathname.split("/").at(-1) ?? "";
    if (url.pathname.startsWith("/rest/v1/") && !["GET", "HEAD", "OPTIONS"].includes(request.method())) {
      backend.writes.push(`${request.method()} ${name}`);
    }
    if (!url.pathname.startsWith("/rest/v1/")) return route.abort();
    const rows = (tables[name] ?? []).map((row) => ({
      ...row, ...(row.user_id === DEMO_USER_ID ? { user_id: userId } : {}),
      ...(name === "user_profiles" ? { id: userId } : {}),
    }));
    return route.fulfill({
      headers: { "access-control-expose-headers": "content-range", "content-range": `0-${Math.max(rows.length - 1, 0)}/${rows.length}` },
      json: request.headers().accept?.includes("vnd.pgrst.object") ? (rows[0] ?? null) : rows,
    });
  });
  await page.goto("/");
  await page.getByLabel(/^Email$/).fill(user.email);
  await page.getByLabel(/^Password$/).fill("Synthetic-only-1!");
  await page.getByRole("button", { name: /^Sign In$/i }).click();
  await expect(page.locator("#main-content")).toBeVisible();
  return { backend, tables };
}

/** Keys of this account's list snapshots as stored on disk. */
const snapshotKeys = (page: Page) => page.evaluate((id) => new Promise<string[]>((resolve, reject) => {
  const open = indexedDB.open("rq-list-cache", 1);
  open.onerror = () => reject(open.error);
  open.onsuccess = () => {
    const request = open.result.transaction("lists").objectStore("lists").getAllKeys();
    request.onsuccess = () => {
      open.result.close();
      resolve(request.result.map(String).filter((key) => key.startsWith("list:") && key.includes(id)).sort());
    };
  };
}), userId);

test("clearing device copies reloads them without touching cloud rows or preferences", async ({ context, page }) => {
  const { backend } = await signIn(context, page);
  const expected = ["notes", "papers", "ideas"].map((resource) => `list:${resource}:${userId}`);
  await expect.poll(() => snapshotKeys(page)).toEqual(expect.arrayContaining(expected));
  await page.evaluate(() => localStorage.setItem("unrelated-preference", "kept"));
  const writes = backend.writes.length;

  await page.getByRole("button", { name: "Data & Backup" }).click();
  const dialog = page.getByRole("dialog", { name: "Data Management" });
  await dialog.getByRole("tab", { name: "This device" }).click();
  await dialog.getByRole("button", { name: "Clear saved copies" }).click();
  await expect(dialog.getByRole("status")).toHaveText("Saved copies cleared.");

  await expect.poll(() => snapshotKeys(page)).toEqual(expect.arrayContaining(expected));
  expect(backend.writes.slice(writes)).toEqual([]);
  expect(await page.evaluate(() => localStorage.getItem("unrelated-preference"))).toBe("kept");
});

test("a pinned paper stays readable after disconnecting and losing list copies", async ({ context, page }) => {
  const { backend, tables } = await signIn(context, page);
  const title = String(tables.papers[0].title);
  await page.getByRole("link", { name: "Papers", exact: true }).first().click();
  await page.getByRole("button", { name: title }).first().click();
  await page.getByRole("button", { name: "Pin offline" }).click();
  await expect(page.getByText(/^Pinned offline · saved/)).toBeVisible();

  backend.online = false;
  // Stand in for expiry and retention: every list snapshot is gone.
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open("rq-list-cache", 1);
    open.onsuccess = () => {
      const tx = open.result.transaction("lists", "readwrite");
      tx.objectStore("lists").delete(IDBKeyRange.bound("list:", "list:\uffff"));
      tx.oncomplete = () => { open.result.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    };
  }));
  await page.reload();

  const pinned = page.getByRole("region", { name: "Pinned offline records" });
  await pinned.getByText(title).click();
  await expect(pinned.getByText(String((tables.papers[0].authors as string[])[0]))).toBeVisible();
  await pinned.getByRole("button", { name: "Remove offline copy" }).click();
  await expect(pinned.getByText("Nothing is pinned on this device.")).toBeVisible();
});

test("signing out removes the automatic list copies but keeps a pin", async ({ context, page }) => {
  const { tables } = await signIn(context, page);
  const list = `list:papers:${userId}`;
  await expect.poll(() => snapshotKeys(page)).toContain(list);
  await page.getByRole("link", { name: "Papers", exact: true }).first().click();
  await page.getByRole("button", { name: String(tables.papers[0].title) }).first().click();
  await page.getByRole("button", { name: "Pin offline" }).click();
  await expect(page.getByText(/^Pinned offline · saved/)).toBeVisible();
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: /^(sign|log) ?out$/i }).first().click();
  await expect(page.getByRole("button", { name: /^Sign In$/i })).toBeVisible();
  await expect.poll(() => snapshotKeys(page)).toEqual([]);
  expect(await page.evaluate(() => new Promise<number>((resolve, reject) => {
    const open = indexedDB.open("rq-list-cache", 1);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const request = open.result.transaction("lists").objectStore("lists").getAllKeys();
      request.onsuccess = () => {
        open.result.close();
        resolve(request.result.filter((key) => !String(key).startsWith("list:")).length);
      };
    };
  }))).toBe(1);
});

test("an expired list moves from refreshing to offline, and a retry clears both", async ({ context, page }) => {
  await signIn(context, page);
  const key = `list:notes:${userId}`;
  await expect.poll(() => snapshotKeys(page)).toContain(key);
  // Age the notes snapshot past its time to live.
  await page.evaluate((id) => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open("rq-list-cache", 1);
    open.onsuccess = () => {
      const tx = open.result.transaction("lists", "readwrite");
      const read = tx.objectStore("lists").get(id);
      read.onsuccess = () => tx.objectStore("lists").put({ ...read.result, fetchedAt: Date.now() - 3_600_000 }, id);
      tx.oncomplete = () => { open.result.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    };
  }), key);

  let fail = () => {};
  const failed = new Promise<void>((resolve) => { fail = resolve; });
  let healthy = false;
  await context.route("**/rest/v1/notes*", async (route) => {
    if (healthy) return route.fallback();
    await failed;
    return route.fulfill({ status: 500, json: { message: "Unreachable" } });
  });
  await page.goto("/notes");

  const banner = page.getByRole("status").filter({ hasText: "Showing cached data" });
  const note = page.getByRole("list", { name: "Note results" }).getByText("RAG design notes", { exact: true });
  await expect(banner).toContainText("Refreshing.");
  await expect(note).toBeVisible();

  await context.setOffline(true);
  await expect(banner).toContainText("You're offline.");
  fail();
  await context.setOffline(false);
  await expect(banner).toContainText("Refresh failed.");
  await expect(note).toBeVisible();

  healthy = true;
  await page.getByRole("button", { name: "Try again" }).first().click();
  await expect(banner).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
});
