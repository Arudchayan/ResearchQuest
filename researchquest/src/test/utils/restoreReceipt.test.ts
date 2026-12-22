import { beforeEach, expect, it, vi } from "vitest";
import { demoSupabase, resetDemoTablesToSeed } from "../../lib/demoSupabase";
import { DEMO_USER_ID } from "../../lib/demoData";
import { importBackup } from "../../utils/import";
import { buildRestoreReceipt } from "../../utils/restoreReceipt";
import type { BackupData } from "../../utils/backupHealth";

vi.mock("../../lib/supabase", async () => ({
  isDemoMode: true,
  supabase: (await import("../../lib/demoSupabase")).demoSupabase,
}));

beforeEach(resetDemoTablesToSeed);

it("tells notes, tasks and links apart without copying record content or account details", async () => {
  const at = "2026-01-01T00:00:00.000Z";
  const row = (id: string, more: object) => ({ id, user_id: "someone-else", created_at: at, updated_at: at, ...more });
  const backup: BackupData = {
    metadata: { appName: "ResearchQuest", version: "1.0", timestamp: at },
    user: { id: "someone-else", username: "private-name" },
    notes: [row("rc-note", { title: "Private title", markdown_body: "Private body", tags: [] })],
    tasks: [row("rc-task", { title: "Private task", completed: false, priority: "low" })],
    papers: [], ideas: [],
    topics: [row("rc-topic", { name: "Private topic", description: "" })],
    topicNotes: [
      row("rc-link", { topic_id: "rc-topic", note_id: "rc-note" }),
      row("rc-orphan", { topic_id: "rc-topic", note_id: "rc-absent" }),
    ],
  };
  const first = await importBackup(backup, DEMO_USER_ID);
  const second = await importBackup({ ...backup, tasks: [] }, DEMO_USER_ID);
  if (!first.success || !second.success) throw new Error("Restore failed");

  const receipt = buildRestoreReceipt(backup, first, at);
  expect(receipt.inBackup).toEqual({ notes: 1, tasks: 1, papers: 0, ideas: 0, topics: 1, topic_notes: 2 });
  expect(receipt.restored).toEqual({
    topics: { added: 1, alreadyPresent: 0 },
    notes: { added: 1, alreadyPresent: 0 },
    tasks: { added: 1, alreadyPresent: 0 },
    topic_notes: { added: 1, alreadyPresent: 0 },
  });
  expect(receipt).toMatchObject({ backupVersion: "1.0", missingRelatedRecord: { topic_notes: ["rc-orphan"] } });
  expect(buildRestoreReceipt(backup, second, at).restored).toMatchObject({ notes: { added: 0, alreadyPresent: 1 } });
  expect(JSON.stringify(receipt)).not.toMatch(/Private|private-name|someone-else/);
});
