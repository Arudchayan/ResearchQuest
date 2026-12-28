// @vitest-environment jsdom
// The published schema is a hand-written file. These tests fail when the
// exporter, the record types or the importer's checks move away from it.
import { readFileSync } from "node:fs";
import { Validator } from "@cfworker/json-schema";
import Ajv2020 from "ajv/dist/2020";
import ts from "typescript";
import { afterEach, describe, expect, it, vi } from "vitest";
import { assertBackupFormat, SUPPORTED_BACKUP_VERSIONS } from "../../utils/backupFormat";
import { readBackupForPreview } from "../../utils/backupHealth";
import { downloadBackup, type ExportData } from "../../utils/export";

vi.mock("../../lib/supabase", () => ({ isDemoMode: false, supabase: {} }));

type Json = Record<string, unknown>;
const read = (path: string) => readFileSync(path, "utf8");
const schema = JSON.parse(read("public/schemas/workspace-backup-1.0.schema.json"));
const fixture: Json = JSON.parse(read("public/schemas/workspace-backup-1.0.example.json"));

const ajv = new Ajv2020({ strict: false, validateFormats: false }).compile(schema);
const cfworker = new Validator(schema, "2020-12", false);
/** The paths each validator complains about; both must agree on validity. */
function errorPaths(value: unknown) {
  const first = ajv(value) ? [] : ajv.errors!.map((error) => error.instancePath);
  const result = cfworker.validate(value);
  const second = result.valid ? [] : result.errors.map((error) => error.instanceLocation.replace(/^#/, ""));
  expect(second.length === 0).toBe(first.length === 0);
  return [first, second];
}

const members = (file: string, name: string) => {
  const found: string[] = [];
  ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true).forEachChild((node) => {
    if (ts.isInterfaceDeclaration(node) && node.name.text === name) {
      for (const member of node.members) found.push((member.name as ts.Identifier).text);
    }
  });
  return found.sort();
};
const listed = (value: Json) => Object.keys(value).sort();
const clone = () => structuredClone(fixture) as Record<string, Json[]> & { metadata: Json };

afterEach(() => vi.restoreAllMocks());

describe("published workspace backup schema", () => {
  it("is accepted by two validators for the example and for what the exporter writes", async () => {
    expect(errorPaths(fixture)).toEqual([[], []]);
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:test");
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const data = clone() as unknown as ExportData;
    await downloadBackup(data, { verified: true });
    const written = JSON.parse(await (vi.mocked(URL.createObjectURL).mock.lastCall![0] as Blob).text());
    expect(errorPaths(written)).toEqual([[], []]);
    expect(written.metadata.integrity).toBeDefined();
  });

  it("rejects a wrong collection type at that collection's path", () => {
    const wrong = { ...fixture, notes: { id: "not-a-list" } };
    const [first, second] = errorPaths(wrong);
    expect(first).toContain("/notes");
    expect(second).toContain("/notes");
  });

  it("lists every field of the file and record types", () => {
    const exportTs = "src/utils/export.ts";
    const types = "src/types/database.ts";
    expect(listed(schema.properties)).toEqual(members(exportTs, "ExportData"));
    const metadata = /metadata: \{([\s\S]*?)\n {2}\};/.exec(read(exportTs))![1]!;
    expect(listed(schema.properties.metadata.properties))
      .toEqual([...metadata.matchAll(/^ {4}(\w+)\??:/gm)].map((match) => match[1]).sort());
    for (const [definition, file, name] of [
      ["note", types, "Note"], ["paper", types, "Paper"], ["idea", types, "Idea"], ["task", types, "Task"],
      ["topic", types, "Topic"], ["topicQuest", types, "TopicQuest"], ["researchGoal", types, "ResearchGoal"],
      ["topicNote", exportTs, "TopicNoteLink"], ["topicPaper", exportTs, "TopicPaperLink"], ["topicIdea", exportTs, "TopicIdeaLink"],
    ] as const) {
      // Sent with a stage change and never stored on the row.
      const expected = members(file, name).filter((field) => !["stage_change_reason", "evidence_change"].includes(field));
      expect({ [definition]: listed(schema.$defs[definition].properties) }).toEqual({ [definition]: expected });
    }
    expect(schema.properties.metadata.properties.version.enum).toEqual(SUPPORTED_BACKUP_VERSIONS);
  });

  it("requires no less than the restore preview does", async () => {
    const preview = (value: unknown) => {
      const json = JSON.stringify(value);
      return readBackupForPreview(Object.assign(new File([json], "b.json"), { text: async () => json }));
    };
    await expect(preview(fixture)).resolves.toBeDefined();
    for (const [key, rule] of Object.entries(schema.properties as Record<string, { items?: { $ref: string } }>)) {
      if (!rule.items || !fixture[key]) continue;
      for (const field of schema.$defs[rule.items.$ref.split("/").pop()!].required as string[]) {
        const broken = clone();
        delete broken[key]![0]![field];
        expect(errorPaths(broken)[0].length, `${key}.${field}`).toBeGreaterThan(0);
        // description and target_date may be null but not missing.
        await expect(preview(broken), `${key}.${field}`).rejects.toThrow();
      }
    }
    expect(() => assertBackupFormat(fixture)).not.toThrow();
  });
});
