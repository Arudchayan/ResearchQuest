import { useState } from "react";
import type { AriaAttributes } from "react";
import { Input } from "../ui/input";
import { projectLabel } from "./taskProjects";
import type { ProjectChoice } from "./taskProjects";

const SEARCH_THRESHOLD = 6;

interface ProjectPickerProps extends Pick<AriaAttributes, "aria-invalid" | "aria-describedby"> {
  id: string;
  value: string;
  projects: readonly ProjectChoice[];
  labels: ReadonlyMap<string, string>;
  onChange: (projectId: string) => void;
}

/**
 * Chooses a project by name while storing its stable id. An id that no longer
 * resolves stays selectable as an "Unknown project" option until the user
 * picks "No project".
 */
export function ProjectPicker({ id, value, projects, labels, onChange, ...aria }: ProjectPickerProps) {
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const visible = needle
    ? projects.filter(
        (project) => project.id === value || projectLabel(labels, project.id).toLowerCase().includes(needle),
      )
    : projects;
  const unresolved = value && !labels.has(value);

  return (
    <div className="space-y-2">
      {projects.length >= SEARCH_THRESHOLD && (
        <Input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          aria-label="Search projects"
          placeholder="Search projects..."
          className="bg-bg-base text-small"
        />
      )}
      <select
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="min-h-11 w-full rounded-control border border-border-moderate bg-bg-base px-3 py-2 text-small text-text-primary focus:outline-hidden focus:ring-2 focus:ring-focus md:min-h-0"
        {...aria}
      >
        <option value="">No project</option>
        {unresolved && <option value={value}>{projectLabel(labels, value)}</option>}
        {visible.map((project) => (
          <option key={project.id} value={project.id}>
            {projectLabel(labels, project.id)}
          </option>
        ))}
      </select>
    </div>
  );
}
