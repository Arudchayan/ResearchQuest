import { DEMO_USER_ID } from "../lib/demoData";

// Older importers check appName, but ignore unknown fields and version bumps.
// This distinct marker makes a project-bearing file fail closed in those builds.
export const PROJECT_BACKUP_APP = "ResearchQuest Projects Backup";
export const PROJECT_BACKUP_VERSION = "1.0";
const PROJECT_RESTORE_ROWS = 5000;
const PROJECT_RESTORE_BYTES = 5 * 1024 * 1024;
type ProjectBackupRow = Record<string, unknown> & { id: string; user_id: string };
export type ResearchProjectBackupPair = {
  sourceOwner: string;
  researchProjects: ProjectBackupRow[];
  researchMilestones: (ProjectBackupRow & { project_id: string | null })[];
};

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown> : null;
}

function optionalStrings(row: Record<string, unknown>, keys: string[]) {
  return keys.every((key) => row[key] == null || typeof row[key] === "string");
}

function uuid(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const compact = value.toLowerCase().replace(/^\{(.+)\}$/, "$1").replace(/-/g, "");
  return /^[a-f0-9]{32}$/.test(compact)
    ? compact.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5") : null;
}

export function parseProjectBackupPair(
  value: Record<string, unknown>,
  sourceOwner: unknown,
): ResearchProjectBackupPair {
  const demo = sourceOwner === DEMO_USER_ID;
  const owner = demo ? DEMO_USER_ID : uuid(sourceOwner);
  const ownerOf = (value: unknown) => demo ? value : uuid(value);
  const idOf = (value: unknown, table: "research_projects" | "research_milestones") =>
    uuid(value) ?? (demo && typeof value === "string" && value.startsWith(`${table}-`)
      && /^[a-z0-9_-]{1,100}$/.test(value) ? value : null);
  const { researchProjects, researchMilestones } = value;
  if (!owner || !Array.isArray(researchProjects) || !Array.isArray(researchMilestones)) {
    throw new Error("The project backup must include both Projects and Milestones and a source account.");
  }
  const encoded = JSON.stringify([researchProjects, researchMilestones]);
  // jsonb text adds space after structural delimiters. Counting them inside
  // strings too slightly overestimates, so we refuse rather than import parts.
  if (researchProjects.length + researchMilestones.length > PROJECT_RESTORE_ROWS
    || new TextEncoder().encode(encoded).length + (encoded.match(/[:,]/g)?.length ?? 0) > PROJECT_RESTORE_BYTES) {
    throw new Error("Projects and milestones exceed the restore limit. Nothing was imported.");
  }
  const ids = new Set<string>();
  const projectRows: ProjectBackupRow[] = [];
  for (const item of researchProjects) {
    const row = record(item);
    const id = idOf(row?.id, "research_projects");
    if (!row || !id || ids.has(id) || ownerOf(row.user_id) !== owner || typeof row.name !== "string"
      || (demo && !optionalStrings(row, ["status", "description", "start_date", "target_date", "created_at", "updated_at"]))) {
      throw new Error("The backup contains an invalid, duplicate or mismatched project.");
    }
    ids.add(id);
    projectRows.push({ ...row, id, user_id: owner });
  }
  const milestoneIds = new Set<string>();
  const milestoneRows: ResearchProjectBackupPair["researchMilestones"] = [];
  for (const item of researchMilestones) {
    const row = record(item);
    const id = idOf(row?.id, "research_milestones");
    const parent = row?.project_id === null ? null : idOf(row?.project_id, "research_projects");
    if (!row || !id || milestoneIds.has(id) || ownerOf(row.user_id) !== owner || typeof row.title !== "string"
      || (row.project_id !== null && (!parent || !ids.has(parent)))
      || (demo && (!optionalStrings(row, ["description", "completed_at", "created_at"])
        || (row.completed != null && typeof row.completed !== "boolean")
        || (row.xp_reward != null && !Number.isSafeInteger(row.xp_reward))))) {
      throw new Error("The backup contains an invalid, duplicate or mismatched milestone or project link.");
    }
    milestoneIds.add(id);
    milestoneRows.push({ ...row, id, user_id: owner, project_id: parent });
  }
  return { sourceOwner: owner, researchProjects: projectRows, researchMilestones: milestoneRows };
}

export function readProjectBackupFile(value: Record<string, unknown>): ResearchProjectBackupPair | null {
  const metadata = record(value.metadata);
  if (metadata?.appName === PROJECT_BACKUP_APP) {
    if (metadata.version !== PROJECT_BACKUP_VERSION) throw new Error("This project backup version is not supported.");
    return parseProjectBackupPair(value, record(value.user)?.id);
  }
  if (value.researchProjects !== undefined || value.researchMilestones !== undefined) {
    throw new Error("This file adds project data without a supported project backup format.");
  }
  return null;
}
