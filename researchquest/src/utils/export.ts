import { accessLinksText, cleanAccessLinks } from "./paperFields";
import { parseProjectBackupPair, PROJECT_BACKUP_APP, PROJECT_BACKUP_VERSION, type ResearchProjectBackupPair } from "./projectBackup";
import { summarizeBackup } from "./backupHealth";
import { backupDigest } from "./backupIntegrity";
import { beginBackup, recordBackupDownload } from "../store/backupStore";
import { readCompleteBackupSnapshot, readBackupGoals, readOwnedRows, readUnverifiedWorkspaceBackup } from "./backupRows";
import { demo, DEMO_USER_ID } from "../lib/demo";
import { evidenceBySide, STANCE_LABEL, type Evidence } from "../lib/ideaEvidence";
import { taskSubtasks } from "./taskSubtasks";
import type { UserProfile, Note, Paper, Idea, Topic, Task, TopicQuest, ResearchGoal } from "../types/database";
import { displayAuthors } from "./authorName";
import { PAPER_WORK_TYPE_LABELS, normalizePaperWorkType } from "./paperWorkType";
import { isDemoMode } from "../lib/supabase";
import { logger } from "./logger";
import { deriveTitleFromMarkdown } from "./text";
import { formatDueDate } from "./time";

/** Rows from `topic_notes` (export/import backup). */
export interface TopicNoteLink {
  id: string;
  user_id: string;
  topic_id: string;
  note_id: string;
  created_at?: string;
  updated_at?: string;
}

/** Rows from `topic_papers` (export/import backup). */
export interface TopicPaperLink {
  id: string;
  user_id: string;
  topic_id: string;
  paper_id: string;
  created_at?: string;
  updated_at?: string;
}

/** Rows from `topic_ideas` (export/import backup). */
export interface TopicIdeaLink {
  id: string;
  user_id: string;
  topic_id: string;
  idea_id: string;
  created_at?: string;
  updated_at?: string;
}

export const MANIFEST_KEYS = ["notes", "papers", "ideas", "tasks", "topics", "researchGoals"] as const;
export type ManifestKey = (typeof MANIFEST_KEYS)[number];
export type BackupManifest = Record<ManifestKey, { included: boolean; count: number }>;

export interface ExportData {
  metadata: {
    version: string;
    timestamp: string;
    appName: string;
    consistency?: "verified" | "unverified";
    /** Accidental-corruption digest; see backupIntegrity. Older files have none. */
    integrity?: { algorithm: "SHA-256"; digest: string };
    /** Which collections the user chose to include, with their row counts. */
    manifest?: BackupManifest;
  };
  user: UserProfile | null;
  notes: Note[];
  papers: Paper[];
  ideas: Idea[];
  topics: Topic[];
  tasks: Task[];
  topicNotes: TopicNoteLink[];
  topicPapers: TopicPaperLink[];
  topicIdeas: TopicIdeaLink[];
  topicQuests?: TopicQuest[];
  researchGoals?: ResearchGoal[];
  researchProjects?: ResearchProjectBackupPair["researchProjects"];
  researchMilestones?: ResearchProjectBackupPair["researchMilestones"];
}

/**
 * Helper to download a file
 */
export function downloadFile(
  content: string | Blob,
  filename: string,
  contentType: string,
) {
  const blob = typeof content === "string" ? new Blob([content], { type: contentType }) : content;
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  // Revoke on a later tick so the browser has time to start the download.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export type ExportDataInput = Omit<
  ExportData,
  "metadata" | "topicNotes" | "topicPapers" | "topicIdeas" | "topicQuests" | "researchGoals" | "researchProjects" | "researchMilestones"
>;

/**
 * Every record type, read by the complete server reader. A copy without the
 * profile is not a full backup, so it is never marked verified and never
 * clears the reminder.
 */
async function exportSignedInWorkspace({ userId, profile, omitProfile, includeResearchGoals, manifestOptions, onStep }: {
  userId: string;
  profile: ExportData["user"];
  omitProfile: boolean;
  includeResearchGoals: boolean;
  manifestOptions: { included: Partial<Record<ManifestKey, boolean>> };
  onStep?: () => void;
}) {
  const withProfile = !omitProfile;
  const scoped = <T extends { user: ExportData["user"] }>(rows: T) => withProfile ? rows : { ...rows, user: null };
  const started = beginBackup(userId);
  // Project data can survive a UI rollback or be restored with editing off.
  // Only the inclusive atomic snapshot can verify a complete workspace copy.
  const snapshot = await readCompleteBackupSnapshot(userId, withProfile);
  if (!snapshot || (includeResearchGoals && snapshot.researchGoals === undefined)) {
    const rows = snapshot
      ?? (withProfile ? await readCompleteBackupSnapshot(userId) : null)
      // The reader checks the rows belong to this account; the stub is dropped by scoped().
      ?? await readUnverifiedWorkspaceBackup(userId, profile ?? { id: userId } as UserProfile);
    const goals = includeResearchGoals && rows.researchGoals === undefined ? await readBackupGoals(userId) : null;
    onStep?.();
    const health = await downloadBackup(scoped({ ...rows, ...(goals === null ? {} : { researchGoals: goals }) }), { requireRestorable: true, unverified: true, ...manifestOptions });
    return { unverified: true, health };
  }
  onStep?.();
  const health = await downloadBackup(scoped(snapshot), { requireRestorable: true, verified: withProfile, ...manifestOptions });
  if (withProfile) recordBackupDownload(userId, started);
  return { unverified: false, health };
}

/**
 * Builds a full backup JSON and triggers download, including topic junction rows.
 */
export const UNVERIFIED_BACKUP_NOTICE =
  "Backup download started. A full snapshot is unavailable, so this copy may be incomplete. Your reminder was not cleared.";

export async function exportData(input: ExportDataInput & { userId: string; completeWorkspace?: boolean; includeResearchGoals?: boolean; included?: Partial<Record<ManifestKey, boolean>>; omitProfile?: boolean; onStep?: () => void }) {
  // onStep fires once, when every read has finished and the file is next.
  const { userId, completeWorkspace, includeResearchGoals = false, included, omitProfile = false, onStep, ...entityPayload } = input;
  const manifestOptions = { included: { ...included, researchGoals: includeResearchGoals } };
  // completeWorkspace means every record type. omitProfile leaves the profile
  // out, and with it Projects and Milestones: the file format ties that pair to
  // the profile's account.
  if (completeWorkspace && userId !== DEMO_USER_ID) {
    return exportSignedInWorkspace({ userId, profile: entityPayload.user, omitProfile, includeResearchGoals, manifestOptions, onStep });
  }

  const failed: string[] = [];
  const links = <T extends { id: string; user_id: string }>(table: string) => readOwnedRows<T>(table, userId).catch((error: unknown) => {
    logger.error(`[RQ] ${table} export fetch failed`, error);
    failed.push(table);
    return [];
  });
  const [topicNotes, topicPapers, topicIdeas, quests, researchGoals] = await Promise.all([
    links<TopicNoteLink>("topic_notes"),
    links<TopicPaperLink>("topic_papers"),
    links<TopicIdeaLink>("topic_ideas"),
    input.topics.length ? readOwnedRows<TopicQuest>("topic_quests", userId) : null,
    includeResearchGoals ? readBackupGoals(userId) : null,
  ]);

  // An unreadable relationship table is not an empty one: stop before any
  // file is produced so Retry can export all three collections.
  if (failed.length > 0) {
    throw new Error(`Could not read your topic connections (${failed.join(", ")}). No backup was downloaded. Try again.`);
  }

  onStep?.();
  const topicIds = new Set(input.topics.map(({ id }) => id));
  const unverified = includeResearchGoals && researchGoals === null;
  const demoPair = completeWorkspace && !omitProfile && userId === DEMO_USER_ID && isDemoMode
    ? demo().readDemoProjectBackupPair() : null;
  const health = await downloadBackup({
    ...entityPayload,
    ...(demoPair ? { researchProjects: demoPair.researchProjects, researchMilestones: demoPair.researchMilestones } : {}),
    ...(researchGoals === null ? {} : { researchGoals }),
    topicNotes, topicPapers, topicIdeas,
    ...(quests === null ? {} : { topicQuests: quests.filter(({ topic_id }) => topicIds.has(topic_id)) }),
  }, { unverified, ...manifestOptions });
  return { unverified, health };
}

export function buildManifest(data: Omit<ExportData, "metadata">, included: Partial<Record<ManifestKey, boolean>> = {}): BackupManifest {
  return Object.fromEntries(MANIFEST_KEYS.map((key) => {
    const rows = data[key] ?? [];
    // An unselected collection is recorded as excluded, never as an empty one.
    const isIncluded = included[key] ?? (key !== "researchGoals" || data.researchGoals !== undefined);
    return [key, { included: isIncluded, count: isIncluded ? rows.length : 0 }];
  })) as BackupManifest;
}

export async function downloadBackup(data: Omit<ExportData, "metadata">, { requireRestorable = false, unverified = false, verified = false, included }: { requireRestorable?: boolean; unverified?: boolean; verified?: boolean; included?: Partial<Record<ManifestKey, boolean>> } = {}) {
  const projectPair = data.researchProjects === undefined && data.researchMilestones === undefined
    ? null : parseProjectBackupPair(data as unknown as Record<string, unknown>, data.user?.id);
  const exportPayload: ExportData = {
    metadata: {
      version: projectPair ? PROJECT_BACKUP_VERSION : "1.0",
      timestamp: new Date().toISOString(),
      appName: projectPair ? PROJECT_BACKUP_APP : "ResearchQuest",
      ...(unverified ? { consistency: "unverified" as const } : verified ? { consistency: "verified" as const } : {}),
      manifest: buildManifest(data, included),
    },
    user: data.user,
    notes: data.notes,
    papers: data.papers,
    ideas: data.ideas,
    topics: data.topics,
    tasks: data.tasks,
    topicNotes: data.topicNotes,
    topicPapers: data.topicPapers,
    topicIdeas: data.topicIdeas,
    ...(data.topicQuests === undefined ? {} : { topicQuests: data.topicQuests }),
    ...(data.researchGoals === undefined ? {} : { researchGoals: data.researchGoals }),
    ...(projectPair ? { researchProjects: projectPair.researchProjects, researchMilestones: projectPair.researchMilestones } : {}),
  };

  await addDigest(exportPayload);

  const jsonString = requireRestorable ? JSON.stringify(exportPayload) : JSON.stringify(exportPayload, null, 2);
  const dateStr = new Date().toISOString().split("T")[0];
  const filename = `researchquest_backup${projectPair ? "_projects" : ""}${unverified ? "_unverified" : ""}_${dateStr}.json`;

  const blob = new Blob([jsonString], { type: "application/json" });
  downloadFile(blob, filename, "application/json");
  return { ...summarizeBackup(exportPayload), totals: backupTotals(exportPayload) };
}

async function addDigest(payload: ExportData) {
  // Hash what will be read back: JSON drops undefined values and applies toJSON.
  const digest = await backupDigest(JSON.parse(JSON.stringify(payload)) as ExportData);
  if (digest) payload.metadata.integrity = { algorithm: "SHA-256", digest };
}

/** What is in a finished backup file, counted from the rows written to it. */
function backupTotals(data: ExportData) {
  return {
    records: MANIFEST_KEYS.reduce((sum, key) => sum + (data[key]?.length ?? 0), 0),
    connections: data.topicNotes.length + data.topicPapers.length + data.topicIdeas.length,
    quests: data.topicQuests?.length ?? 0,
    projects: data.researchProjects?.length ?? 0,
    milestones: data.researchMilestones?.length ?? 0,
  };
}

export function convertPapersToMarkdown(papers: Paper[]): string {
  if (papers.length === 0) return "";
  return papers
    .map((p) => {
      const title = p.title || "Untitled Paper";
      const date = new Date(p.created_at).toLocaleDateString();
      const status = p.status ? `\nStatus: ${p.status}` : "";
      const authors = p.authors?.length ? `\nAuthors: ${displayAuthors(p.authors)}` : "";
      const publicationDate = p.publication_date ? `\nPublication Date: ${p.publication_date}` : "";
      const type = p.work_type ? `\nType: ${PAPER_WORK_TYPE_LABELS[normalizePaperWorkType(p.work_type) ?? "other"]}` : "";
      const venue = p.venue ? `\nVenue: ${p.venue}` : "";
      const publisher = p.publisher ? `\nPublisher: ${p.publisher}` : "";
      const locators = [p.volume && `\nVolume: ${p.volume}`, p.issue && `\nIssue: ${p.issue}`, p.pages && `\nPages: ${p.pages}`].filter(Boolean).join("");
      const links = (cleanAccessLinks(p.access_links) ?? []).map((l) => `\n${l.label}: ${l.url}`).join("");
      const doi = p.doi ? `\nDOI: ${p.doi}` : "";
      const sourceUrl = p.source_url ? `\nSource URL: ${p.source_url}` : "";

      // A missing abstract is stated in the metadata block and leaves the body
      // empty, so it can never be mistaken for abstract text that happens to
      // read like a placeholder.
      const abstractMissing = p.abstract ? "" : `\nAbstract: ${ABSTRACT_UNAVAILABLE}`;
      const body = p.abstract ? `\n\n${p.abstract}` : "";

      return `# ${title}\n*Added: ${date}*${status}${authors}${publicationDate}${type}${venue}${publisher}${locators}${doi}${sourceUrl}${links}${abstractMissing}${body}`;
    })
    .join("\n\n---\n\n");
}

function toJSON(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

function toCSV(headers: string[], rows: (string | null | undefined)[][]): string {
  return [headers.join(","), ...rows.map((r) => r.map(escapeCSV).join(","))].join("\n");
}

/** Marker used by Markdown and CSV exports for a record with no abstract. */
export const ABSTRACT_UNAVAILABLE = "not available";

export function convertPapersToJSON(papers: Paper[]): string {
  // An absent abstract is an explicit null, not a missing key or filler text.
  return toJSON(papers.map((p) => ({ ...p, abstract: p.abstract || null })));
}

export function convertPapersToCSV(papers: Paper[]): string {
  if (papers.length === 0) return "";
  const headers = [
    "Title",
    "Authors",
    "Publication Year",
    "DOI",
    "Source URL",
    "Abstract",
    "Created At",
    "Venue",
    "Publisher",
    "Type",
    "Volume",
    "Issue",
    "Pages",
    "Citation Key",
    "Access Links",
    "Abstract Status",
  ];

  const rows = papers.map((p) => {
    let year = "";
    if (p.publication_date) {
      const match = p.publication_date.match(/\d{4}/);
      if (match) year = match[0];
    }

    return [
      p.title,
      p.authors?.join("; "),
      year,
      p.doi,
      p.source_url,
      p.abstract,
      p.created_at,
      p.venue,
      p.publisher,
      p.work_type,
      p.volume,
      p.issue,
      p.pages,
      p.citation_key,
      accessLinksText(p.access_links),
      p.abstract ? "available" : ABSTRACT_UNAVAILABLE,
    ];
  });

  return toCSV(headers, rows);
}

export function convertNotesToJSON(notes: Note[]): string {
  return toJSON(notes);
}

export function convertNotesToCSV(notes: Note[]): string {
  if (notes.length === 0) return "";
  const headers = [
    "Title",
    "Markdown Body",
    "Tags",
    "Created At",
    "Updated At",
  ];

  const rows = notes.map((n) => {
    return [
      n.title,
      n.markdown_body,
      n.tags.join("; "),
      n.created_at,
      n.updated_at,
    ];
  });

  return toCSV(headers, rows);
}

export function convertNotesToMarkdown(notes: Note[]): string {
  if (notes.length === 0) return "";
  return notes
    .map((n) => {
      const title = n.title || deriveTitleFromMarkdown(n.markdown_body) || "Untitled Note";
      const date = new Date(n.created_at).toLocaleDateString();
      const tags = n.tags.length > 0 ? `\nTags: ${n.tags.join(", ")}` : "";

      return `# ${title}\n*Created: ${date}*${tags}\n\n${n.markdown_body}`;
    })
    .join("\n\n---\n\n");
}

export function convertIdeasToJSON(ideas: Idea[]): string {
  return toJSON(ideas);
}

/** What a paper or note is called in a file, which cannot link to it. */
export type SourceName = (source: Pick<Evidence, "kind" | "id">) => string;
const sourceId: SourceName = ({ kind, id }) => `${kind} ${id}`;

/** One line per source: "Attention Is All You Need (Vaswani 2017), p. 4: “…” The reason." */
function evidenceLine(evidence: Evidence, nameOf: SourceName): string {
  const { locator, quote, rationale } = evidence;
  const said = [quote && `“${quote}”`, rationale].filter(Boolean).join(" ").replace(/\s*\n\s*/g, " ");
  return `${nameOf(evidence)}${locator ? `, ${locator}` : ""}${said ? `: ${said}` : ""}`;
}

export function convertIdeasToCSV(ideas: Idea[], nameOf: SourceName = sourceId): string {
  if (ideas.length === 0) return "";
  const headers = [
    "Title",
    "Description",
    "Stage",
    "Success Criterion",
    "Falsification Criterion",
    "Next Review Date",
    STANCE_LABEL.supports,
    STANCE_LABEL.challenges,
    STANCE_LABEL.unjudged,
    "Archived At",
    "Created At",
    "Updated At",
  ];

  const rows = ideas.map((i) => {
    const { supports, challenges, unjudged } = evidenceBySide(i);
    const cell = (side: Evidence[]) => side.map((evidence) => evidenceLine(evidence, nameOf)).join("\n");
    return [
      i.title,
      i.description,
      i.stage,
      i.success_criteria,
      i.falsification_criteria,
      i.next_review_date,
      cell(supports),
      cell(challenges),
      cell(unjudged),
      i.archived_at,
      i.created_at,
      i.updated_at,
    ];
  });

  return toCSV(headers, rows);
}

export function convertIdeasToMarkdown(ideas: Idea[], nameOf: SourceName = sourceId): string {
  if (ideas.length === 0) return "";
  return ideas
    .map((i) => {
      const title = i.title || "Untitled Idea";
      const date = new Date(i.created_at).toLocaleDateString();
      const stage = i.stage ? `\nStage: ${i.stage}` : "";
      const criteria = [
        i.success_criteria ? `## Success criterion\n\n${i.success_criteria}` : "",
        i.falsification_criteria
          ? `## Falsification criterion\n\n${i.falsification_criteria}`
          : "",
      ].filter(Boolean);
      for (const [stance, side] of Object.entries(evidenceBySide(i))) {
        if (side.length === 0) continue;
        criteria.push(`## ${STANCE_LABEL[stance as keyof typeof STANCE_LABEL]}\n\n${side.map((evidence) => `- ${evidenceLine(evidence, nameOf)}`).join("\n")}`);
      }
      const criteriaBlock = criteria.length > 0 ? `\n\n${criteria.join("\n\n")}` : "";

      return `# ${title}\n*Created: ${date}*${stage}\n\n${i.description || "No description provided."}${criteriaBlock}`;
    })
    .join("\n\n---\n\n");
}

export function convertTasksToJSON(tasks: Task[]): string {
  return toJSON(tasks);
}

export function convertTasksToCSV(tasks: Task[]): string {
  if (tasks.length === 0) return "";
  const headers = [
    "Title",
    "Description",
    "Status",
    "Priority",
    "Category",
    "Due Date",
    "Created At",
    "Subtasks",
  ];

  const rows = tasks.map((t) => {
    return [
      t.title,
      t.description,
      t.completed ? "Completed" : "Pending",
      t.priority,
      t.category,
      t.due_date,
      t.created_at,
      JSON.stringify(taskSubtasks(t)),
    ];
  });

  return toCSV(headers, rows);
}

export function convertTasksToMarkdown(tasks: Task[]): string {
  if (tasks.length === 0) return "";
  return tasks
    .map((t) => {
      const title = t.title || "Untitled Task";
      const date = new Date(t.created_at).toLocaleDateString();
      const status = t.completed ? "Completed" : "Pending";
      const priority = t.priority ? `\nPriority: ${t.priority}` : "";
      const category = t.category ? `\nCategory: ${t.category}` : "";
      const dueDate = t.due_date ? `\nDue Date: ${formatDueDate(t.due_date)}` : "";

      const checklist = taskSubtasks(t).map(item => `- [${item.done ? "x" : " "}] ${item.title}`).join("\n");

      return `## ${status === "Completed" ? "[x]" : "[ ]"} ${title}\n*Created: ${date}*\nStatus: ${status}${priority}${category}${dueDate}\n\n${t.description || "No description provided."}${checklist ? `\n\n${checklist}` : ""}`;
    })
    .join("\n\n---\n\n");
}

export function convertTopicsToJSON(topics: Topic[] | (Topic & { note_count: number; paper_count: number; idea_count: number })[]): string {
  return toJSON(topics);
}

export function convertTopicsToCSV(topics: Topic[] | (Topic & { note_count: number; paper_count: number; idea_count: number })[]): string {
  if (topics.length === 0) return "";
  const headers = [
    "Name",
    "Description",
    "Notes Count",
    "Papers Count",
    "Ideas Count",
    "Created At",
    "Updated At",
  ];

  const rows = topics.map((t) => {
    return [
      t.name,
      t.description,
      ("note_count" in t ? t.note_count : 0).toString(),
      ("paper_count" in t ? t.paper_count : 0).toString(),
      ("idea_count" in t ? t.idea_count : 0).toString(),
      t.created_at,
      t.updated_at,
    ];
  });

  return toCSV(headers, rows);
}

export function convertTopicsToMarkdown(topics: Topic[] | (Topic & { note_count: number; paper_count: number; idea_count: number })[]): string {
  if (topics.length === 0) return "";
  return topics
    .map((t) => {
      const name = t.name || "Untitled Topic";
      const date = new Date(t.created_at).toLocaleDateString();
      const notesCount = "note_count" in t ? t.note_count : 0;
      const papersCount = "paper_count" in t ? t.paper_count : 0;
      const ideasCount = "idea_count" in t ? t.idea_count : 0;
      const stats = `\nNotes: ${notesCount} | Papers: ${papersCount} | Ideas: ${ideasCount}`;

      return `# ${name}\n*Created: ${date}*${stats}\n\n${t.description || "No description provided."}`;
    })
    .join("\n\n---\n\n");
}

function escapeCSV(str?: string | null): string {
  if (!str) return "";

  let result = str;

  // Prevent CSV Injection (Formula Injection) and DDE Injection
  // If the field starts with =, +, -, @, Tab (0x09), or CR (0x0D), it could be executed as a formula or command in Excel.
  // Prepending a single quote forces it to be treated as text.
  // Check for injection characters, including those preceded by whitespace or quotes.
  if (/^[\s"]*[=+\-@\t\r]/.test(result)) {
    result = "'" + result;
  }

  // if string contains comma, newline, or double quote, wrap in double quotes
  if (result.includes(",") || result.includes("\n") || result.includes('"')) {
    // escape double quotes by doubling them
    return `"${result.replace(/"/g, '""')}"`;
  }
  return result;
}
