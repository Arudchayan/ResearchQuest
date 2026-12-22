import { useEffect, useRef, useState, type FormEvent } from "react";
import { Loader } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../ui/button";
import { isDemoMode, supabase } from "../../lib/supabase";
import { logger } from "../../utils/logger";
import {
  type DeepResearchData,
  type DeepResearchSynthesis,
  buildReviewDraft,
  evidenceBasis,
  formatDeepResearchBlock,
  readResearchErrorCode,
  synthesisSources,
} from "../../utils/deepResearch";
import { ReportView, ScreeningList } from "./DeepResearchViews";

interface DeepResearchPanelProps {
  initialQuery: string;
  /** True while the idea is being edited: a save then would replace the unsaved draft. */
  editing: boolean;
  /** Appends a block to the stored description; rejects when nothing was written. */
  onSave: (researchText: string) => Promise<void>;
  onClose: () => void;
}

type Phase = "setup" | "searching" | "results" | "synthesizing" | "report";

interface Failure {
  step: "search" | "synthesis";
  message: string;
}

async function failureMessage(step: Failure["step"], error: unknown): Promise<string> {
  const kept = step === "synthesis" ? "Your selection is kept." : "Nothing was saved.";
  switch (await readResearchErrorCode(error)) {
    case "PROVIDER_UNAVAILABLE":
      return `Literature search is unavailable right now. ${kept} Try again in a few minutes.`;
    case "SYNTHESIS_UNAVAILABLE":
      return `AI synthesis is unavailable right now. ${kept} Try again in a few minutes.`;
    case "RATE_LIMITED":
      return `Too many research requests. ${kept} Wait a minute and try again.`;
    default:
      return `${step === "search" ? "The literature search" : "AI synthesis"} failed. ${kept}`;
  }
}

/**
 * One Deep Research run for one idea: search, screen the results, optionally
 * synthesise the kept sources, then save. Mount it keyed by idea and account:
 * unmounting abandons the run and discards anything not yet saved.
 */
export default function DeepResearchPanel({
  initialQuery,
  editing,
  onSave,
  onClose,
}: DeepResearchPanelProps) {
  const [query, setQuery] = useState(initialQuery);
  const [phase, setPhase] = useState<Phase>("setup");
  const [notice, setNotice] = useState("");
  const [failure, setFailure] = useState<Failure | null>(null);
  const [found, setFound] = useState<DeepResearchData | null>(null);
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set());
  const [synthesis, setSynthesis] = useState<DeepResearchSynthesis | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  // The only request allowed to change the panel. Cancel and unmount clear it.
  const run = useRef<AbortController | null>(null);
  const panel = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    input.current?.focus();
    return () => {
      run.current?.abort();
      run.current = null;
    };
  }, []);

  // Keep keyboard users in the panel when the control they used is replaced.
  useEffect(() => {
    const active = document.activeElement;
    if (!panel.current?.contains(active) && (active === document.body || active?.getAttribute("role") === "dialog")) {
      heading.current?.focus();
    }
  }, [phase]);

  const busy = phase === "searching" || phase === "synthesizing";
  const papers = found?.papers ?? [];
  const selected = papers.filter((p) => !excluded.has(p.id ?? ""));
  const draft = found ? buildReviewDraft(found, selected, synthesis) : null;

  /** Runs one provider request. Resolves to null when the run was abandoned. */
  const request = async <T,>(step: Failure["step"], body: Record<string, unknown>): Promise<T | null> => {
    const controller = new AbortController();
    run.current = controller;
    setNotice("");
    setFailure(null);
    setPhase(step === "search" ? "searching" : "synthesizing");
    try {
      const { data, error } = await supabase.functions.invoke("deep-research", {
        body,
        signal: controller.signal,
      });
      if (run.current !== controller) return null;
      if (error) throw error;
      if (!data?.data) throw new Error("Empty deep-research response");
      return data.data as T;
    } catch (error) {
      const message = await failureMessage(step, error);
      if (run.current !== controller) return null;
      logger.error("Deep research failed", error);
      setFailure({ step, message });
      setPhase(step === "search" ? "setup" : "results");
      return null;
    }
  };

  const search = async (event?: FormEvent) => {
    event?.preventDefault();
    const text = query.trim();
    if (!text || busy || saving) return;
    setFound(null);
    setSynthesis(null);
    setSaveError("");
    setExcluded(new Set());
    const result = await request<DeepResearchData>("search", { query: text, synthesize: false });
    if (!result) return;
    setFound(result);
    setPhase("results");
  };

  const synthesize = async () => {
    if (!found || selected.length === 0 || busy || saving) return;
    const result = await request<DeepResearchSynthesis>("synthesis", {
      query: found.query,
      sources: synthesisSources(selected),
    });
    if (!result) return;
    // A server that ignores `sources` answers with a plain search instead.
    if (result.stage !== "synthesis") {
      setFailure({ step: "synthesis", message: "AI synthesis failed. Your selection is kept." });
      setPhase("results");
      return;
    }
    setSynthesis(result);
    setPhase("report");
  };

  const cancel = () => {
    run.current?.abort();
    run.current = null;
    const searching = phase === "searching";
    setNotice(searching ? "Search cancelled. Nothing was saved." : "Synthesis cancelled. Your selection is kept.");
    setPhase(searching ? "setup" : "results");
  };

  const save = async () => {
    if (!draft || saving || editing) return;
    setSaving(true);
    setSaveError("");
    try {
      await onSave(formatDeepResearchBlock(draft));
      toast.success("Research added to the description");
      onClose();
    } catch (error) {
      // The draft stays on screen, so saving again needs no new search.
      logger.error("Deep research save failed", error);
      setSaveError(error instanceof Error ? error.message : "Research was not saved.");
      setSaving(false);
    }
  };

  const toggle = (id: string) => {
    setSaveError("");
    setExcluded((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  };

  let status = notice;
  if (phase === "searching") status = "Searching Semantic Scholar…";
  else if (phase === "synthesizing") status = `Synthesising ${selected.length} selected source(s)…`;
  else if (!status && phase === "results") {
    status = papers.length
      ? `${papers.length} source(s) found. Choose which to keep.`
      : "No papers matched. Try rephrasing the query.";
  } else if (!status && phase === "report") status = "Summary ready. Review it before saving.";

  const saveControls = (label: string) => (
    <>
      <Button type="button" size="sm" onClick={() => void save()} disabled={saving || editing || selected.length === 0}>
        {saving ? "Saving…" : saveError ? "Retry save" : label}
      </Button>
      {editing && (
        <p className="text-caption text-text-tertiary">Finish editing the idea before saving.</p>
      )}
    </>
  );

  return (
    <section
      ref={panel}
      aria-labelledby="deep-research-heading"
      className="p-4 sm:p-6 border-b border-border-subtle space-y-3"
    >
      <div className="flex items-center justify-between gap-2">
        <h2
          id="deep-research-heading"
          ref={heading}
          tabIndex={-1}
          className="text-lg font-semibold text-text-primary"
        >
          Deep research
        </h2>
        <Button type="button" variant="outline" size="sm" onClick={onClose}>
          Close research
        </Button>
      </div>

      <form onSubmit={(event) => void search(event)} className="space-y-2">
        <label htmlFor="deep-research-query" className="block text-sm font-medium text-text-secondary">
          Search query
        </label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            ref={input}
            id="deep-research-query"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            disabled={busy}
            maxLength={2000}
            aria-describedby="deep-research-destination"
            className="flex-1 rounded-control border border-border-subtle bg-bg-base px-3 py-2 text-small text-text-primary focus:outline-hidden focus:ring-2 focus:ring-focus disabled:opacity-60"
          />
          <Button type="submit" size="sm" disabled={busy || saving || !query.trim()}>
            Search sources
          </Button>
        </div>
        <p id="deep-research-destination" className="text-caption text-text-tertiary">
          {isDemoMode
            ? "Demo mode: results are simulated and nothing is sent anywhere."
            : "Searching sends only this query to Semantic Scholar. No AI is used at this step. Closing this panel discards anything not saved."}
        </p>
      </form>

      <div role="status" className="text-small text-text-secondary">
        <span className="inline-flex items-center gap-2">
          {busy && <Loader className="w-4 h-4 animate-spin" aria-hidden="true" />}
          {status}
        </span>
      </div>
      {busy && (
        <Button type="button" variant="outline" size="sm" onClick={cancel}>
          {phase === "searching" ? "Cancel search" : "Cancel synthesis"}
        </Button>
      )}
      {failure && (
        <div role="alert" className="space-y-2 text-small text-text-secondary">
          <p>{failure.message}</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void (failure.step === "search" ? search() : synthesize())}
          >
            {failure.step === "search" ? "Retry search" : "Retry synthesis"}
          </Button>
        </div>
      )}

      {saveError && (
        <p role="alert" className="text-small text-text-secondary">
          Not saved: {saveError} Your results are still here.
        </p>
      )}

      {found && phase === "results" && papers.length > 0 && (
        <>
          <ScreeningList papers={papers} excluded={excluded} onToggle={toggle} />
          {found.synthesisAvailable && (
            <p className="text-small text-text-secondary">Synthesis would read {evidenceBasis(selected)}</p>
          )}
          <p className="text-caption text-text-tertiary">
            {found.synthesisAvailable
              ? "Synthesising sends the query and the titles, authors, years and abstract excerpts of the selected sources to OpenAI. Saving the source list uses no AI."
              : "AI synthesis is not configured, so you can save the source list only."}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {found.synthesisAvailable && (
              <Button type="button" size="sm" onClick={() => void synthesize()} disabled={saving || selected.length === 0}>
                Synthesize {selected.length} selected
              </Button>
            )}
            {saveControls("Save source list")}
          </div>
        </>
      )}

      {draft && synthesis && phase === "report" && (
        <>
          <ReportView draft={draft} excluded={papers.filter((p) => excluded.has(p.id ?? ""))} />
          <div className="flex flex-wrap items-center gap-2">
            {saveControls("Save to description")}
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={saving}
              onClick={() => {
                setSynthesis(null);
                setSaveError("");
                setPhase("results");
              }}
            >
              Back to sources
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
