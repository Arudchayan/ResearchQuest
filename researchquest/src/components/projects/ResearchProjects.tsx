import { useEffect, useId, useRef, useState, type FormEvent, type RefObject } from "react";
import { Button } from "../ui/button";
import { isDemoMode } from "../../lib/supabase";
import { compareDemoProjectText } from "../../lib/demoSupabase";
import {
  canEditResearchProjects, createProjectMilestone, createResearchProject, deleteProjectMilestone,
  deleteResearchProject, readProjectMilestones, readResearchProjects, restoreProjectMilestone,
  restoreResearchProject, renameResearchProject, renameProjectMilestone, setMilestoneCompleted,
  isProjectStatus, projectStatusLabels, PROJECT_BRIEF_LIMIT, setDemoProjectBrief, setDemoMilestoneNote, setDemoProjectDates, setDemoProjectStatus, type ProjectDates, type DeletedResearchProject, type ProjectMilestone,
  type ResearchProject,
} from "../../lib/researchProjects";
import { useUndoDelete } from "../../hooks/useUndoDelete";
import { useLocalDayKey } from "../../hooks/useLocalDayKey";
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
    update(edit: (data: T) => T) {
      setState((current) => current.status === "ready"
        ? { ...current, data: edit(current.data) }
        : current);
    },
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

const failure = (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback;

function AddForm({ label, action, maxLength, onAdd, inputRef }: {
  label: string;
  action: string;
  maxLength: number;
  onAdd: (draft: string) => Promise<void>;
  inputRef?: RefObject<HTMLInputElement | null>;
}) {
  const fieldId = useId();
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving || !draft.trim()) return;
    setSaving(true);
    setProblem("");
    try {
      await onAdd(draft);
      setDraft("");
    } catch (error) {
      setProblem(failure(error, `Could not ${action.toLowerCase()}. Try again.`));
    } finally {
      setSaving(false);
    }
  }
  return <form className="space-y-1" onSubmit={(event) => { void submit(event); }}>
    <label className="block font-medium" htmlFor={fieldId}>{label}</label>
    <div className="flex gap-2">
      <input id={fieldId} ref={inputRef} className="min-w-0 flex-1 rounded-control border border-border-moderate bg-bg-surface px-2 py-1"
        maxLength={maxLength} readOnly={saving} value={draft} onChange={(event) => setDraft(event.target.value)} />
      <Button type="submit" size="sm" disabled={saving || !draft.trim()}>{action}</Button>
    </div>
    {problem && <p role="alert">{problem}</p>}
  </form>;
}

const byCreation = (a: ProjectMilestone, b: ProjectMilestone) =>
  (a.created_at ?? "").localeCompare(b.created_at ?? "") || a.id.localeCompare(b.id);

function MilestoneChecklist({ owner, project, initial, more, editable }: {
  owner: string;
  project: string;
  initial: ProjectMilestone[];
  more: boolean;
  editable: boolean;
}) {
  const listId = useId();
  const addInput = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState(initial);
  const [openOnly, setOpenOnly] = useState(false);
  const openFilter = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [problem, setProblem] = useState("");
  const mark = (id: string, on: boolean) => setBusy((current) => {
    const next = new Set(current);
    if (on) next.add(id); else next.delete(id);
    return next;
  });

  async function toggle(row: ProjectMilestone, completed: boolean) {
    if (busy.has(row.id)) return;
    mark(row.id, true);
    setProblem("");
    if (openOnly && completed) openFilter.current?.focus();
    setRows((current) => current.map((item) => item.id === row.id ? { ...item, completed } : item));
    try {
      const saved = await setMilestoneCompleted(owner, row, completed);
      setRows((current) => current.map((item) => item.id === row.id ? { ...item, completed: saved.completed, completed_at: saved.completed_at } : item));
    } catch (error) {
      setRows((current) => current.map((item) => item.id === row.id ? { ...item, completed: row.completed } : item));
      setProblem(failure(error, "Could not update the milestone. Try again."));
    } finally {
      mark(row.id, false);
    }
  }

  const { handleDeleteWithUndo, isDeleting } = useUndoDelete<ProjectMilestone>(
    async (row) => {
      setProblem("");
      try {
        await deleteProjectMilestone(owner, row);
      } catch (error) {
        setProblem(failure(error, "Could not delete the milestone. Try again."));
        return false;
      }
      setRows((current) => current.filter((item) => item.id !== row.id));
      const focused = document.activeElement;
      if (focused === document.body || focused?.closest("[data-milestone]")?.getAttribute("data-milestone") === row.id) {
        addInput.current?.focus();
      }
      return true;
    },
    async (row) => {
      await restoreProjectMilestone(owner, row);
      setRows((current) => current.some((item) => item.id === row.id) ? current : [...current, row].sort(byCreation));
    },
    { entityLabel: "Milestone" },
  );

  const done = rows.filter((row) => row.completed === true).length;
  const noOpenRows = openOnly && done === rows.length;
  return <>
    {rows.length ? <>
      <p role={isDemoMode ? "status" : undefined}>{more ? `${done} of the first ${rows.length} milestones complete` : `${done} of ${rows.length} milestones complete`}</p>
      {isDemoMode && !more && <progress aria-hidden="true" className="block w-full" value={done} max={rows.length} />}
      {isDemoMode && <label className="flex w-fit items-center gap-2">
        <input ref={openFilter} type="checkbox" checked={openOnly}
          onChange={(event) => setOpenOnly(event.target.checked)} />
        Hide completed milestones
      </label>}
      <ul aria-label="Milestones" className="space-y-1" hidden={noOpenRows}>
        {rows.map((row) => <li className={openOnly && row.completed ? "hidden" : "flex flex-wrap items-center gap-2 break-words"} key={row.id} data-milestone={row.id}>
          {editable ? <>
            <input type="checkbox" id={`${listId}-${row.id}`} className="h-4 w-4 shrink-0"
              checked={row.completed === true} disabled={busy.has(row.id)}
              onChange={(event) => { void toggle(row, event.target.checked); }} />
            <label className="min-w-0 flex-1 font-medium" htmlFor={`${listId}-${row.id}`}>{row.title}</label>
            {isDemoMode && <RenameProject name={row.title} label="Milestone name" kind="milestone" maxLength={200}
              onSave={async (draft) => {
                const saved = await renameProjectMilestone(owner, row, draft);
                setRows((current) => current.map((item) => item.id === row.id ? { ...item, title: saved.title } : item));
              }} />}
            <Button type="button" size="sm" variant="ghost" aria-label={`Delete milestone ${row.title}`}
              disabled={isDeleting || busy.has(row.id)} onClick={() => { void handleDeleteWithUndo(row); }}>Delete</Button>
          </> : <span><span className="font-medium">{row.title}</span> · {row.completed ? "Complete" : "Pending"}</span>}
          {isDemoMode && row.completed && row.completed_at && Number.isFinite(Date.parse(row.completed_at)) &&
            <time dateTime={row.completed_at} className="text-text-secondary">
              Completed {new Date(row.completed_at).toLocaleDateString(undefined, { dateStyle: "medium" })}
            </time>}
          {editable && isDemoMode && <details className="w-full">
            <summary aria-label={`Milestone note for ${row.title}`} className="w-fit cursor-pointer">Milestone note</summary>
            <OptionalNote initial={row.description} label="Milestone note (optional)" action="Save note"
              notice="Milestone note saved." onSave={async (previous, draft) => {
                const note = await setDemoMilestoneNote(owner, { ...row, description: previous }, draft);
                setRows(current => current.map(item => item.id === row.id ? { ...item, description: note || null } : item));
                return note;
              }} />
          </details>}
        </li>)}
      </ul>
      {noOpenRows && <p>{more ? "No open milestones in the displayed list." : "No open milestones."}</p>}
    </> : <p>No milestones yet.</p>}
    {problem && <p role="alert">{problem}</p>}
    {editable && <AddForm label="New milestone" action="Add milestone" maxLength={200} inputRef={addInput}
      onAdd={async (draft) => {
        const row = await createProjectMilestone(owner, project, draft);
        setRows((current) => [...current, row]);
      }} />}
  </>;
}

function Milestones({ owner, project, editable }: { owner: string; project: string; editable: boolean }) {
  const [load] = useState(() => () => readProjectMilestones(owner, project));
  const { state, retry } = useRead(load);
  if (state.status === "loading") return <p role="status">Loading milestones…</p>;
  if (state.status === "error") return <LoadProblem resource="milestones" retry={retry} />;
  return <MilestoneChecklist owner={owner} project={project} initial={state.data.rows} more={state.data.more}
    editable={editable} />;
}

function pickerLabels(rows: readonly ResearchProject[]): Map<string, string> {
  const counts = new Map<string, number>();
  const seen = new Map<string, number>();
  const key = (name: string) => name.trim().toLowerCase();
  for (const row of rows) {
    const name = key(row.name);
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const used = new Set(counts.keys());
  return new Map<string, string>(rows.map(row => {
    const name = key(row.name);
    if (counts.get(name) === 1) return [row.id, row.name];
    const position = (seen.get(name) ?? 0) + 1;
    seen.set(name, position);
    const status = isProjectStatus(row.status) ? projectStatusLabels[row.status] : "Status unavailable";
    const proposed = `${row.name} (${status}, ${position})`;
    let label = proposed;
    for (let suffix = 2; used.has(key(label)); suffix++) label = `${proposed} (${suffix})`;
    used.add(key(label));
    return [row.id, label];
  }));
}

type ProjectStatus = keyof typeof projectStatusLabels;

function ProjectStatusEditor({ owner, project, onSaved }: {
  owner: string;
  project: ResearchProject;
  onSaved: (status: ProjectStatus) => void;
}) {
  const id = useId();
  const field = useRef<HTMLSelectElement>(null);
  const saved = project.status ?? null;
  const [draft, setDraft] = useState(isProjectStatus(saved) ? saved : "");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [problem, setProblem] = useState("");
  async function save() {
    if (saving || !isProjectStatus(draft) || draft === saved) return;
    setSaving(true);
    setMessage("");
    setProblem("");
    try {
      await setDemoProjectStatus(owner, { ...project, status: saved }, draft);
      onSaved(draft);
      setMessage("Project status saved.");
    } catch (error) {
      setProblem(failure(error, "Could not save the project status. Try again."));
    } finally {
      setSaving(false);
      requestAnimationFrame(() => field.current?.focus());
    }
  }
  return <form className="space-y-1" onSubmit={(event) => { event.preventDefault(); void save(); }}>
    <label htmlFor={id} className="block font-medium">Project status</label>
    <div className="flex flex-wrap gap-2">
      <select id={id} ref={field} value={draft} disabled={saving}
        onChange={(event) => { setDraft(event.target.value); setProblem(""); setMessage(""); }}
        className="rounded-control border border-border-moderate bg-bg-surface px-2 py-1">
        <option value="" disabled>Status unavailable</option>
        {Object.entries(projectStatusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
      <Button type="submit" size="sm" disabled={saving || !draft || draft === saved}>Save status</Button>
    </div>
    {problem && <p role="alert">{problem}</p>}
    <p role="status">{message}</p>
  </form>;
}

function formatDate(date: string) {
  const parsed = new Date(`${date}T00:00:00Z`);
  return Number.isFinite(parsed.valueOf())
    ? new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" }).format(parsed)
    : date;
}

function ProjectDateEditor({ owner, project }: { owner: string; project: ResearchProject }) {
  const id = useId();
  const startInput = useRef<HTMLInputElement>(null);
  const focusReturn = useRef<{ leftForm: boolean } | null>(null);
  useEffect(() => {
    function trackFocus(event: FocusEvent) {
      const restore = focusReturn.current;
      if (restore && event.target instanceof Node && event.target !== document.body &&
          !startInput.current?.form?.contains(event.target)) restore.leftForm = true;
    }
    document.addEventListener("focusin", trackFocus, true);
    return () => document.removeEventListener("focusin", trackFocus, true);
  }, []);
  const [saved, setSaved] = useState<ProjectDates>({
    start_date: project.start_date ?? null, target_date: project.target_date ?? null,
  });
  const [draft, setDraft] = useState(saved);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");
  const [notice, setNotice] = useState("");
  const localDay = useLocalDayKey();
  const target = project.status === "active" ? saved.target_date : null;
  const targetStatus = target === localDay ? "Project target is today."
    : target && target < localDay ? "Project target date has passed." : null;
  const changed = saved.start_date !== draft.start_date || saved.target_date !== draft.target_date;
  async function submit() {
    if (saving || !changed) return;
    const restore = { leftForm: false };
    focusReturn.current = restore;
    setSaving(true);
    setProblem("");
    setNotice("");
    try {
      await setDemoProjectDates(owner, { ...project, ...saved }, draft);
      setSaved(draft);
      setNotice("Project dates saved.");
    } catch (error) {
      setProblem(failure(error, "Could not save the project dates. Try again."));
    } finally {
      setSaving(false);
      requestAnimationFrame(() => {
        if (focusReturn.current !== restore) return;
        focusReturn.current = null;
        if (restore.leftForm) return;
        const input = startInput.current;
        const focused = document.activeElement;
        if (input && (focused === document.body || input.form?.contains(focused))) input.focus();
      });
    }
  }
  return <form className="space-y-1" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
    <fieldset disabled={saving} className="flex flex-wrap items-end gap-2">
      <legend className="font-medium">Project dates (optional)</legend>
      {(["start_date", "target_date"] as const).map((field) =>
        <label key={field} className="grid gap-1" htmlFor={`${id}-${field}`}>
          {field === "start_date" ? "Start date" : "Target date"}
          <input id={`${id}-${field}`} ref={field === "start_date" ? startInput : undefined}
            type="date" value={draft[field] ?? ""} className="rounded-control border border-border-moderate bg-bg-surface px-2 py-1"
            onChange={(event) => {
              setDraft({ ...draft, [field]: event.target.value || null });
              setProblem("");
              setNotice("");
            }} />
        </label>
      )}
      <Button type="submit" size="sm" disabled={!changed}>Save dates</Button>
    </fieldset>
    {targetStatus && <p className="font-medium">{targetStatus}</p>}
    {problem && <p role="alert">{problem}</p>}
    <p role="status">{notice}</p>
  </form>;
}

function OptionalNote({ initial, label, action, notice, onSave }: {
  initial?: string | null;
  label: string;
  action: string;
  notice: string;
  onSave: (previous: string | null, draft: string) => Promise<string>;
}) {
  const id = useId();
  const input = useRef<HTMLTextAreaElement>(null);
  const pending = useRef(false);
  const [saved, setSaved] = useState(initial ?? null);
  const [draft, setDraft] = useState(saved ?? "");
  const [feedback, setFeedback] = useState<{ problem?: string; notice?: string }>({});
  const [saving, setSaving] = useState(false);
  const changed = draft.trim() !== (saved ?? "");
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending.current || !changed) return;
    pending.current = true;
    setSaving(true);
    setFeedback({});
    try {
      const brief = await onSave(saved, draft);
      setSaved(brief || null);
      setDraft(brief);
      setFeedback({ notice });
    } catch (error) {
      setFeedback({ problem: failure(error, "Could not save the note. Try again.") });
    } finally {
      pending.current = false;
      setSaving(false);
      input.current?.focus();
    }
  }
  return <form className="space-y-1" onSubmit={(event) => { void submit(event); }}>
    <label htmlFor={id} className="block font-medium">{label}</label>
    <textarea id={id} ref={input} rows={2} maxLength={PROJECT_BRIEF_LIMIT} readOnly={saving}
      className="w-full rounded-control border border-border-moderate bg-bg-surface px-2 py-1"
      value={draft} onChange={(event) => { setDraft(event.target.value); setFeedback({}); }} />
    <Button type="submit" size="sm" disabled={saving || !changed}>{action}</Button>
    {feedback.problem && <p role="alert">{feedback.problem}</p>}
    <p role="status">{feedback.notice}</p>
  </form>;
}

function ProjectDetails({ owner, project, onRename, onDelete, onStatusSaved, deleting }: {
  owner: string;
  project: ResearchProject;
  onRename: (name: string) => Promise<void>;
  onDelete: () => void;
  onStatusSaved: (status: ProjectStatus) => void;
  deleting: boolean;
}) {
  const editable = canEditResearchProjects();
  return <div className="space-y-2 rounded-control border border-border-subtle p-2">
    <h3 className="break-words font-semibold">{project.name}</h3>
    {isDemoMode && editable
      ? <ProjectStatusEditor owner={owner} project={project} onSaved={onStatusSaved} />
      : <p>{isProjectStatus(project.status)
        ? projectStatusLabels[project.status] : "Status unavailable"}</p>}
    {isDemoMode && editable ? <ProjectDateEditor owner={owner} project={project} /> : <>
      {project.start_date && <p>Start: {formatDate(project.start_date)}</p>}
      {project.target_date && <p>Target: {formatDate(project.target_date)}</p>}
    </>}
    {isDemoMode && <OptionalNote initial={project.description} label="Project brief (optional)" action="Save brief"
      notice="Project brief saved." onSave={(previous, draft) => setDemoProjectBrief(owner, { ...project, description: previous }, draft)} />}
    {editable && <div className="flex flex-wrap gap-2">
      <RenameProject name={project.name} label="Project name" kind="project" maxLength={160}
        onSave={onRename} />
      <Button type="button" size="sm" variant="outline" disabled={deleting} onClick={onDelete}>Delete project</Button>
    </div>}
    <Milestones key={project.id} owner={owner} project={project.id} editable={editable} />
  </div>;
}

function ProjectList({ owner }: { owner: string }) {
  const projectLabel = useId();
  const editable = canEditResearchProjects();
  const [selected, setSelected] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [nameFilter, setNameFilter] = useState("");
  const [problem, setProblem] = useState("");
  const [load] = useState(() => () => readResearchProjects(owner));
  const { state, retry, update } = useRead(load);
  const projectPicker = useRef<HTMLSelectElement>(null);
  const addInput = useRef<HTMLInputElement>(null);
  const restoreFocus = useRef(false);
  const deleted = useRef(new Map<string, DeletedResearchProject>());
  useEffect(() => {
    if (state.status === "ready" && restoreFocus.current) {
      restoreFocus.current = false;
      (projectPicker.current ?? addInput.current)?.focus();
    }
  }, [state.status]);
  const reload = () => {
    restoreFocus.current = true;
    retry();
  };
  const { handleDeleteWithUndo, isDeleting } = useUndoDelete<ResearchProject>(
    async (project) => {
      setProblem("");
      try {
        deleted.current.set(project.id, await deleteResearchProject(owner, project));
      } catch (error) {
        setProblem(failure(error, "Could not delete the project. Try again."));
        return false;
      }
      setSelected("");
      reload();
      return true;
    },
    async (project) => {
      const snapshot = deleted.current.get(project.id);
      if (!snapshot) return false;
      try {
        await restoreResearchProject(owner, snapshot);
        deleted.current.delete(project.id);
        setSelected(project.id);
      } catch (error) {
        setProblem(failure(error, "Could not restore the project."));
        return false;
      }
      setProblem("");
      reload();
    },
    { entityLabel: "Project", retryFromFailure: true },
  );
  if (state.status === "loading") return <p role="status">Loading projects…</p>;
  if (state.status === "error") return <LoadProblem resource="projects" retry={retry} />;
  const { rows, more } = state.data;
  const project = rows.find((item) => item.id === selected);
  const query = nameFilter.trim().toLowerCase();
  const filtered = rows.filter((item) =>
    (!statusFilter || item.status === statusFilter) && (!query || item.name.toLowerCase().includes(query)),
  );
  const keepOpen = project && !filtered.includes(project);
  const labels = pickerLabels(rows);
  return <>
    {rows.length ? <>
      {isDemoMode && <>
        <label className="block">Filter projects by name
          <input type="search" maxLength={160} value={nameFilter} onChange={(event) => setNameFilter(event.target.value)}
            className="block w-full rounded-control border border-border-moderate bg-bg-surface px-2 py-1" />
        </label>
        <label>Filter projects by status <select value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value)}
          className="rounded-control border border-border-moderate bg-bg-surface px-2 py-1">
          <option value="">All statuses</option>
          {Object.entries(projectStatusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
        {(statusFilter || query) && !filtered.length && <p role="status">No matches in this list.</p>}
      </>}
      <label className="block font-medium" htmlFor={projectLabel}>Research project</label>
      <select ref={projectPicker} id={projectLabel} className="w-full rounded-control border border-border-moderate bg-bg-surface px-2 py-1"
        value={project?.id ?? ""} onChange={(event) => setSelected(event.target.value)}>
        <option value="">Choose a project</option>
        {filtered.map((item) => <option key={item.id} value={item.id}>{labels.get(item.id)}</option>)}
        {keepOpen && <optgroup label="Open project outside the filter">
          <option value={project.id}>{labels.get(project.id)}</option>
        </optgroup>}
      </select>
      {more && <p>Showing the first {rows.length} projects by name.</p>}
    </> : <p>No research projects yet.</p>}
    {problem && <p role="alert">{problem}</p>}
    {project && <ProjectDetails key={project.id} owner={owner} project={project}
      onRename={async (draft) => {
        await renameResearchProject(owner, project, draft);
        if (!isDemoMode || more) { reload(); return; }
        update((data) => ({
          ...data,
          rows: data.rows.map((item) => item.id === project.id ? { ...item, name: draft.trim() } : item)
            .sort((a, b) => compareDemoProjectText(a.name, b.name) || compareDemoProjectText(a.id, b.id)),
        }));
      }}
      deleting={isDeleting} onDelete={() => { void handleDeleteWithUndo(project); }}
      onStatusSaved={(status) => update((data) => ({
        ...data,
        rows: data.rows.map((item) => item.id === project.id ? { ...item, status } : item),
      }))} />}
    {editable && <AddForm label="New project" action="Add project" maxLength={160} inputRef={addInput}
      onAdd={async (draft) => {
        const created = await createResearchProject(owner, draft);
        setSelected(created.id);
        reload();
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
