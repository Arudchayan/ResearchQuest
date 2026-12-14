import { useEffect, useRef, useState } from "react";
import {
  readResearchGoals, removeResearchGoal, restoreResearchGoal,
  saveResearchGoal, setResearchGoalStatus,
} from "../lib/researchGoalsData";
import type { ResearchGoal, ResearchGoalStatus } from "../types/database";
import type { ResearchGoalInput } from "../utils/researchGoals";

/** Mount for one owner at a time. Never publish results from an abandoned workspace. */
export function useGoals(owner: string) {
  const [rows, setRows] = useState<ResearchGoal[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const [progressRevision, setProgressRevision] = useState(0);
  const active = useRef(false);
  const pending = useRef(false);

  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  useEffect(() => {
    let canceled = false;
    setBusy(true);
    setError("");
    pending.current = true;
    void readResearchGoals(owner).then(
      (list) => { if (!canceled) { setRows(list); setLoaded(true); } },
      (reason: unknown) => { if (!canceled) { setLoaded(false); setError(message(reason)); } },
    ).finally(() => {
      if (!canceled) { pending.current = false; setBusy(false); }
    });
    return () => { canceled = true; pending.current = false; };
  }, [owner, revision]);

  useEffect(() => {
    const onImport = (event: Event) => {
      if (event instanceof CustomEvent && event.detail === owner) setRevision((n) => n + 1);
    };
    document.addEventListener("research-goals-imported", onImport);
    return () => document.removeEventListener("research-goals-imported", onImport);
  }, [owner]);

  async function change(operation: () => Promise<ResearchGoal>, remove = false) {
    if (pending.current || !active.current || !loaded) return null;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const updated = await operation();
      if (!active.current) return null;
      setRows((previous) => {
        const i = previous.findIndex((goal) => goal.id === updated.id);
        if (remove) return previous.filter((goal) => goal.id !== updated.id);
        return i === -1 ? [...previous, updated] : previous.map((goal) => goal.id === updated.id ? updated : goal);
      });
      setProgressRevision((n) => n + 1);
      return updated;
    } catch (reason) {
      if (active.current) setError(message(reason));
      return null;
    } finally {
      pending.current = false;
      if (active.current) setBusy(false);
    }
  }

  return {
    rows, loaded, error, busy, progressRevision,
    clearError: () => setError(""),
    reload: () => { if (!pending.current) setRevision((n) => n + 1); },
    save: (input: ResearchGoalInput, id?: string) => change(() => saveResearchGoal(owner, input, id)),
    setStatus: (id: string, status: ResearchGoalStatus) => change(() => setResearchGoalStatus(owner, id, status)),
    remove: (id: string) => change(() => removeResearchGoal(owner, id), true),
    restore: (goal: ResearchGoal) => change(() => restoreResearchGoal(owner, goal)),
  };
}

function message(reason: unknown) {
  return reason instanceof Error ? reason.message : "Could not update research goals.";
}
