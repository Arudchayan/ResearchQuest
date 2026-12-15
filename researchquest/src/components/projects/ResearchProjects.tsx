import { useEffect, useId, useRef, useState } from "react";
import { Button } from "../ui/button";
import {
  readProjectMilestones, readResearchProjects, type ProjectMilestone, type ResearchProject, canRenameResearchProjects,
} from "../../lib/researchProjects";
import RenameProject from "./RenameProject";

type ReadState<T> = { status: "loading" } | { status: "error" } | { status: "ready"; data: T };

function useRead<T>(load: () => Promise<T>) {
  const [state, setState] = useState<ReadState<T>>({ status: "loading" });
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let current = true;
    void load().then(
      (data) => { if (current) setState({ status: "ready", data }); },
      () => { if (current) setState({ status: "error" }); },
    );
    return () => { current = false; };
  }, [load, revision]);
  return {
    state,
    retry() {
      setState({ status: "loading" });
      setRevision((value) => value + 1);
    },
  };
}

function LoadProblem({ resource, retry }: { resource: string; retry: () => void }) {
  return <div className="space-y-2">
    <p role="alert">Could not load {resource}. Your data hasn’t changed.</p>
    <Button size="sm" variant="outline" onClick={retry}>Retry {resource}</Button>
  </div>;
}

function Milestones({ owner, project }: { owner: string; project: string }) {
  const [load] = useState(() => () => readProjectMilestones(owner, project));
  const { state, retry } = useRead(load);
  if (state.status === "loading") return <p role="status">Loading milestones…</p>;
  if (state.status === "error") return <LoadProblem resource="milestones" retry={retry} />;
  const { rows, more } = state.data;
  if (!rows.length) return <p>No milestones yet.</p>;
  const done = rows.filter((row: ProjectMilestone) => row.completed === true).length;
  return <>
    <p>{more ? `${done} of the first ${rows.length} milestones complete` : `${done} of ${rows.length} milestones complete`}</p>
    <ul aria-label="Milestones" className="space-y-1">
      {rows.map((row) => <li className="break-words" key={row.id}>
        <span className="font-medium">{row.title}</span> · {row.completed ? "Complete" : "Pending"}
      </li>)}
    </ul>
  </>;
}

const statusText: Record<string, string> = { active: "Active", completed: "Completed", archived: "Archived" };

function formatDate(date: string) {
  const parsed = new Date(`${date}T00:00:00Z`);
  return Number.isFinite(parsed.valueOf())
    ? new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" }).format(parsed)
    : date;
}

function ProjectDetails({ owner, project, reload }: { owner: string; project: ResearchProject; reload: () => void }) {
  return <div className="space-y-2 rounded-control border border-border-subtle p-2">
    <h3 className="break-words font-semibold">{project.name}</h3>
    <p>{project.status ? statusText[project.status] ?? "Status unavailable" : "Status unavailable"}</p>
    {project.start_date && <p>Start: {formatDate(project.start_date)}</p>}
    {project.target_date && <p>Target: {formatDate(project.target_date)}</p>}
    {canRenameResearchProjects() && <RenameProject owner={owner} project={project} onSaved={reload} />}
    <Milestones key={project.id} owner={owner} project={project.id} />
  </div>;
}

function ProjectList({ owner }: { owner: string }) {
  const projectLabel = useId();
  const [selected, setSelected] = useState("");
  const [load] = useState(() => () => readResearchProjects(owner));
  const { state, retry } = useRead(load);
  const projectPicker = useRef<HTMLSelectElement>(null);
  const restoreFocus = useRef(false);
  useEffect(() => {
    if (state.status === "ready" && restoreFocus.current) {
      restoreFocus.current = false;
      projectPicker.current?.focus();
    }
  }, [state.status]);
  if (state.status === "loading") return <p role="status">Loading projects…</p>;
  if (state.status === "error") return <LoadProblem resource="projects" retry={retry} />;
  const { rows, more } = state.data;
  if (!rows.length) return <p>No research projects yet.</p>;
  const project = rows.find((item) => item.id === selected);
  return <>
    <label className="block font-medium" htmlFor={projectLabel}>Research project</label>
    <select ref={projectPicker} id={projectLabel} className="w-full rounded-control border border-border-moderate bg-bg-surface px-2 py-1"
      value={project?.id ?? ""} onChange={(event) => setSelected(event.target.value)}>
      <option value="">Choose a project</option>
      {rows.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select>
    {more && <p>Showing the first {rows.length} projects by name.</p>}
    {project && <ProjectDetails key={project.id} owner={owner} project={project} reload={() => {
      restoreFocus.current = true;
      retry();
    }} />}
  </>;
}

// Key this component by workspace owner; no project, selection or pending
// request is retained when the active account changes.
export default function ResearchProjects({ owner }: { owner: string }) {
  const [open, setOpen] = useState(false);
  return <details className="mb-4 rounded-surface border border-border-subtle bg-bg-surface text-small"
    onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary className="cursor-pointer rounded-control px-3 py-2 font-semibold focus-visible:outline-2 focus-visible:outline-focus">
      Projects
    </summary>
    {open && <div className="space-y-2 px-3 pb-3"><ProjectList key={owner} owner={owner} /></div>}
  </details>;
}
