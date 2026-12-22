import { isDemoMode, supabase } from "./supabase";
import { reloadDemoTablesFromStorage } from "./demoSupabase";

export type ResearchProject = {
  id: string;
  user_id: string;
  name: string;
  description?: string | null;
  status: string | null;
  start_date: string | null;
  target_date: string | null;
};
export type ProjectMilestone = {
  id: string;
  user_id: string;
  project_id: string;
  title: string;
  completed: boolean | null;
  description?: string | null;
  xp_reward?: number | null;
  completed_at?: string | null;
  created_at?: string | null;
};
/** Everything needed to put a deleted project and its milestones back. */
export type DeletedResearchProject = {
  project: ResearchProject & Record<string, unknown>;
  milestones: ProjectMilestone[];
};

export const PROJECT_COLUMNS = "id,user_id,name,description,status,start_date,target_date,created_at,updated_at";
// xp_reward is kept only so an undo restores the stored row unchanged. The
// client never awards milestone XP.
export const MILESTONE_COLUMNS = "id,user_id,project_id,title,description,completed,xp_reward,completed_at,created_at";
const NAME_LIMIT = 160;
const TITLE_LIMIT = 200;
const UNDO_MILESTONE_LIMIT = 500;
const PROJECT_LIMIT = 20;
const MILESTONE_LIMIT = 50;

export async function readResearchProjects(owner: string) {
  const { data, error } = await supabase.from("research_projects")
    .select("id,user_id,name,description,status,start_date,target_date").eq("user_id", owner)
    .order("name").order("id").limit(PROJECT_LIMIT + 1);
  if (error) throw error;
  const rows = ((data ?? []) as ResearchProject[]).filter((row) => row.user_id === owner);
  return { rows: rows.slice(0, PROJECT_LIMIT), more: rows.length > PROJECT_LIMIT };
}

export async function readProjectMilestones(owner: string, project: string) {
  const { data, error } = await supabase.from("research_milestones")
    .select(MILESTONE_COLUMNS).eq("user_id", owner).eq("project_id", project)
    .order("created_at").order("id").limit(MILESTONE_LIMIT + 1);
  if (error) throw error;
  const rows = ((data ?? []) as ProjectMilestone[]).filter((row) => row.user_id === owner && row.project_id === project);
  return { rows: rows.slice(0, MILESTONE_LIMIT), more: rows.length > MILESTONE_LIMIT };
}

// Signed-in editing stays behind a build flag until a hosted rollout is
// verified; the local demo workspace can always edit its own sample rows.
export function canEditResearchProjects() {
  return isDemoMode || import.meta.env.VITE_ENABLE_RESEARCH_PROJECT_EDITING === "true";
}

function requireEditing(owner: string) {
  if (!canEditResearchProjects() || !owner) throw new Error("Project editing isn’t available in this workspace.");
}

export async function renameResearchProject(owner: string, project: ResearchProject, draft: string) {
  const name = draft.trim();
  requireEditing(owner);
  if (project.user_id !== owner) throw new Error("Project editing isn’t available in this workspace.");
  if (!name || name.length > NAME_LIMIT) throw new Error("Enter a project name of 1 to 160 characters.");
  if (name === project.name) return;
  const { data, error } = await supabase.from("research_projects").update({ name })
    .eq("id", project.id).eq("user_id", owner).eq("name", project.name)
    .select("id").maybeSingle();
  if (error) throw new Error("Could not save the project name. Try again.");
  if (data?.id !== project.id) {
    throw new Error("The project changed or is no longer available. Reload before trying again.");
  }
}

export const projectStatusLabels = {
  active: "Active", completed: "Completed", archived: "Archived",
} as const;

export function isProjectStatus(value: unknown): value is keyof typeof projectStatusLabels {
  return value === "active" || value === "completed" || value === "archived";
}

async function updateDemoProjectText(owner: string, project: ResearchProject, field: "status" | "description", next: string | null) {
  if (!isDemoMode || !owner || project.user_id !== owner) throw new Error("Project editing isn’t available in this workspace.");
  const previous = project[field] ?? null;
  if (next === previous) return;
  const query = supabase.from("research_projects").update({ [field]: next })
    .eq("id", project.id).eq("user_id", owner);
  const { data, error } = await (previous === null
    ? query.is(field, null) : query.eq(field, previous)).select("id").maybeSingle();
  if (error) throw new Error(`Could not save the project ${field === "status" ? "status" : "brief"}. Try again.`);
  if (data?.id !== project.id) {
    throw new Error("The project changed or is no longer available. Reload before trying again.");
  }
}

export async function setDemoProjectStatus(owner: string, project: ResearchProject, next: string) {
  if (!isProjectStatus(next)) throw new Error("Choose a project status.");
  await updateDemoProjectText(owner, project, "status", next);
}

export const PROJECT_BRIEF_LIMIT = 1000;

export async function setDemoProjectBrief(owner: string, project: ResearchProject, draft: string) {
  const description = draft.trim();
  if (description.length > PROJECT_BRIEF_LIMIT) throw new Error("Keep the project brief to 1,000 characters or fewer.");
  await updateDemoProjectText(owner, project, "description", description || null);
  return description;
}

export type ProjectDates = Pick<ResearchProject, "start_date" | "target_date">;

function validProjectDate(value: string | null): boolean {
  if (value === null) return true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

export async function setDemoProjectDates(owner: string, project: ResearchProject, dates: ProjectDates) {
  if (!isDemoMode || !owner || project.user_id !== owner) throw new Error("Project editing isn’t available in this workspace.");
  const { start_date: start, target_date: target } = dates;
  if (!validProjectDate(start) || !validProjectDate(target)) throw new Error("Enter valid project dates.");
  if (start && target && target < start) throw new Error("Target date can’t be before the start date.");
  const patch: Partial<ProjectDates> = {};
  if (start !== (project.start_date ?? null)) patch.start_date = start;
  if (target !== (project.target_date ?? null)) patch.target_date = target;
  if (Object.keys(patch).length === 0) return;
  let query = supabase.from("research_projects").update(patch)
    .eq("id", project.id).eq("user_id", owner);
  for (const field of ["start_date", "target_date"] as const) {
    const previous = project[field];
    query = previous == null ? query.is(field, null) : query.eq(field, previous);
  }
  const { data, error } = await query.select("id").maybeSingle();
  if (error) throw new Error("Could not save the project dates. Try again.");
  if (data?.id !== project.id) throw new Error("The project changed or is no longer available. Reload before trying again.");
}

export async function createResearchProject(owner: string, draft: string) {
  const name = draft.trim();
  requireEditing(owner);
  if (!name || name.length > NAME_LIMIT) throw new Error("Enter a project name of 1 to 160 characters.");
  const { data, error } = await supabase.from("research_projects").insert({ user_id: owner, name })
    .select("id,user_id,name,description,status,start_date,target_date").single();
  if (error || !data) throw new Error("Could not add the project. Try again.");
  return data as ResearchProject;
}

/**
 * Delete a project. The database removes its milestones with it
 * (research_milestones_project_owner_fkey ON DELETE CASCADE), so read them
 * first and return everything an undo needs.
 */
export async function deleteResearchProject(owner: string, project: ResearchProject): Promise<DeletedResearchProject> {
  requireEditing(owner);
  if (project.user_id !== owner) throw new Error("Project editing isn’t available in this workspace.");
  if (isDemoMode) reloadDemoTablesFromStorage();
  const milestones = await supabase.from("research_milestones").select(MILESTONE_COLUMNS)
    .eq("user_id", owner).eq("project_id", project.id).order("created_at").order("id")
    .limit(UNDO_MILESTONE_LIMIT + 1);
  if (milestones.error) throw new Error("Could not delete the project. Try again.");
  const kept = (milestones.data ?? []) as ProjectMilestone[];
  if (kept.length > UNDO_MILESTONE_LIMIT) throw new Error("This project has too many milestones to delete here.");
  const { data, error } = await supabase.from("research_projects").delete()
    .eq("id", project.id).eq("user_id", owner).select(PROJECT_COLUMNS).maybeSingle();
  if (error) throw new Error("Could not delete the project. Try again.");
  if ((data as { id?: string } | null)?.id !== project.id) {
    throw new Error("The project changed or is no longer available. Reload before trying again.");
  }
  return { project: data as DeletedResearchProject["project"], milestones: kept.filter((row) => row.user_id === owner) };
}

function sameRestoreRow<T>(stored: T, snapshot: T, columns: string) {
  return (columns.split(",") as Array<keyof T>).every((key) => (stored[key] ?? null) === (snapshot[key] ?? null));
}

export async function restoreResearchProject(owner: string, { project, milestones }: DeletedResearchProject) {
  requireEditing(owner);
  const expected = new Map(milestones.map((row) => [row.id, row]));
  if (project.user_id !== owner || expected.size !== milestones.length || milestones.some((row) =>
    row.user_id !== owner || row.project_id !== project.id)) {
    throw new Error("Project editing isn’t available in this workspace.");
  }
  if (isDemoMode) reloadDemoTablesFromStorage();
  const options = { onConflict: "id", ignoreDuplicates: true };
  const parent = supabase.from("research_projects");
  // Read back even after a rejected acknowledgement: the insert may have committed.
  await parent.upsert(project, options).then(undefined, () => undefined);
  const { data, error } = await supabase.from("research_projects").select(PROJECT_COLUMNS)
    .eq("id", project.id).eq("user_id", owner).maybeSingle();
  // Client storage regenerates updated_at on insertion; compare the content.
  if (error || !data || !sameRestoreRow<DeletedResearchProject["project"]>(data, project, PROJECT_COLUMNS.replace(",updated_at", ""))) {
    throw new Error("Could not restore the project without changing existing data.");
  }
  const read = async () => {
    const result = await supabase.from("research_milestones").select(MILESTONE_COLUMNS)
      .eq("user_id", owner).eq("project_id", project.id).limit(UNDO_MILESTONE_LIMIT + 1);
    const stored = (result.data ?? []) as ProjectMilestone[];
    const seen = new Set<string>();
    for (const row of stored) {
      const snapshot = expected.get(row.id);
      if (!snapshot || seen.has(row.id) || !sameRestoreRow(row, snapshot, MILESTONE_COLUMNS)) {
        throw new Error("The project’s milestones have changed. Existing rows were kept.");
      }
      seen.add(row.id);
    }
    if (result.error) throw new Error("The project is back, but its milestones could not be checked.");
    return seen;
  };
  const present = await read();
  const missing = milestones.filter((row) => !present.has(row.id));
  if (missing.length) {
    await supabase.from("research_milestones").upsert(missing, options).then(undefined, () => undefined);
    if ((await read()).size !== expected.size) {
      throw new Error("The project is back, but some milestones were not restored.");
    }
  }
}

export async function createProjectMilestone(owner: string, project: string, draft: string) {
  const title = draft.trim();
  requireEditing(owner);
  if (!title || title.length > TITLE_LIMIT) throw new Error("Enter a milestone of 1 to 200 characters.");
  const { data, error } = await supabase.from("research_milestones")
    .insert({ user_id: owner, project_id: project, title }).select(MILESTONE_COLUMNS).single();
  if (error || !data) throw new Error("Could not add the milestone. Try again.");
  return data as ProjectMilestone;
}

/** Marks a milestone done or not done. Never awards XP. */
export async function setMilestoneCompleted(owner: string, milestone: ProjectMilestone, completed: boolean) {
  requireEditing(owner);
  if (milestone.user_id !== owner) throw new Error("Project editing isn’t available in this workspace.");
  const { data, error } = await supabase.from("research_milestones")
    .update({ completed, completed_at: completed ? new Date().toISOString() : null })
    .eq("id", milestone.id).eq("user_id", owner).select(MILESTONE_COLUMNS).maybeSingle();
  if (error) throw new Error("Could not update the milestone. Try again.");
  if ((data as { id?: string } | null)?.id !== milestone.id) {
    throw new Error("The milestone changed or is no longer available. Reload before trying again.");
  }
  return data as ProjectMilestone;
}

export async function renameProjectMilestone(owner: string, row: ProjectMilestone, draft: string) {
  const title = draft.trim();
  if (!isDemoMode || !owner || row.user_id !== owner) throw new Error("Milestone editing isn’t available.");
  if (!title || title.length > TITLE_LIMIT) throw new Error("Enter a milestone of 1 to 200 characters.");
  const { data, error } = await supabase.from("research_milestones").update({ title })
    .eq("id", row.id).eq("user_id", owner).eq("project_id", row.project_id).eq("title", row.title)
    .select(MILESTONE_COLUMNS).maybeSingle();
  if (error || !data) throw new Error("Could not rename the milestone. Reload before trying again.");
  return data as ProjectMilestone;
}

export async function setDemoMilestoneNote(owner: string, row: ProjectMilestone, draft: string) {
  if (!isDemoMode || !owner || row.user_id !== owner) throw new Error("Milestone editing isn’t available.");
  const description = draft.trim();
  if (description.length > PROJECT_BRIEF_LIMIT) throw new Error("Keep the milestone note to 1,000 characters or fewer.");
  const previous = row.description ?? null;
  const next = description || null;
  if (previous === next) return description;
  const query = supabase.from("research_milestones").update({ description: next })
    .eq("id", row.id).eq("user_id", owner).eq("project_id", row.project_id);
  const { data, error } = await (previous === null
    ? query.is("description", null) : query.eq("description", previous)).select("id").maybeSingle();
  if (error) throw new Error("Could not save the milestone note. Try again.");
  if (data?.id !== row.id) throw new Error("The milestone changed or is no longer available. Reload before trying again.");
  return description;
}

export async function deleteProjectMilestone(owner: string, milestone: ProjectMilestone) {
  requireEditing(owner);
  if (milestone.user_id !== owner) throw new Error("Project editing isn’t available in this workspace.");
  let query = supabase.from("research_milestones").delete()
    .eq("id", milestone.id).eq("user_id", owner);
  if (isDemoMode) {
    // Undo holds the row from the checklist. Do not delete a newer note
    // that this tab's undo snapshot could not put back.
    query = milestone.description == null
      ? query.is("description", null) : query.eq("description", milestone.description);
  }
  const { data, error } = await query.select(MILESTONE_COLUMNS).maybeSingle();
  if (error) throw new Error("Could not delete the milestone. Try again.");
  if ((data as { id?: string } | null)?.id !== milestone.id) {
    throw new Error("The milestone changed or is no longer available. Reload before trying again.");
  }
  return data as ProjectMilestone;
}

export async function restoreProjectMilestone(owner: string, milestone: ProjectMilestone) {
  requireEditing(owner);
  if (milestone.user_id !== owner) throw new Error("Project editing isn’t available in this workspace.");
  try {
    if (!(await supabase.from("research_milestones").insert(milestone)).error) return;
  } catch {
    // The insert may have committed even though its reply was lost.
  }
  const { data, error } = await supabase.from("research_milestones").select(MILESTONE_COLUMNS)
    .eq("id", milestone.id).eq("user_id", owner).eq("project_id", milestone.project_id).maybeSingle();
  if (error || !data || !(MILESTONE_COLUMNS.split(",") as Array<keyof ProjectMilestone>).every((key) =>
    (data[key] ?? null) === (milestone[key] ?? null))) {
    throw new Error("Could not restore the milestone.");
  }
}
