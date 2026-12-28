import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { supabase } from "../../lib/supabase";
import { logger } from "../../utils/logger";
import {
  type DeepResearchData,
  type DeepResearchPaper,
  type DeepResearchSynthesis,
  buildReviewDraft,
  formatDeepResearchBlock,
  formatYears,
  readResearchErrorCode,
  synthesisSources,
  type YearFilter,
} from "../../utils/deepResearch";
import { addPage, firstPage, MAX_LOADED_SOURCES } from "../../utils/deepResearchRun";

export type ResearchPhase = "setup" | "searching" | "results" | "loading" | "synthesizing" | "report";

/** How many sources one synthesis reads. */
export const MAX_SYNTHESIS_SOURCES = 8;

export interface ResearchFailure {
  step: "search" | "more" | "synthesis";
  message: string;
}

export interface ResearchSaveTarget {
  /** True while the idea is being edited: a save then would replace the unsaved draft. */
  editing: boolean;
  /** Appends a block to the stored description; rejects when nothing was written. */
  onSave: (researchText: string) => Promise<void>;
  onClose: () => void;
}

async function failureMessage(step: ResearchFailure["step"], error: unknown): Promise<string> {
  const kept =
    step === "search" ? "Nothing was saved." : step === "more" ? "Loaded results are kept." : "Your selection is kept.";
  switch (await readResearchErrorCode(error)) {
    case "PROVIDER_UNAVAILABLE":
      return `Literature search is unavailable right now. ${kept} Try again in a few minutes.`;
    case "SYNTHESIS_UNAVAILABLE":
      return `AI synthesis is unavailable right now. ${kept} Try again in a few minutes.`;
    case "RATE_LIMITED":
      return `Too many research requests. ${kept} Wait a minute and try again.`;
    case "DAILY_LIMIT_REACHED":
      return `You have used today's AI summaries. ${kept} Try again tomorrow.`;
    default:
      return `${step === "synthesis" ? "AI synthesis" : "The literature search"} failed. ${kept}`;
  }
}

function statusText(phase: ResearchPhase, sources: number, selected: number, filtered: boolean): string {
  switch (phase) {
    case "searching":
      return "Searching Semantic Scholar…";
    case "loading":
      return "Loading more results…";
    case "synthesizing":
      return `Synthesising ${selected} selected source(s)…`;
    case "results":
      return sources
        ? `${sources} source(s) found. Choose which to keep.`
        : `No papers matched. Try rephrasing the query${filtered ? " or widening the years" : ""}.`;
    case "report":
      return "Summary ready. Review it before saving.";
    default:
      return "";
  }
}

/** The one request allowed to change the panel. Cancel and unmount abandon it. */
function useResearchRequest() {
  const run = useRef<AbortController | null>(null);
  const abandon = () => {
    run.current?.abort();
    run.current = null;
  };
  useEffect(() => abandon, []);

  /** Resolves to null when the run was abandoned, including while its error was read. */
  const send = async <T,>(
    step: ResearchFailure["step"],
    body: Record<string, unknown>,
  ): Promise<{ data: T } | { message: string } | null> => {
    const controller = new AbortController();
    run.current = controller;
    try {
      const { data, error } = await supabase.functions.invoke("deep-research", {
        body,
        signal: controller.signal,
      });
      if (run.current !== controller) return null;
      if (error) throw error;
      if (!data?.data) throw new Error("Empty deep-research response");
      return { data: data.data as T };
    } catch (error) {
      const message = await failureMessage(step, error);
      if (run.current !== controller) return null;
      logger.error("Deep research failed", error);
      return { message };
    }
  };

  return { send, abandon };
}

/** Saving the draft. A failed write leaves the draft in place to be retried. */
function useResearchSave({ editing, onSave, onClose }: ResearchSaveTarget) {
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");

  const save = async (draft: DeepResearchData) => {
    if (saving || editing) return;
    setSaving(true);
    setSaveError("");
    try {
      await onSave(formatDeepResearchBlock(draft));
      toast.success("Research added to the description");
      onClose();
    } catch (error) {
      logger.error("Deep research save failed", error);
      setSaveError(error instanceof Error ? error.message : "Research was not saved.");
      setSaving(false);
    }
  };

  return { saving, saveError, clearSaveError: () => setSaveError(""), save };
}

/**
 * One Deep Research run: search, screen the results, optionally synthesise the
 * kept sources, then save. Nothing is written until the reader saves.
 */
export function useDeepResearchRun(target: ResearchSaveTarget) {
  const [phase, setPhase] = useState<ResearchPhase>("setup");
  const [notice, setNotice] = useState("");
  const [failure, setFailure] = useState<ResearchFailure | null>(null);
  const [found, setFound] = useState<DeepResearchData | null>(null);
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set());
  const [synthesis, setSynthesis] = useState<DeepResearchSynthesis | null>(null);
  const { send, abandon } = useResearchRequest();
  const { saving, saveError, clearSaveError, save } = useResearchSave(target);
  const lastSearch = useRef<{ query: string; years: Partial<YearFilter> }>({ query: "", years: {} });

  const busy = phase === "searching" || phase === "loading" || phase === "synthesizing";
  const papers: DeepResearchPaper[] = found?.papers ?? [];
  const selected = papers.filter((p) => !excluded.has(p.id ?? ""));
  const draft = found ? buildReviewDraft(found, selected, synthesis) : null;

  const attempt = async <T,>(step: ResearchFailure["step"], body: Record<string, unknown>) => {
    setNotice("");
    setFailure(null);
    setPhase(step === "search" ? "searching" : step === "more" ? "loading" : "synthesizing");
    const outcome = await send<T>(step, body);
    if (!outcome) return null;
    if ("data" in outcome) return outcome.data;
    setFailure({ step, message: outcome.message });
    setPhase(step === "search" ? "setup" : "results");
    return null;
  };

  const search = async (query = lastSearch.current.query, years = lastSearch.current.years) => {
    const text = query.trim();
    if (!text || busy || saving) return;
    lastSearch.current = { query: text, years };
    setFound(null);
    setSynthesis(null);
    setExcluded(new Set());
    clearSaveError();
    const result = await attempt<DeepResearchData>("search", { query: text, synthesize: false, ...years });
    if (!result) return;
    setFound(firstPage(result, years));
    setPhase("results");
  };

  const loadMore = async () => {
    const offset = found?.nextOffset;
    if (!found || typeof offset !== "number" || busy || saving) return;
    clearSaveError();
    const { query, years } = lastSearch.current;
    const result = await attempt<DeepResearchData>("more", { query, synthesize: false, ...years, offset });
    if (!result) return;
    const next = addPage(found, result);
    setFound(next.found);
    // New arrivals start unchecked, so a longer list never changes the selection.
    setExcluded((current) => new Set([...current, ...next.added.map((p) => p.id ?? "")]));
    setPhase("results");
    setNotice(
      next.added.length
        ? `${next.added.length} more source(s) added, unchecked. ${next.found.papers?.length} listed.`
        : "That page held no new sources.",
    );
  };

  const synthesize = async () => {
    if (!found || selected.length === 0 || selected.length > MAX_SYNTHESIS_SOURCES || busy || saving) return;
    clearSaveError();
    const result = await attempt<DeepResearchSynthesis>("synthesis", {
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
    abandon();
    const searching = phase === "searching";
    setNotice(
      searching
        ? "Search cancelled. Nothing was saved."
        : phase === "loading"
          ? "Loading cancelled. Loaded results are kept."
          : "Synthesis cancelled. Your selection is kept.",
    );
    setPhase(searching ? "setup" : "results");
  };

  const toggle = (id: string) => {
    clearSaveError();
    setExcluded((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  };

  const backToSources = () => {
    setSynthesis(null);
    clearSaveError();
    setPhase("results");
  };

  return {
    phase,
    busy,
    status: notice || statusText(phase, papers.length, selected.length, Boolean(formatYears(found?.filters))),
    failure,
    found,
    papers,
    selected,
    excluded,
    draft: synthesis ? draft : null,
    /** The report as it would be saved now, with or without synthesis. */
    current: draft,
    hasMore: typeof found?.nextOffset === "number" && papers.length < MAX_LOADED_SOURCES,
    saving,
    saveError,
    search,
    loadMore,
    synthesize,
    cancel,
    toggle,
    backToSources,
    save: () => (draft && selected.length > 0 ? save(draft) : Promise.resolve()),
  };
}
