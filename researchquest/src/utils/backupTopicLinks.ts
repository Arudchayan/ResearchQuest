import { supabase } from "../lib/supabase";

type LinkRow = Record<string, unknown>;
type LinkInput = readonly unknown[];

export const TOPIC_LINK_KINDS = [
  { key: "topicNotes", table: "topic_notes", column: "note_id", parent: "notes" },
  { key: "topicPapers", table: "topic_papers", column: "paper_id", parent: "papers" },
  { key: "topicIdeas", table: "topic_ideas", column: "idea_id", parent: "ideas" },
] as const;

export interface TopicLinkPayload {
  topics: readonly unknown[];
  notes: readonly unknown[];
  papers: readonly unknown[];
  ideas: readonly unknown[];
  topicNotes?: LinkInput;
  topicPapers?: LinkInput;
  topicIdeas?: LinkInput;
}

export interface EligibleTopicLinks {
  topicNotes: LinkRow[];
  topicPapers: LinkRow[];
  topicIdeas: LinkRow[];
  /** Connections left out because an endpoint is neither imported nor already stored. */
  skipped: number;
}

const idSet = (rows: readonly unknown[]) =>
  new Set(rows.flatMap((row) => {
    const id = (row as { id?: unknown } | null)?.id;
    return typeof id === "string" ? [id] : [];
  }));
const idOf = (value: unknown) => (typeof value === "string" ? value : null);

async function existingIds(table: string, ids: string[], userId: string): Promise<Set<string>> {
  const found = new Set<string>();
  for (let start = 0; start < ids.length; start += 100) {
    const { data, error } = await supabase
      .from(table)
      .select("id")
      .eq("user_id", userId)
      .in("id", ids.slice(start, start + 100));
    if (error) throw error;
    for (const row of (data ?? []) as { id: string }[]) found.add(row.id);
  }
  return found;
}

/**
 * Keep a topic connection only when both records are being imported or already
 * exist for this account. Only endpoints missing from the payload are queried.
 */
export async function findEligibleTopicLinks(payload: TopicLinkPayload, userId: string): Promise<EligibleTopicLinks> {
  const known = {
    topics: idSet(payload.topics),
    notes: idSet(payload.notes),
    papers: idSet(payload.papers),
    ideas: idSet(payload.ideas),
  };
  const rowsFor = (key: (typeof TOPIC_LINK_KINDS)[number]["key"]): LinkRow[] => {
    const rows = payload[key];
    return Array.isArray(rows) ? (rows as LinkRow[]).slice() : [];
  };

  const missing: Record<"topics" | "notes" | "papers" | "ideas", Set<string>> = {
    topics: new Set(), notes: new Set(), papers: new Set(), ideas: new Set(),
  };
  for (const kind of TOPIC_LINK_KINDS) {
    for (const row of rowsFor(kind.key)) {
      const topic = idOf(row.topic_id);
      const child = idOf(row[kind.column]);
      if (topic && !known.topics.has(topic)) missing.topics.add(topic);
      if (child && !known[kind.parent].has(child)) missing[kind.parent].add(child);
    }
  }

  const stored = {} as Record<keyof typeof missing, Set<string>>;
  for (const table of Object.keys(missing) as (keyof typeof missing)[]) {
    stored[table] = missing[table].size ? await existingIds(table, [...missing[table]], userId) : new Set();
  }
  const has = (table: keyof typeof known, id: string | null) =>
    id !== null && (known[table].has(id) || stored[table].has(id));

  const result: EligibleTopicLinks = { topicNotes: [], topicPapers: [], topicIdeas: [], skipped: 0 };
  for (const kind of TOPIC_LINK_KINDS) {
    for (const row of rowsFor(kind.key)) {
      if (has("topics", idOf(row.topic_id)) && has(kind.parent, idOf(row[kind.column]))) result[kind.key].push(row);
      else result.skipped += 1;
    }
  }
  return result;
}
