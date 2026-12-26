import { useEffect, useRef, useState } from "react";
import { useAppStore } from "../../store/appStore";
import {
  deleteSearchPreset, readSearchPresets, saveSearchPreset, searchPresetsKey,
  type SearchCriteria, type SearchPreset,
} from "../../lib/searchPresets";

/** Native controls outside the cmdk list. Selecting a preset never runs it implicitly. */
export function SavedSearches({ userId, criteria, canSave, onRun }: {
  userId: string;
  criteria: SearchCriteria;
  canSave: boolean;
  onRun: (preset: SearchPreset) => void;
}) {
  const [presets, setPresets] = useState(() => readSearchPresets(userId));
  const [name, setName] = useState("");
  const [selected, setSelected] = useState("");
  const [message, setMessage] = useState("");
  const chooser = useRef<HTMLSelectElement>(null);
  const active = presets.find(p => p.id === selected);

  useEffect(() => {
    const refresh = (event: StorageEvent) => {
      if (event.key === null || event.key === searchPresetsKey(userId)) {
        const current = readSearchPresets(userId);
        setPresets(current);
        setSelected(id => current.some(p => p.id === id) ? id : "");
        setMessage("");
      }
    };
    window.addEventListener("storage", refresh);
    return () => window.removeEventListener("storage", refresh);
  }, [userId]);

  const stillOwner = () => useAppStore.getState().user?.id === userId;
  const save = () => {
    if (!stillOwner() || !canSave) return;
    const result = saveSearchPreset(userId, { ...criteria, name });
    if (result.presets === undefined) { setMessage(result.error); return; }
    setPresets(result.presets);
    setName("");
    setSelected(result.presets[result.presets.length - 1]?.id ?? "");
    setMessage("Search saved.");
    chooser.current?.focus();
  };
  const remove = () => {
    if (!stillOwner() || !active) return;
    const result = deleteSearchPreset(userId, active.id);
    if (result.presets === undefined) {
      setPresets(readSearchPresets(userId));
      setMessage(result.error);
      return;
    }
    setPresets(result.presets);
    setSelected("");
    setMessage("Saved search deleted.");
    chooser.current?.focus();
  };
  const run = () => {
    if (!stillOwner() || !active) return;
    // Read again, so a preset deleted in another tab cannot be run from stale UI.
    const current = readSearchPresets(userId).find(p => p.id === active.id);
    if (!current) {
      setPresets(readSearchPresets(userId));
      setSelected("");
      setMessage("This saved search is no longer available.");
      return;
    }
    onRun(current);
    setMessage("Saved search applied.");
  };

  return (
    <details data-search-scope="" className="palette-presets"
      onKeyDown={event => { if (event.key !== "Escape") event.stopPropagation(); }}>
      <summary>Saved searches</summary>
      <p>Only in this browser for this account. Cleared when you sign out.</p>
      <div>
        <select ref={chooser} aria-label="Saved search" value={active?.id ?? ""}
          onChange={event => { setSelected(event.target.value); setMessage(""); }}>
          <option value="">Choose a saved search</option>
          {presets.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <button type="button" disabled={!active} onClick={run}>Run</button>
        <button type="button" disabled={!active} onClick={remove}>Delete</button>
      </div>
      <div>
        <input aria-label="New saved search name" placeholder="Name this search" maxLength={60}
          value={name} onChange={event => { setName(event.target.value); setMessage(""); }} />
        <button type="button" disabled={!canSave || !name.trim()} onClick={save}>Save search</button>
      </div>
      {message && <p role="status">{message}</p>}
    </details>
  );
}
