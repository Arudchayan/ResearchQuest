import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import ts from "typescript";

const origin = "http://localhost:4188";
const modulePath = "/idbCache.js";
const transpileFixture = (file: string) => ts.transpileModule(readFileSync(file, "utf8"), {
  compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext },
}).outputText;
const fixtureModules = new Map([
  [modulePath, transpileFixture("src/lib/idbCache.ts")],
  ["/demoData", transpileFixture("src/lib/demoData.ts")],
]);

test("deleted account cannot be recached by a late tab or a reopened tab", async ({ context }) => {
  // Intercept the fixture origin entirely. This test has no backend or live account.
  await context.route(`${origin}/**`, async (route) => {
    const pathname = new URL(route.request().url()).pathname;
    const source = fixtureModules.get(pathname);
    if (source !== undefined) {
      await route.fulfill({ contentType: "application/javascript", body: source });
    } else if (pathname === "/") {
      await route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>Account cache fixture</title>",
      });
    } else {
      await route.fulfill({ status: 404, body: "Fixture resource not found" });
    }
  });
  // Simulate a tab that misses the broadcast; shared IndexedDB must enforce deletion.
  await context.addInitScript(() => {
    Object.defineProperty(window, "BroadcastChannel", {
      configurable: true, value: undefined,
    });
  });
  const deleting = await context.newPage();
  const second = await context.newPage();
  await Promise.all([deleting.goto(origin), second.goto(origin)]);

  const deleted = "synthetic-deleted-user";
  const kept = "synthetic-second-user";
  const seed = await second.evaluate(async ({ modulePath, deleted, kept }) => {
    const cache = await import(modulePath) as typeof import("../src/lib/idbCache");
    await cache.writeListCache(cache.cacheKeyForList("notes", deleted), ["private note"]);
    await cache.writeListCache(cache.cacheKeyForList("notes", kept), ["other note"]);
    return (await cache.readListCache(cache.cacheKeyForList("notes", deleted)))?.data;
  }, { modulePath, deleted, kept });
  expect(seed).toEqual(["private note"]);

  await deleting.evaluate(async ({ modulePath, deleted }) => {
    const cache = await import(modulePath) as typeof import("../src/lib/idbCache");
    await cache.forgetDeletedAccountCache(deleted);
  }, { modulePath, deleted });

  // The UI must also be able to check the marker before publishing a response,
  // even when this tab did not learn about the deletion via a broadcast.
  const eligibility = await second.evaluate(async ({ modulePath, deleted, kept }) => {
    const cache = await import(modulePath) as typeof import("../src/lib/idbCache");
    const previouslyKnown = cache.isKnownDeletedAccount(deleted);
    return {
      previouslyKnown,
      deleted: await cache.isDeletedAccount(deleted),
      other: await cache.isDeletedAccount(kept),
    };
  }, { modulePath, deleted, kept });
  expect(eligibility).toEqual({ previouslyKnown: false, deleted: true, other: false });

  await second.reload();
  const late = await second.evaluate(async ({ modulePath, deleted, kept }) => {
    const cache = await import(modulePath) as typeof import("../src/lib/idbCache");
    const key = cache.cacheKeyForList("notes", deleted);
    await cache.writeListCache(key, ["late private note"]);
    const disk = await new Promise<unknown>((resolve, reject) => {
      const open = indexedDB.open("rq-list-cache", 1);
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction("lists", "readonly");
        tx.oncomplete = () => db.close();
        const get = tx.objectStore("lists").get(key);
        get.onerror = () => reject(get.error);
        get.onsuccess = () => resolve(get.result ?? null);
      };
    });
    return {
      disk,
      deleted: await cache.readListCache(key),
      other: (await cache.readListCache(cache.cacheKeyForList("notes", kept)))?.data,
    };
  }, { modulePath, deleted, kept });
  expect(late).toEqual({ disk: null, deleted: null, other: ["other note"] });

  await second.reload();
  const afterReload = await second.evaluate(async ({ modulePath, deleted }) => {
    const cache = await import(modulePath) as typeof import("../src/lib/idbCache");
    await cache.clearListCache();
    const key = cache.cacheKeyForList("notes", deleted);
    await cache.writeListCache(key, ["another late note"]);
    return cache.readListCache(key);
  }, { modulePath, deleted });
  expect(afterReload).toBeNull();
});
