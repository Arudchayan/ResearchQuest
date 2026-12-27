export type ReadingStatus = "To Read" | "Reading" | "Read";
export type IdeaStage = "Seed" | "Developing" | "Supported" | "Mature";
export type EntityType = "note" | "idea" | "paper" | "topic";
export type ThemePreference = "light" | "dark" | "auto";
export type FeedItemType = "paper" | "job" | "news" | "custom";
export type FeedItemStatus = "new" | "triaged" | "archived" | "promoted";
export type FeedPromoteTarget = "paper" | "task" | "note";
export type JsonRecord = Record<string, unknown>;

export interface ActiveBoost {
  type: string;
  label?: string;
  multiplier?: number;
  expires_at: string;
}

export interface Topic {
  id: string;
  user_id: string;
  name: string;
  description?: string;
  /** NULL until classified (reads as Research); absent before the column exists. */
  kind?: "research" | "area" | "subject" | null;
  created_at: string;
  updated_at: string;
}

export interface TopicWithCounts extends Topic {
  note_count: number;
  paper_count: number;
  idea_count: number;
}

export type TopicEntityType = "note" | "paper" | "idea";

/** Topic-local reading role stored on the topic_papers junction row. */
export type TopicPaperRole =
  | "starting_point"
  | "supporting_evidence"
  | "competing_evidence";

export type ResearchGoalSource = "manual" | "papers_added" | "notes_created" | "focus_minutes";
export type ResearchGoalStatus = "active" | "completed" | "archived";

export interface ResearchGoal {
  id: string;
  user_id: string;
  title: string;
  description: string | null;
  target_date: string | null;
  target_value: number;
  progress: number;
  progress_source: ResearchGoalSource;
  status: ResearchGoalStatus;
  created_at: string;
  updated_at: string;
}

export interface TopicQuest {
  id: string;
  user_id: string;
  topic_id: string;
  objective: string;
  target_count: number;
  progress_count: number;
  due_date?: string;
  status: "active" | "completed" | "expired";
  created_at: string;
  updated_at: string;
}

export interface TopicQuestWithTopic extends TopicQuest {
  topic?: Pick<Topic, "id" | "name" | "updated_at">;
}

export interface Paper {
  id: string;
  user_id: string;
  title: string;
  authors: string[];
  doi?: string | null;
  source_url?: string | null;
  status: ReadingStatus;
  topic_ids?: string[];
  abstract?: string | null;
  publication_date?: string;
  /** Journal, proceedings or other container the work appeared in. */
  venue?: string | null;
  publisher?: string | null;
  /** Supported work type (see `utils/paperWorkType`); absent on older records. */
  work_type?: string | null;
  volume?: string | null;
  issue?: string | null;
  pages?: string | null;
  /** The key the work had in the file it was imported from. */
  citation_key?: string | null;
  /** A page ("14 of 32") or a percentage ("45%"); independent of status. */
  reading_position?: string | null;
  /** How the record was captured (see `utils/paperFields`); never edited. */
  captured_from?: string | null;
  /** Further labelled web links beside the DOI and source. */
  access_links?: AccessLink[] | null;
  created_at: string;
  updated_at: string;
}

export interface AccessLink {
  label: string;
  url: string;
}

export type PaperDraft = Pick<Paper, "title" | "authors"> &
  Partial<
    Pick<
      Paper,
      "doi" | "source_url" | "status" | "topic_ids" | "abstract" | "publication_date" | "venue" | "publisher" | "work_type"
      | "volume" | "issue" | "pages" | "citation_key" | "reading_position" | "captured_from" | "access_links"
    >
  >;

export interface Note {
  id: string;
  user_id: string;
  title?: string;
  markdown_body: string;
  tags: string[];
  linked_entity_ids?: string[];
  /** When the note was archived; absent or null while it is active. */
  archived_at?: string | null;
  created_at: string;
  updated_at: string;
}

export type IdeaEvidenceStance = "supports" | "challenges";

/** What an idea can cite as evidence. */
export type SourceKind = "note" | "paper";

/** Why one linked note or paper bears on an idea. No stance = not yet judged. */
export interface IdeaEvidenceAnnotation {
  stance?: IdeaEvidenceStance | undefined;
  /** The reason, in the user's words. */
  rationale?: string | undefined;
  /** The place in the source as the user wrote it: "p. 4", "section 3". */
  locator?: string | undefined;
  /** A passage quoted from the source. */
  quote?: string | undefined;
}

/** One recorded stage transition (oldest first in `Idea.stage_history`). */
export interface IdeaStageEvent {
  from: IdeaStage;
  to: IdeaStage;
  at: string;
  reason?: string;
}

/**
 * One change to an idea's evidence. It is sent as a change, not as the whole
 * result, so a stale or incomplete copy cannot undo other evidence.
 */
export type IdeaEvidenceChange =
  | { kind: SourceKind; link: string[] }
  /** Link one source and record what it shows, in place of any earlier judgement. */
  | { kind: SourceKind; use: string; annotation: IdeaEvidenceAnnotation }
  | { unlink: string }
  /** Judge a source that must still be linked. */
  | { annotate: string; annotation: IdeaEvidenceAnnotation };

export interface Idea {
  id: string;
  user_id: string;
  title: string;
  description?: string;
  stage: IdeaStage;
  linked_note_ids?: string[];
  linked_paper_ids?: string[];
  // Optional research details (supabase/tables/ideas.sql). Absent on rows
  // cached before they existed; nullable columns persist cleared fields as null.
  success_criteria?: string | null;
  falsification_criteria?: string | null;
  /** What is recorded about each linked note or paper, by its id. */
  evidence_annotations?: Record<string, IdeaEvidenceAnnotation> | null;
  stage_history?: IdeaStageEvent[] | null;
  /** Local calendar date (YYYY-MM-DD) the idea should next be reviewed. */
  next_review_date?: string | null;
  /** Set while the idea is archived; its stage is left untouched. */
  archived_at?: string | null;
  /** Optional 1-5 prioritization ratings (see ideaPriorityScore). */
  priority_impact?: number | null;
  priority_effort?: number | null;
  priority_confidence?: number | null;
  /** Position in the pinned shortlist (0 = first); null when not pinned. */
  pin_order?: number | null;
  /** Write-only reason stored with a stage change; never persisted on the row. */
  stage_change_reason?: string;
  /** Write-only change to the linked evidence, applied to the stored row or to a new idea. */
  evidence_change?: IdeaEvidenceChange;
  created_at: string;
  updated_at: string;
}

export interface TaskSubtask {
  id: string;
  title: string;
  done: boolean;
}

export interface Task {
  id: string;
  user_id: string;
  title: string;
  /** Missing on pre-checklist cached rows and backups. */
  subtasks?: TaskSubtask[];
  // Nullable columns (see supabase/tables/tasks.sql): cleared fields persist as null.
  description?: string | null;
  priority: "high" | "medium" | "low";
  due_date?: string | null;
  completed: boolean;
  category?: string | null;
  project_id?: string | null;
  source_idea_id?: string | null;
  created_at: string;
  updated_at: string;
}

export interface FeedSource {
  id: string;
  user_id: string;
  name: string;
  kind: string;
  config: JsonRecord;
  enabled: boolean;
  created_at: string;
  updated_at: string;
}

export type FeedDismissReason = "outside_scope" | "already_considered" | "insufficient_detail" | "other";

export interface FeedItem {
  id: string;
  user_id: string;
  source_id?: string | null;
  type: FeedItemType;
  title: string;
  summary?: string | null;
  url?: string | null;
  payload: JsonRecord;
  status: FeedItemStatus;
  external_id?: string | null;
  published_at?: string | null;
  created_at: string;
  updated_at: string;
  /** The owner's own triage record; absent on databases that predate it. */
  triage_note?: string | null;
  dismiss_reason?: FeedDismissReason | null;
  pinned_at?: string | null;
  /** Local day (yyyy-mm-dd) the lead returns to the inbox. */
  snoozed_until?: string | null;
}

export interface DailyLog {
  id: string;
  user_id: string;
  date: string;
  summary?: string;
  xp_earned: number;
  streak_count: number;
  created_at: string;
}

export interface Link {
  id: string;
  user_id: string;
  source_id: string;
  source_type: EntityType;
  target_id: string;
  target_type: EntityType;
  context?: string;
  created_at: string;
}

export interface UserProfile {
  id: string;
  username?: string;
  total_xp: number;
  current_level: number;
  current_streak: number;
  longest_streak: number;
  last_activity_date?: string;
  streak_freeze_tokens: number;
  active_boost?: ActiveBoost | null;
  rest_days: number;
  auto_create_reading_tasks?: boolean;
  theme_preference: ThemePreference;
  notes_count?: number;
  papers_count?: number;
  tasks_completed_count?: number;
  papers_with_insights_count?: number;
  created_at: string;
  updated_at: string;
}

export interface CrossrefPaper {
  doi: string;
  title: string;
  authors: string[];
  abstract: string;
  publicationDate: number | null;
  /** Date exactly as supplied: "YYYY", "YYYY-MM" or "YYYY-MM-DD". */
  publicationDateText?: string | undefined;
  sourceUrl: string;
  containerTitle: string;
  publisher: string;
  type: string;
  volume?: string;
  issue?: string;
  /** A page range or an article number. */
  pages?: string;
  notices?: PaperNotice[];
  /** Set when the record was read from DataCite rather than Crossref. */
  registry?: "datacite";
}

/** A retraction or correction the registry reports; not stored on the paper. */
export interface PaperNotice {
  type: "retraction" | "partial-retraction" | "expression-of-concern" | "correction";
  /** "other-work" means the looked-up record is itself the notice. */
  about: "this-work" | "other-work";
  /** The notice's DOI, or for "other-work" the DOI it is about. */
  doi: string;
  date?: string;
}

export interface Achievement {
  id: string;
  user_id: string;
  achievement_type: string;
  title: string;
  description: string;
  xp_awarded: number;
  earned_at: string;
}
