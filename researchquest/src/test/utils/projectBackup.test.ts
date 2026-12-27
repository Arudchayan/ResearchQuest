// @vitest-environment jsdom
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { readBackupForPreview, summarizeBackup } from "../../utils/backupHealth";
import { exportData } from "../../utils/export";
import { importData } from "../../utils/import";
import { PROJECT_BACKUP_APP, PROJECT_BACKUP_VERSION } from "../../utils/projectBackup";

const { rpc, from, getSession, setHeader } = vi.hoisted(() => ({
  rpc: vi.fn(), from: vi.fn(), getSession: vi.fn(), setHeader: vi.fn(),
}));
vi.mock("../../lib/supabase", () => ({ supabase: { rpc, from, auth: { getSession } } }));
const a = "a1234567-1234-4123-8123-123456789abc";
const b = "b1234567-1234-4123-8123-123456789abc";
const id = "f1234567-1234-4123-8123-123456789abc";
const project = { id, user_id: a, name: "Thesis" };
const complete = { id, user_id: a, project_id: id, title: "Done", completed: true };
const pending = { ...complete, id: a, title: "Review", completed: false };
const legacy = { ...pending, id: b, project_id: null, title: "Unlinked" };
const snapshot = { user: { id: a }, notes: [{ id: "n1", user_id: a, title: null, markdown_body: "Reading" }],
  papers: [], ideas: [], tasks: [], topics: [], topicNotes: [], topicPapers: [], topicIdeas: [],
  topicQuests: [], researchGoals: [], researchProjects: [project], researchMilestones: [complete, pending, legacy] };
const input = { userId: a, completeWorkspace: true,
  includeResearchGoals: true, user: null, notes: [], papers: [], ideas: [], tasks: [], topics: [] };

function backupFile(value: unknown) {
  return new File([JSON.stringify(value)], "backup.json", { type: "application/json" });
}
const payload = { ...snapshot, metadata: { appName: PROJECT_BACKUP_APP, version: PROJECT_BACKUP_VERSION } };

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  getSession.mockResolvedValue({ data: { session: { user: { id: b }, access_token: "fixture-session-b" } }, error: null });
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:project-backup-test");
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

it("round-trips the download and read-only preview before a paired restore and legacy write", async () => {
  rpc.mockResolvedValueOnce({ data: snapshot, error: null });
  await exportData(input);
  const blob = vi.mocked(URL.createObjectURL).mock.lastCall?.[0] as Blob;
  const file = new File([await blob.text()], "backup.json", { type: "application/json" });
  const preview = await readBackupForPreview(file);
  expect(preview.metadata.appName).toBe(PROJECT_BACKUP_APP);
  expect(preview.metadata.appName).not.toBe("ResearchQuest"); // mandatory check in older importers
  expect(summarizeBackup(preview).projectCounts).toEqual({ projects: 1, milestones: 3 });
  expect(rpc).toHaveBeenCalledExactlyOnceWith("read_backup_snapshot_with_projects");
  expect(from).not.toHaveBeenCalled();

  rpc.mockReturnValueOnce({ setHeader }).mockResolvedValueOnce({ data: null, error: { code: "PGRST202" } });
  setHeader.mockResolvedValue({ error: null, data: { projectsImported: 1, milestonesImported: 3, projectsSkipped: 0, milestonesSkipped: 0 } });
  const upsert = vi.fn().mockResolvedValue({ error: null, count: 1 });
  from.mockReturnValue({ select: () => ({ in: async () => ({ count: 0, error: null }) }), upsert });
  await expect(importData(file, b)).resolves.toEqual({ success: true, imported: 5, skipped: 0, tables: expect.any(Object) });
  expect(rpc).toHaveBeenNthCalledWith(2, "restore_project_backup_pair", {
    p_source_owner: a, p_projects: [project], p_milestones: [complete, pending, legacy],
  });
  expect(setHeader).toHaveBeenCalledExactlyOnceWith("Authorization", "Bearer fixture-session-b");
  expect(setHeader.mock.invocationCallOrder[0]).toBeLessThan(upsert.mock.invocationCallOrder[0]);
  expect(upsert).toHaveBeenCalledWith([expect.objectContaining({ id: "n1", user_id: b, title: null, markdown_body: "Reading" })], expect.anything());
});

it("does not download an invalid, unavailable or oversized project snapshot", async () => {
  for (const data of [
    { ...snapshot, researchMilestones: undefined },
    { ...snapshot, researchMilestones: [{ ...pending, project_id: b }] },
    { ...snapshot, researchProjects: Array.from({ length: 5001 }, () => project) },
  ]) {
    rpc.mockResolvedValueOnce({ data, error: null });
    await expect(exportData(input)).rejects.toThrow();
  }
  rpc.mockResolvedValueOnce({ data: null, error: { code: "57014" } });
  await expect(exportData(input)).rejects.toThrow();
  expect(URL.createObjectURL).not.toHaveBeenCalled();
  expect(from).not.toHaveBeenCalled();
});

it("rejects malformed paired files before any writes or preflight attempts", async () => {
  for (const value of [
    { ...payload, metadata: { appName: "ResearchQuest" } },
    { ...payload, metadata: { ...payload.metadata, appName: [PROJECT_BACKUP_APP] } },
    { ...payload, metadata: { ...payload.metadata, version: "9.0" } },
    { ...payload, researchProjects: [project, { ...project, id: id.toUpperCase() }] },
    { ...payload, researchMilestones: [{ ...pending, project_id: b }] },
    { ...payload, researchMilestones: Array.from({ length: 5001 }, () => pending) },
  ]) {
    await expect(readBackupForPreview(backupFile(value))).rejects.toThrow();
    await expect(importData(backupFile(value), b)).resolves.toMatchObject({ success: false });
  }
  expect(from).not.toHaveBeenCalled();
  expect(rpc).not.toHaveBeenCalled();
});

it("does not import the Note when the project RPC is missing or the account changed", async () => {
  rpc.mockReturnValue({ setHeader });
  setHeader.mockResolvedValue({ data: null, error: { code: "PGRST202" } });
  await expect(importData(backupFile(payload), b)).resolves.toMatchObject({ success: false });
  getSession.mockResolvedValueOnce({ data: { session: { user: { id: a }, access_token: "other" } }, error: null });
  await expect(importData(backupFile(payload), b)).resolves.toMatchObject({ success: false });
  expect(rpc).toHaveBeenCalledTimes(1);
  expect(from).not.toHaveBeenCalled();
});

it("rejects a coerced legacy format marker in both preview and confirm, before writes", async () => {
  const { researchProjects: _projects, researchMilestones: _milestones, ...old } = snapshot;
  const malformed = backupFile({ ...old, metadata: { appName: ["ResearchQuest"], version: "1.0" } });
  await expect(readBackupForPreview(malformed)).rejects.toThrow("not a valid ResearchQuest backup");
  await expect(importData(malformed, b)).resolves.toMatchObject({ success: false });
  await expect(readBackupForPreview(backupFile({ ...old, metadata: { appName: "ResearchQuest", version: "1.0" } })))
    .resolves.toMatchObject({ metadata: { appName: "ResearchQuest" } });
  expect(rpc).not.toHaveBeenCalled();
  expect(from).not.toHaveBeenCalled();
});

it("does not send demo project records to a signed-in workspace", async () => {
  const owner = "demo-user-0001";
  const projectId = "research_projects-local-1";
  const file = backupFile({
    ...payload, user: { id: owner },
    researchProjects: [{ ...project, id: projectId, user_id: owner }],
    researchMilestones: [{ ...complete, id: "research_milestones-local-1", user_id: owner, project_id: projectId }],
  });
  await expect(readBackupForPreview(file)).resolves.toMatchObject({ user: { id: owner } });
  await expect(importData(file, b)).resolves.toMatchObject({
    success: false, error: "Demo Projects and Milestones can only be restored to a demo workspace.",
  });
  expect(rpc).not.toHaveBeenCalled();
  expect(from).not.toHaveBeenCalled();
});


it("reports the already committed pair when the workspace transaction rolls back", async () => {
  rpc.mockReturnValueOnce({ setHeader }).mockResolvedValueOnce({ data: null, error: { code: "23503" } });
  setHeader.mockResolvedValueOnce({ error: null, data: { projectsImported: 1, milestonesImported: 3, projectsSkipped: 0, milestonesSkipped: 0 } });
  const result = await importData(backupFile(payload), b);
  expect(result).toEqual({ success: false, error: "Already imported 4 records. The remaining restore was rolled back." });
  expect(from).not.toHaveBeenCalled();
});
