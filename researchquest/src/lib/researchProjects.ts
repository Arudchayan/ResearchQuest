import { isDemoMode, supabase } from "./supabase";

export type ResearchProject = {
  id: string;
  user_id: string;
  name: string;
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
};

const PROJECT_LIMIT = 20;
const MILESTONE_LIMIT = 50;

export async function readResearchProjects(owner: string) {
  if (isDemoMode) {
    return { more: false, rows: [
      { id: "demo-literature-review", user_id: owner, name: "Literature review",
        status: "active", start_date: null, target_date: null },
    ] satisfies ResearchProject[] };
  }
  const { data, error } = await supabase.from("research_projects")
    .select("id,user_id,name,status,start_date,target_date").eq("user_id", owner)
    .order("name").order("id").limit(PROJECT_LIMIT + 1);
  if (error) throw error;
  const rows = ((data ?? []) as ResearchProject[]).filter((row) => row.user_id === owner);
  return { rows: rows.slice(0, PROJECT_LIMIT), more: rows.length > PROJECT_LIMIT };
}

export async function readProjectMilestones(owner: string, project: string) {
  if (isDemoMode) {
    return { more: false, rows: project === "demo-literature-review" ? [
      { id: "demo-questions", user_id: owner, project_id: project, title: "Define the research question", completed: true },
      { id: "demo-screening", user_id: owner, project_id: project, title: "Screen candidate papers", completed: false },
    ] satisfies ProjectMilestone[] : [] };
  }
  const { data, error } = await supabase.from("research_milestones")
    .select("id,user_id,project_id,title,completed").eq("user_id", owner).eq("project_id", project)
    .order("created_at").order("id").limit(MILESTONE_LIMIT + 1);
  if (error) throw error;
  const rows = ((data ?? []) as ProjectMilestone[]).filter((row) => row.user_id === owner && row.project_id === project);
  return { rows: rows.slice(0, MILESTONE_LIMIT), more: rows.length > MILESTONE_LIMIT };
}

// Local/preview testing only until project and milestone backup/restore is verified.
export function canRenameResearchProjects() {
  return !isDemoMode && import.meta.env.VITE_ENABLE_RESEARCH_PROJECT_EDITING === "true";
}

export async function renameResearchProject(owner: string, project: ResearchProject, draft: string) {
  const name = draft.trim();
  if (!canRenameResearchProjects() || !owner || project.user_id !== owner) {
    throw new Error("Project editing isn’t available in this workspace.");
  }
  if (!name || name.length > 160) throw new Error("Enter a project name of 1 to 160 characters.");
  if (name === project.name) return;
  const { data, error } = await supabase.from("research_projects").update({ name })
    .eq("id", project.id).eq("user_id", owner).eq("name", project.name)
    .select("id").maybeSingle();
  if (error) throw new Error("Could not save the project name. Try again.");
  if (data?.id !== project.id) {
    throw new Error("The project changed or is no longer available. Reload before trying again.");
  }
}
