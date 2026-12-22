import { useEffect, useRef, useState } from "react";
import { Loader } from "lucide-react";
import { Button } from "../ui/button";
import { evidenceBasis } from "../../utils/deepResearch";
import { QueryForm, ReportView, ScreeningList } from "./DeepResearchViews";
import { type ResearchSaveTarget, useDeepResearchRun } from "./useDeepResearchRun";

type Run = ReturnType<typeof useDeepResearchRun>;

function SaveButton({ run, editing, label }: { run: Run; editing: boolean; label: string }) {
  const text = run.saving ? "Saving…" : run.saveError ? "Retry save" : label;
  return (
    <>
      <Button
        type="button"
        size="sm"
        onClick={() => void run.save()}
        disabled={run.saving || editing || run.selected.length === 0}
      >
        {text}
      </Button>
      {editing && (
        <p className="text-caption text-text-tertiary">Finish editing the idea before saving.</p>
      )}
    </>
  );
}

function Screening({ run, editing }: { run: Run; editing: boolean }) {
  const canSynthesize = run.found?.synthesisAvailable;
  const simulated = run.found?.provenance?.mode === "demo";
  return (
    <>
      <ScreeningList papers={run.papers} excluded={run.excluded} onToggle={run.toggle} />
      {canSynthesize && (
        <p className="text-small text-text-secondary">Synthesis would read {evidenceBasis(run.selected)}</p>
      )}
      <p className="text-caption text-text-tertiary">
        {!canSynthesize && "AI synthesis is not configured, so you can save the source list only."}
        {canSynthesize &&
          (simulated
            ? "Demo synthesis is simulated and sends nothing."
            : "Synthesising sends the query and the titles, authors, years and abstract excerpts of the selected sources to OpenAI. Saving the source list uses no AI.")}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {canSynthesize && (
          <Button
            type="button"
            size="sm"
            onClick={() => void run.synthesize()}
            disabled={run.saving || run.selected.length === 0}
          >
            Synthesize {run.selected.length} selected
          </Button>
        )}
        <SaveButton run={run} editing={editing} label="Save source list" />
      </div>
    </>
  );
}

function Problems({ run }: { run: Run }) {
  const { failure, saveError } = run;
  return (
    <>
      {failure && (
        <div role="alert" className="space-y-2 text-small text-text-secondary">
          <p>{failure.message}</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void (failure.step === "search" ? run.search() : run.synthesize())}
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
    </>
  );
}

/**
 * Deep Research for one idea. Mount it keyed by idea and account: unmounting
 * abandons the run and discards anything not yet saved.
 */
export default function DeepResearchPanel({
  initialQuery,
  ...target
}: ResearchSaveTarget & { initialQuery: string }) {
  const [query, setQuery] = useState(initialQuery);
  const run = useDeepResearchRun(target);
  const panel = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const { phase, busy } = run;

  useEffect(() => {
    input.current?.focus();
  }, []);

  // Keep keyboard users in the panel when the control they used is replaced.
  useEffect(() => {
    const active = document.activeElement;
    if (!panel.current?.contains(active) && (active === document.body || active?.getAttribute("role") === "dialog")) {
      heading.current?.focus();
    }
  }, [phase]);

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
        <Button type="button" variant="outline" size="sm" onClick={target.onClose}>
          Close research
        </Button>
      </div>

      <QueryForm
        inputRef={input}
        query={query}
        onChange={setQuery}
        onSearch={() => void run.search(query)}
        disabled={busy}
        saving={run.saving}
      />

      <div role="status" className="text-small text-text-secondary">
        <span className="inline-flex items-center gap-2">
          {busy && <Loader className="w-4 h-4 animate-spin" aria-hidden="true" />}
          {run.status}
        </span>
      </div>
      {busy && (
        <Button type="button" variant="outline" size="sm" onClick={run.cancel}>
          {phase === "searching" ? "Cancel search" : "Cancel synthesis"}
        </Button>
      )}
      <Problems run={run} />

      {phase === "results" && run.papers.length > 0 && <Screening run={run} editing={target.editing} />}

      {phase === "report" && run.draft && (
        <>
          <ReportView draft={run.draft} excluded={run.papers.filter((p) => run.excluded.has(p.id ?? ""))} />
          <div className="flex flex-wrap items-center gap-2">
            <SaveButton run={run} editing={target.editing} label="Save to description" />
            <Button type="button" variant="outline" size="sm" disabled={run.saving} onClick={run.backToSources}>
              Back to sources
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
