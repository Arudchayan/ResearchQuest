/**
 * Shared format checks for workspace backup files. The preview and the writer
 * both call `assertBackupFormat` so a file that previews cleanly cannot fail
 * on a row shape the writer then trusts.
 */

/** Backup versions this app can read, with the migration each one needs. */
export const BACKUP_COMPATIBILITY = {
  // The current format. Restored unchanged.
  "1.0": { migrate: (record: Record<string, unknown>) => record },
} as const;

export const SUPPORTED_BACKUP_VERSIONS = Object.keys(BACKUP_COMPATIBILITY);

const MAX_REPORTED_PROBLEMS = 5;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isText = (value: unknown): value is string => typeof value === "string";
const optionalText = (value: unknown): boolean => value === undefined || typeof value === "string";
const isNonEmptyText = (value: unknown): value is string => typeof value === "string" && value.length > 0;

type Rule = readonly [field: string, check: (value: unknown) => boolean, label: string];

const idRule: Rule = ["id", isNonEmptyText, "an ID"];

const COLLECTION_RULES: Record<string, readonly Rule[]> = {
  notes: [idRule, ["markdown_body", optionalText, "text"], ["title", (value) => value === null || optionalText(value), "text"]],
  papers: [idRule, ["title", isText, "a title"]],
  ideas: [idRule, ["title", isText, "a title"]],
  tasks: [idRule, ["title", isText, "a title"]],
  topics: [idRule, ["name", isText, "a name"]],
  topicNotes: [idRule, ["topic_id", isNonEmptyText, "a topic ID"], ["note_id", isNonEmptyText, "a note ID"]],
  topicPapers: [idRule, ["topic_id", isNonEmptyText, "a topic ID"], ["paper_id", isNonEmptyText, "a paper ID"]],
  topicIdeas: [idRule, ["topic_id", isNonEmptyText, "a topic ID"], ["idea_id", isNonEmptyText, "an idea ID"]],
};

/** Collections whose rows must be objects with unique IDs, in report order. */
const REQUIRED_COLLECTIONS = ["notes", "papers", "ideas", "tasks", "topics"] as const;
const OPTIONAL_COLLECTIONS = ["topicNotes", "topicPapers", "topicIdeas"] as const;

/** Returns a user-facing message when the declared version is not supported. */
export function backupVersionProblem(metadata: Record<string, unknown>): string | null {
  const version = metadata.version;
  if (version === undefined) return "This backup does not declare a version, so it cannot be restored safely.";
  if (!isText(version) || !Object.prototype.hasOwnProperty.call(BACKUP_COMPATIBILITY, version)) {
    return `This backup uses version ${isText(version) ? version : "(invalid)"}, which this app cannot restore. Supported versions: ${SUPPORTED_BACKUP_VERSIONS.join(", ")}.`;
  }
  return null;
}

/** Lists precise field paths for rows the writer could not safely read. */
export function findBackupRowProblems(record: Record<string, unknown>): string[] {
  const problems: string[] = [];
  for (const key of [...REQUIRED_COLLECTIONS, ...OPTIONAL_COLLECTIONS]) {
    const rows = record[key];
    if (!Array.isArray(rows)) continue;
    const seen = new Map<string, number>();
    rows.forEach((row, index) => {
      if (!isObject(row)) {
        problems.push(`${key}[${index}] is not a record`);
        return;
      }
      for (const [field, check, label] of COLLECTION_RULES[key]!) {
        if (!check(row[field])) problems.push(`${key}[${index}].${field} must be ${label}`);
      }
      // UUIDs compare case-insensitively in PostgreSQL.
      const id = isNonEmptyText(row.id) ? row.id.toLowerCase() : null;
      if (id === null) return;
      const first = seen.get(id);
      if (first === undefined) seen.set(id, index);
      else problems.push(`${key}[${index}] repeats the ID of ${key}[${first}]`);
    });
  }
  return problems;
}

/** Throws a readable error for an unsupported version or malformed rows. */
export function assertBackupFormat(record: Record<string, unknown>): void {
  const metadata = isObject(record.metadata) ? record.metadata : {};
  const versionProblem = backupVersionProblem(metadata);
  if (versionProblem) throw new Error(versionProblem);
  const problems = findBackupRowProblems(record);
  if (problems.length === 0) return;
  const shown = problems.slice(0, MAX_REPORTED_PROBLEMS).join("; ");
  const more = problems.length > MAX_REPORTED_PROBLEMS ? `; and ${problems.length - MAX_REPORTED_PROBLEMS} more` : "";
  throw new Error(`This backup has invalid records: ${shown}${more}. Nothing was imported.`);
}
