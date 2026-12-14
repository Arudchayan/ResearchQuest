import { readFile } from "node:fs/promises";
import { extname, isAbsolute, resolve, sep } from "node:path";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";

const origin = "http://localhost:4280";
const v1 = "rq_demo_tables_v1";
const v2 = "rq_demo_tables_v2";
const firstNote = "/notes/note-0001";
const secondNote = "/notes/note-0002";
const types: Record<string, string> = {
  ".html": "text/html", ".css": "text/css", ".js": "text/javascript",
  ".svg": "image/svg+xml", ".woff": "font/woff", ".woff2": "font/woff2",
};

type Release = "legacy" | "current" | "forward";
const roots = {
  legacy: process.env.RQ_DEMO_LEGACY_DIST,
  current: process.env.RQ_DEMO_CURRENT_DIST,
  forward: process.env.RQ_DEMO_FORWARD_DIST,
};

async function simulateReleases(context: BrowserContext, forwardRoot = roots.forward) {
  let selected: Release = "legacy";
  const paths = {} as Record<Release, string>;
  const artifacts = { ...roots, forward: forwardRoot };
  for (const version of Object.keys(artifacts) as Release[]) {
    const dir = artifacts[version];
    if (!dir) throw new Error(`Set the dist path for the ${version} build`);
    paths[version] = resolve(dir);
    await readFile(resolve(paths[version], "index.html"));
  }

  // Real built files, no live network, one origin and one browser storage.
  // Each release switch is followed by a full navigation, not a hot reload.
  await context.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin || request.method() !== "GET") return route.abort();
    const root = paths[selected];
    const filename = resolve(root, request.isNavigationRequest() ? "index.html" : `.${url.pathname}`);
    if (!filename.startsWith(root + sep)) return route.abort();
    try {
      await route.fulfill({
        body: await readFile(filename),
        contentType: types[extname(filename)] ?? "application/octet-stream",
        headers: request.isNavigationRequest() ? { "x-fixture-release": selected } : {},
      });
    } catch {
      await route.fulfill({ status: 404 });
    }
  });
  return async (page: Page, version: Release, path: string) => {
    selected = version;
    const response = await page.goto(origin + path);
    expect(response?.headers()["x-fixture-release"]).toBe(version);
  };
}

const title = (page: Page) => page.getByRole("textbox", { name: "Note title" });
const enter = (page: Page) => page.locator("[data-rq-demo-entry]").first();
async function exit(page: Page) {
  await page.goto(origin + "/topics/topic-ai-agents");
  await page.getByRole("button", { name: "Exit demo", exact: true }).click();
  await expect(enter(page)).toBeVisible();
}
const storage = (page: Page, key: string) => page.evaluate((key) => localStorage.getItem(key), key);
async function save(page: Page, name: string, key: string) {
  await title(page).fill(name);
  await expect.poll(async () => (await storage(page, key))?.includes(name)).toBe(true);
}

async function verifyForwardBuild(context: BrowserContext, page: Page, dir?: string) {
  const release = await simulateReleases(context, dir);
  await release(page, "legacy", "/");
  await enter(page).click();
  await release(page, "legacy", firstNote);
  await expect(title(page)).toHaveValue("RAG design notes");
  await save(page, "Legacy edit before reset", v1);
  await exit(page);
  expect(await storage(page, v1)).toBeNull();

  await enter(page).click();
  await release(page, "legacy", firstNote);
  await save(page, "Legacy edit before upgrade", v1);
  await release(page, "current", firstNote);
  await expect(title(page)).toHaveValue("Legacy edit before upgrade");
  await release(page, "current", secondNote);
  await expect(title(page)).toHaveValue("Interview prep: research narratives");
  await save(page, "V2 edit before forward fix", v2);

  await release(page, "forward", firstNote);
  await expect(title(page)).toHaveValue("Legacy edit before upgrade");
  await release(page, "forward", secondNote);
  await expect(title(page)).toHaveValue("V2 edit before forward fix");
  await save(page, "Forward fix edit", v2);
  await release(page, "forward", secondNote);
  await expect(title(page)).toHaveValue("Forward fix edit");

  await exit(page);
  expect(await storage(page, v1)).toBeNull();
  expect(await storage(page, v2)).toBe("null");
  await enter(page).click();
  await release(page, "forward", firstNote);
  await expect(title(page)).toHaveValue("RAG design notes");
  await release(page, "forward", secondNote);
  await expect(title(page)).toHaveValue("Interview prep: research narratives");
}

test("a v2-aware forward build preserves both versions' edits and resets demo", async ({ context, page }) => {
  await verifyForwardBuild(context, page);
});

type Target = { deployment: string; sha: string; dist: string };
function readRecoveryTargets(raw: string): Target[] {
  const targets: unknown = JSON.parse(raw);
  if (!Array.isArray(targets) || targets.length === 0) {
    throw new Error("Recovery target inventory must name at least one exact artifact");
  }
  const ids = new Set<string>();
  for (const target of targets) {
    if (!target || typeof target !== "object" ||
        typeof target.deployment !== "string" || !/^dpl_[a-zA-Z0-9]+$/.test(target.deployment) ||
        typeof target.sha !== "string" || !/^[a-f0-9]{40}$/.test(target.sha) ||
        typeof target.dist !== "string" || !isAbsolute(target.dist)) {
      throw new Error("Every recovery target needs a deployment ID, full Git SHA and absolute dist path");
    }
    if (ids.has(target.deployment)) throw new Error("Duplicate deployment in recovery target inventory");
    ids.add(target.deployment);
  }
  return targets;
}

const inventory = process.env.RQ_DEMO_RECOVERY_TARGETS;
if (inventory !== undefined) {
  for (const { deployment, sha, dist } of readRecoveryTargets(inventory)) {
    test(`recovery target ${deployment} at ${sha} reads, writes and resets v2`, async ({ context, page }) => {
      await verifyForwardBuild(context, page, dist);
    });
  }
}

test("a plain legacy revert cannot read or reset demo v2", async ({ context, page }) => {
  const release = await simulateReleases(context);
  await release(page, "legacy", "/");
  await enter(page).click();
  await release(page, "legacy", firstNote);
  await expect(title(page)).toHaveValue("RAG design notes");
  await save(page, "Legacy title before upgrade", v1);

  await release(page, "current", firstNote);
  await expect(title(page)).toHaveValue("Legacy title before upgrade");
  await save(page, "New title in v2", v2);

  await release(page, "legacy", firstNote);
  expect(await storage(page, v1)).toContain("Legacy title before upgrade");
  expect(await storage(page, v1)).not.toContain("New title in v2");
  await save(page, "Edit made on unsafe rollback", v1);
  await release(page, "forward", firstNote);
  await expect(title(page)).toHaveValue("New title in v2");

  await release(page, "legacy", firstNote);
  await expect(title(page)).toHaveValue("Edit made on unsafe rollback");
  await exit(page);
  expect(await storage(page, v1)).toBeNull();
  expect(await storage(page, v2)).toContain("New title in v2");
  await enter(page).click();
  await release(page, "forward", firstNote);
  await expect(title(page)).toHaveValue("New title in v2");
  await exit(page);
  expect(await storage(page, v2)).toBe("null");
});
