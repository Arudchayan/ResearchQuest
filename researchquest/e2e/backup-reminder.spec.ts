import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { DEMO_USER_ID } from "../src/lib/demo";
import { buildDemoTables } from "../src/lib/demoData";
import { backupReminderKey } from "../src/store/backupStore";
import { enableDemoMode, gotoDemoView } from "./a11y";

const userId = "00000000-0000-4000-8000-000000001579";
const key = backupReminderKey(userId);
const firstSeenAt = "2026-12-10T12:00:00Z";

test("a signed-in reminder survives cancel and clears after a real backup download", async ({ context, page }) => {
  const tables = buildDemoTables();
  let snapshotFailure: "missing" | "outage" | null = null;
  let snapshotRequests = 0;
  let downloads = 0;
  page.on("download", () => { downloads += 1; });
  const user = {
    id: userId, aud: "authenticated", role: "authenticated",
    app_metadata: { provider: "email" }, user_metadata: {},
    email: "synthetic@example.test", created_at: firstSeenAt,
  };
  await context.addInitScript(({ k, firstSeenAt }) => {
    if (!localStorage.getItem(k)) localStorage.setItem(k, JSON.stringify({ changesSinceBackup: 50, firstSeenAt }));
  }, { k: key, firstSeenAt });
  await context.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.hostname === "127.0.0.1") return route.continue();
    if (url.hostname !== "example.supabase.co") return route.abort();
    if (url.pathname === "/auth/v1/token" && req.method() === "POST") {
      const token = "eyJhbGciOiJub25lIn0." + Buffer.from(JSON.stringify({
        sub: userId, exp: Math.floor(Date.now() / 1000) + 3600,
      })).toString("base64url") + ".";
      return route.fulfill({ json: { access_token: token, refresh_token: "synthetic", token_type: "bearer", expires_in: 3600, user } });
    }
    if (url.pathname === "/auth/v1/user") return route.fulfill({ json: { user } });
    const ownerRows = (name: string) => (tables[name] ?? []).map((row) => ({
      ...row, ...(row.user_id === DEMO_USER_ID ? { user_id: userId } : {}),
      ...(name === "user_profiles" ? { id: userId } : {}),
    }));
    if (["/rest/v1/rpc/read_backup_snapshot", "/rest/v1/rpc/read_backup_snapshot_with_projects"].includes(url.pathname) && req.method() === "POST") {
      snapshotRequests += 1;
      if (snapshotFailure === "outage") return route.fulfill({ status: 503, json: { message: "Synthetic snapshot failure" } });
      if (snapshotFailure === "missing") return route.fulfill({ status: 404, json: { code: "PGRST202", message: "Synthetic missing snapshot RPC" } });
      const map = {
        notes: "notes", papers: "papers", ideas: "ideas", tasks: "tasks", topics: "topics",
        topicNotes: "topic_notes", topicPapers: "topic_papers", topicIdeas: "topic_ideas", topicQuests: "topic_quests",
      };
      return route.fulfill({ json: {
        user: ownerRows("user_profiles")[0],
        researchProjects: [], researchMilestones: [], researchGoals: [],
        ...Object.fromEntries(Object.entries(map).map(([key, name]) => [key, ownerRows(name)])),
      } });
    }
    if (!["GET", "HEAD"].includes(req.method())) return route.fulfill({ status: 500, json: { message: "Unexpected synthetic write" } });
    const name = url.pathname.split("/").at(-1) ?? "";
    const rows = ownerRows(name);
    const offset = 0;
    const pageRows = rows;
    return route.fulfill({
      headers: {
        "access-control-expose-headers": "content-range",
        "content-range": pageRows.length ? `${offset}-${offset + pageRows.length - 1}/${rows.length}` : `*/${rows.length}`,
      },
      json: req.headers().accept?.includes("vnd.pgrst.object") ? (pageRows[0] ?? null) : pageRows,
    });
  });

  await page.goto("/");
  await page.getByLabel(/^Email$/).fill(user.email);
  await page.getByLabel(/^Password$/).fill("Synthetic-only-1!");
  await page.getByRole("button", { name: /^Sign In$/i }).click();
  const reminder = page.getByRole("region", { name: "Backup reminders" });
  const downloadButton = reminder.getByRole("button", { name: /^Download backup$/i });
  await expect(reminder.getByRole("status")).toBeVisible();
  await downloadButton.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Data Management" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Close data management" }).press("Enter");
  await expect(downloadButton).toBeFocused();
  await expect(reminder.getByRole("status")).toBeVisible();
  await expect.poll(() => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? "{}").changesSinceBackup, key)).toBe(50);

  await downloadButton.press("Enter");
  snapshotFailure = "outage";
  await dialog.getByRole("button", { name: /^Download Backup/ }).press("Enter");
  await expect(dialog.getByRole("alert")).toContainText("Could not read a complete workspace backup");
  expect(downloads).toBe(0);
  await expect.poll(() => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? "{}").changesSinceBackup, key)).toBe(50);
  snapshotFailure = "missing";
  const fallbackPending = page.waitForEvent("download");
  await dialog.getByRole("button", { name: /^Download Backup/ }).press("Enter");
  const fallback = await fallbackPending;
  expect(fallback.suggestedFilename()).toMatch(/^researchquest_backup_unverified_/);
  const fallbackData = JSON.parse(await readFile((await fallback.path())!, "utf8"));
  expect(fallbackData.notes.length).toBe(tables.notes.length);
  await expect(dialog.getByRole("status").filter({ hasText: "Your reminder was not cleared" })).toBeVisible();
  await expect.poll(() => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? "{}").changesSinceBackup, key)).toBe(50);
  snapshotFailure = null;

  const pending = page.waitForEvent("download");
  await dialog.getByRole("button", { name: /^Download Backup/ }).press("Enter");
  const downloaded = await pending;
  const path = await downloaded.path();
  expect(path).toBeTruthy();
  const data = JSON.parse(await readFile(path!, "utf8"));
  expect(data.metadata).toMatchObject({ appName: "ResearchQuest Projects Backup", consistency: "verified" });
  expect(data.user.id).toBe(userId);
  expect(data.notes.length).toBe(tables.notes.length);
  expect(snapshotRequests).toBe(4);
  await dialog.getByRole("button", { name: "Close data management" }).press("Enter");
  await expect(reminder.getByRole("status")).toHaveCount(0);
  await expect(reminder.getByText(/Last full backup download started: Today/)).toBeVisible();
  await expect(reminder.getByText(/Last full backup download started: Today/)).toBeFocused();
  await expect.poll(() => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? "{}").changesSinceBackup, key)).toBe(0);
});

test("a demo dashboard never shows the reminder even at the threshold", async ({ context, page }) => {
  await enableDemoMode(context);
  await context.addInitScript(({ k, firstSeenAt }) => {
    localStorage.setItem(k, JSON.stringify({ changesSinceBackup: 50, firstSeenAt }));
  }, { k: backupReminderKey(DEMO_USER_ID), firstSeenAt });
  await gotoDemoView(page, "/");
  await page.getByRole("button", { name: "Go to full workspace" }).click();
  await expect(page.getByText("Ready to make some progress today?")).toBeVisible();
  await expect(page.getByRole("region", { name: "Backup reminders" })).toHaveCount(0);
});
