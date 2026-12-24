import { useEffect, useState } from "react";
import {
  readProjectMilestones, readResearchProjects, type ResearchProject,
} from "../../lib/researchProjects";

const PREVIEW_LIMIT = 3;

type ProjectsState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; rows: ResearchProject[]; activeCount: number; checkedCount: number; more: boolean };
type ProgressState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; completed: number; total: number; more: boolean };

function targetDate(value: string | null) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return null;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value ? value : null;
}

function compareProjects(a: ResearchProject, b: ResearchProject) {
  const aTarget = targetDate(a.target_date);
  const bTarget = targetDate(b.target_date);
  if (aTarget !== bTarget) {
    if (!aTarget) return 1;
    if (!bTarget) return -1;
    return aTarget < bTarget ? -1 : 1;
  }
  return a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
}

function MilestoneProgress({ owner, projectId }: { owner: string; projectId: string }) {
  const [state, setState] = useState<ProgressState>({ status: "loading" });
  useEffect(() => {
    let current = true;
    void Promise.resolve().then(() => readProjectMilestones(owner, projectId)).then(
      ({ rows, more }) => {
        if (!current) return;
        if (rows.some((row) => row.user_id !== owner || row.project_id !== projectId)) {
          setState({ status: "error" });
          return;
        }
        setState({ status: "ready", completed: rows.filter((row) => row.completed === true).length, total: rows.length, more });
      },
      () => { if (current) setState({ status: "error" }); },
    );
    return () => { current = false; };
  }, [owner, projectId]);
  if (state.status === "loading") return <p className="text-small text-text-secondary" role="status">Loading milestones…</p>;
  if (state.status === "error") return <p className="text-small text-text-secondary" role="status">Milestone progress unavailable. Refresh to retry.</p>;
  if (state.more) return <p className="text-small text-text-secondary">{state.completed} of the first {state.total} milestones complete (more milestones not shown).</p>;
  if (!state.total) return <p className="text-small text-text-secondary">No milestones yet.</p>;
  return <p className="text-small text-text-secondary">{state.completed} of {state.total} milestones complete.</p>;
}

export default function ProjectCheckpointRead({ owner }: { owner: string }) {
  const [state, setState] = useState<ProjectsState>({ status: "loading" });
  useEffect(() => {
    let current = true;
    void Promise.resolve().then(() => readResearchProjects(owner)).then(
      ({ rows, more }) => {
        if (!current) return;
        if (rows.some((row) => row.user_id !== owner)) {
          setState({ status: "error" });
          return;
        }
        const active = rows.filter((row) => row.status === "active").sort(compareProjects);
        setState({ status: "ready", rows: active.slice(0, PREVIEW_LIMIT), activeCount: active.length, checkedCount: rows.length, more });
      },
      () => { if (current) setState({ status: "error" }); },
    );
    return () => { current = false; };
  }, [owner]);
  if (state.status === "loading") return <p className="text-small text-text-secondary" role="status">Loading projects…</p>;
  if (state.status === "error") return <p className="text-small text-text-secondary" role="status">Projects unavailable. Refresh to retry.</p>;
  return (
    <div className="space-y-2">
      {state.more && <p className="text-small text-text-secondary">Only {state.checkedCount} {state.checkedCount === 1 ? "project was" : "projects were"} checked; more may be active.</p>}
      {!state.rows.length ? (
        <p className="text-small text-text-secondary">{state.more ? "No active projects in the checked list." : "No active projects."}</p>
      ) : <>
        <ul className="space-y-2">
          {state.rows.map((project) => (
            <li key={project.id} className="min-w-0 rounded-control border border-border-moderate p-3">
              <p className="font-medium text-text-primary wrap-break-word">{project.name}</p>
              {targetDate(project.target_date) && <p className="text-caption text-text-secondary">Target: {targetDate(project.target_date)}</p>}
              <MilestoneProgress key={project.id} owner={owner} projectId={project.id} />
            </li>
          ))}
        </ul>
        {state.activeCount > PREVIEW_LIMIT && <p className="text-small text-text-secondary">Showing {PREVIEW_LIMIT} of {state.activeCount}{state.more ? " checked" : ""} active projects. Open Topics &amp; projects for the full list.</p>}
      </>}
    </div>
  );
}
