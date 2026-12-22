import { ENTITY_KEYS, labels, type Counts, type EntityKey, type Selection } from "./backupEntities";

interface EntityCheckboxesProps {
  counts: Counts;
  selection: Selection;
  onChange: (key: EntityKey, checked: boolean) => void;
  suffix: string;
}

export function EntityCheckboxes({ counts, selection, onChange, suffix }: EntityCheckboxesProps) {
  return <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">{ENTITY_KEYS.map((key) => <label key={key} className="flex min-h-12 items-center gap-3 rounded-control border border-border-subtle bg-bg-base p-3 text-small has-checked:border-border-strong has-checked:bg-bg-elevated"><input type="checkbox" checked={selection[key]} disabled={counts[key] === 0} onChange={(event) => onChange(key, event.target.checked)}
    className="h-4 w-4 accent-primary-500 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus"
  /><span className="min-w-0 flex-1 text-text-primary">{labels[key]}<span className="ml-2 text-caption text-text-tertiary">{counts[key] === null ? "count unavailable" : `${counts[key]} ${suffix}`}</span></span></label>)}</div>;
}
