// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { backupDigest, canonicalJson, checkBackupIntegrity } from "../../utils/backupIntegrity";
import { downloadBackup } from "../../utils/export";
import { readBackupForPreview } from "../../utils/backupHealth";

vi.mock("../../lib/supabase", () => ({ supabase: {} }));

beforeEach(() => {
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:backup");
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const note = { id: "n1", user_id: "u", title: "Note", markdown_body: "Résumé ✓", tags: [], archived_at: null, pinned: undefined,
  created_at: "2027-01-01T00:00:00Z", updated_at: "2027-01-01T00:00:00Z" };
const data = { user: null, notes: [note], papers: [], ideas: [], topics: [], tasks: [], topicNotes: [], topicPapers: [], topicIdeas: [] };

async function exported() {
  await downloadBackup(data);
  return (vi.mocked(URL.createObjectURL).mock.lastCall![0] as Blob).text();
}

it("hashes sorted-key, whitespace-free JSON of the file without its integrity entry", async () => {
  expect(canonicalJson({ b: [2, { d: null, c: "é\n" }], a: true, "10": 1, "9": 2 }))
    .toBe('{"10":1,"9":2,"a":true,"b":[2,{"c":"é\\n","d":null}]}');
  // SHA-256 of the UTF-8 bytes of {"metadata":{"appName":"ResearchQuest"},"notes":[]}
  const digest = await backupDigest({ notes: [], metadata: { appName: "ResearchQuest", integrity: { digest: "ignored" } } } as { metadata: object });
  const { createHash } = await import("node:crypto");
  expect(digest).toBe(createHash("sha256").update('{"metadata":{"appName":"ResearchQuest"},"notes":[]}', "utf8").digest("hex"));
});

it("adds only metadata, and accepts the file however it is formatted", async () => {
  const text = await exported();
  const file = JSON.parse(text);
  expect(Object.keys(file)).toEqual(["metadata", "user", "notes", "papers", "ideas", "topics", "tasks", "topicNotes", "topicPapers", "topicIdeas"]);
  expect(file.metadata.version).toBe("1.0");
  expect(file.metadata.integrity).toEqual({ algorithm: "SHA-256", digest: expect.stringMatching(/^[0-9a-f]{64}$/) });
  expect(await checkBackupIntegrity(file)).toBe("match");
  expect(await checkBackupIntegrity(JSON.parse(JSON.stringify(file)))).toBe("match");
  const asFile = new File([text], "backup.json");
  Object.defineProperty(asFile, "text", { value: async () => text });
  await expect(readBackupForPreview(asFile)).resolves.toMatchObject({ notes: [{ id: "n1" }] });
});

it("reports a changed note field or metadata, and cannot check files without a digest", async () => {
  const file = JSON.parse(await exported());
  expect(await checkBackupIntegrity({ ...file, notes: [{ ...file.notes[0], markdown_body: "Resume ✓" }] })).toBe("mismatch");
  expect(await checkBackupIntegrity({ ...file, metadata: { ...file.metadata, consistency: "verified" } })).toBe("mismatch");
  const { integrity, ...older } = file.metadata;
  expect(await checkBackupIntegrity({ ...file, metadata: older })).toBe("missing");
  expect(await checkBackupIntegrity({ ...file, metadata: { ...older, integrity: { ...integrity, algorithm: "SHA-999" } } })).toBe("unavailable");
});

it("still downloads a backup where Web Crypto is unavailable", async () => {
  vi.stubGlobal("crypto", {});
  const file = JSON.parse(await exported());
  expect(file.metadata).not.toHaveProperty("integrity");
  expect(file.notes).toHaveLength(1);
});
