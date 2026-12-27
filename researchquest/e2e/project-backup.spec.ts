import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { DEMO_USER_ID } from "../src/lib/demo";
import { buildDemoTables } from "../src/lib/demoData";
import { backupReminderKey } from "../src/store/backupStore";
import { PROJECT_BACKUP_APP } from "../src/utils/projectBackup";

for (const workspaceFails of [false, true]) test(`project backup restores only after confirmation (workspace ${workspaceFails ? "rolled back" : "committed"})`, async ({ context, page }) => {
  const owner = "00000000-0000-4000-8000-000000001568";
  const projectId = "00000000-0000-4000-8000-000000001569";
  const noteId = "00000000-0000-4000-8000-000000001570";
  const user = { id: owner, aud: "authenticated", role: "authenticated",
    email: "backup-fixture@example.test", app_metadata: { provider: "email" }, user_metadata: {} };
  const token = "eyJhbGciOiJub25lIn0." + Buffer.from(JSON.stringify({
    sub: owner, exp: Math.floor(Date.now() / 1000) + 3600,
  })).toString("base64url") + ".";
  const tables = buildDemoTables();
  const project = { id: projectId, user_id: owner, name: "Thesis" };
  const milestones = [
    { id: owner, user_id: owner, project_id: projectId, title: "Complete", completed: true },
    { id: projectId, user_id: owner, project_id: projectId, title: "Pending", completed: false },
    { id: noteId, user_id: owner, project_id: null, title: "Unlinked", completed: false },
  ];
  const note = { id: noteId, user_id: owner, title: "Reading notes", markdown_body: "Synthetic note body" };
  const writes: string[] = [];
  const ownerRows = (name: string) => name === "notes" ? [note] : (tables[name] ?? []).map(row => ({
    ...row, ...(row.user_id === DEMO_USER_ID ? { user_id: owner } : {}), ...(name === "user_profiles" ? { id: owner } : {}),
  }));
  await context.addInitScript(({ key }) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ changesSinceBackup: 50, firstSeenAt: "2026-12-10T12:00:00Z" }));
  }, { key: backupReminderKey(owner) });
  await context.route("**/*", async (route) => {
    const req = route.request(), url = new URL(req.url());
    if (url.hostname === "127.0.0.1") return route.continue();
    if (url.hostname !== "example.supabase.co") return route.abort();
    if (url.pathname === "/auth/v1/token") return route.fulfill({ json: {
      access_token: token, refresh_token: "synthetic", token_type: "bearer", expires_in: 3600, user,
    } });
    if (url.pathname === "/auth/v1/user") return route.fulfill({ json: user });
    if (url.pathname === "/rest/v1/rpc/read_backup_snapshot_with_projects") {
      return route.fulfill({ json: { user: ownerRows("user_profiles")[0], notes: [note], papers: [], ideas: [], tasks: [],
        topics: [], topicNotes: [], topicIdeas: [], topicPapers: [], topicQuests: [], researchGoals: [],
        researchProjects: [project], researchMilestones: milestones } });
    }
    if (url.pathname === "/rest/v1/rpc/restore_project_backup_pair") {
      expect(req.headers().authorization).toBe(`Bearer ${token}`);
      expect(req.postDataJSON()).toEqual({ p_source_owner: owner, p_projects: [project], p_milestones: milestones });
      writes.push("pair");
      return route.fulfill({ json: { projectsImported: 1, projectsSkipped: 0, milestonesImported: 3, milestonesSkipped: 0 } });
    }
    if (url.pathname === "/rest/v1/rpc/restore_workspace_backup") {
      expect(writes).toEqual(["pair"]);
      expect(req.headers().authorization).toBe(`Bearer ${token}`);
      expect(req.postDataJSON()).toEqual({ p_data: {
        topics: [], notes: [note], papers: [], ideas: [], tasks: [],
        research_goals: [], topic_quests: [], topic_notes: [], topic_papers: [], topic_ideas: [],
      } });
      writes.push("workspace");
      return workspaceFails
        ? route.fulfill({ status: 409, json: { code: "23503", message: "Synthetic FK failure" } })
        : route.fulfill({ json: { imported: 1, skipped: 0, notRestored: 0 } });
    }
    if (url.pathname === "/rest/v1/notes" && req.method() === "POST") {
      writes.push("unexpected direct notes write");
      return route.fulfill({ status: 500, json: { message: "Unexpected direct notes write" } });
    }
    if (!["GET", "HEAD"].includes(req.method())) return route.fulfill({ status: 500, json: { message: "Unexpected write" } });
    const name = url.pathname.split("/").at(-1) ?? "";
    const rows = req.method() === "HEAD" ? [] : ownerRows(name);
    return route.fulfill({
      headers: { "access-control-expose-headers": "content-range", "content-range": rows.length ? `0-${rows.length - 1}/${rows.length}` : "*/0" },
      json: req.headers().accept?.includes("vnd.pgrst.object") ? rows[0] ?? null : rows,
    });
  });

  await page.goto("/");
  await page.getByLabel(/^Email$/).fill(user.email);
  await page.getByLabel(/^Password$/).fill("Synthetic-only-1!");
  await page.getByRole("button", { name: /^Sign In$/i }).click();
  const reminder = page.getByRole("region", { name: "Backup reminders" });
  await reminder.getByRole("button", { name: /^Download backup$/i }).press("Enter");
  const dialog = page.getByRole("dialog", { name: "Data Management" });
  const downloadReady = page.waitForEvent("download");
  await dialog.getByRole("button", { name: /^Download Backup/ }).press("Enter");
  const downloaded = await downloadReady;
  const path = (await downloaded.path())!;
  const file = JSON.parse(await readFile(path, "utf8"));
  expect(file.metadata.appName).toBe(PROJECT_BACKUP_APP);
  expect(file.researchProjects).toEqual([project]);
  expect(file.researchMilestones).toEqual(milestones);
  await dialog.getByRole("tab", { name: "Import Data" }).click();
  await dialog.locator('input[type="file"]').setInputFiles({ name: "backup.json", mimeType: "application/json", buffer: await readFile(path) });
  await expect(dialog.getByText("Projects and Milestones (1 project, 3 milestones)")).toBeVisible();
  expect(writes).toEqual([]);
  await dialog.getByRole("button", { name: "Import selected backup" }).press("Enter");
  if (workspaceFails) {
    await expect(dialog.getByRole("alert").filter({ hasText: "Already imported 4 records. The remaining restore was rolled back." })).toBeVisible();
    await expect(dialog.getByText("Import complete")).toHaveCount(0);
    await expect(dialog.getByRole("heading", { name: "Import preview" })).toBeVisible();
  } else {
    await expect(dialog.getByText("Import complete")).toBeVisible();
    await expect(dialog.getByText(/Added 5 records/)).toBeVisible();
  }
  expect(writes).toEqual(["pair", "workspace"]);
});
