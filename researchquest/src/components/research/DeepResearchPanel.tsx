import { useEffect, useRef, useState, type FormEvent } from "react";
import { Loader } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../ui/button";
import { supabase } from "../../lib/supabase";
import { logger } from "../../utils/logger";
import {
  type DeepResearchData,
  formatDeepResearchBlock,
  readResearchErrorCode,
} from "../../utils/deepResearch";

interface DeepResearchPanelProps {
  initialQuery: string;
  /** Appends a block to the stored description; rejects when nothing was written. */
  onSave: (researchText: string) => Promise<void>;
  onClose: () => void;
}

type Phase =
  | { name: "setup" }
  | { name: "searching" }
  | { name: "failed"; message: string };

async function failureMessage(error: unknown): Promise<string> {
  switch (await readResearchErrorCode(error)) {
    case "PROVIDER_UNAVAILABLE":
      return "Literature search is unavailable right now. Nothing was saved. Try again in a few minutes.";
    case "RATE_LIMITED":
      return "Too many research requests. Nothing was saved. Wait a minute and try again.";
    default:
      return "The literature search failed. Nothing was saved.";
  }
}

/**
 * One Deep Research run for one idea. Mount it keyed by idea and account:
 * unmounting abandons the run and discards anything not yet saved.
 */
export default function DeepResearchPanel({
  initialQuery,
  onSave,
  onClose,
}: DeepResearchPanelProps) {
  const [query, setQuery] = useState(initialQuery);
  const [phase, setPhase] = useState<Phase>({ name: "setup" });
  const [notice, setNotice] = useState("");
  // The only run allowed to change the panel. Cancel and unmount clear it.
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
  }, [phase.name]);

  const busy = phase.name === "searching";

  const search = async (event?: FormEvent) => {
    event?.preventDefault();
    const text = query.trim();
    if (!text || busy) return;
    const controller = new AbortController();
    run.current = controller;
    setNotice("");
    setPhase({ name: "searching" });
    try {
      const { data, error } = await supabase.functions.invoke("deep-research", {
        body: { query: text },
        signal: controller.signal,
      });
      if (run.current !== controller) return;
      if (error) throw error;
      const result = data?.data as DeepResearchData | undefined;
      if (!result) throw new Error("Empty deep-research response");
      await onSave(formatDeepResearchBlock(result));
      toast.success(
        result.outcome === "no_results"
          ? "No papers matched. Try rephrasing the query for a better search."
          : "Deep research insights added to description",
      );
      onClose();
    } catch (error) {
      const message = await failureMessage(error);
      if (run.current !== controller) return;
      logger.error("Deep research failed", error);
      setPhase({ name: "failed", message });
    }
  };

  const cancel = () => {
    run.current?.abort();
    run.current = null;
    setNotice("Search cancelled. Nothing was saved.");
    setPhase({ name: "setup" });
  };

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
            className="flex-1 rounded-control border border-border-subtle bg-bg-base px-3 py-2 text-small text-text-primary focus:outline-hidden focus:ring-2 focus:ring-focus disabled:opacity-60"
          />
          <Button type="submit" size="sm" disabled={busy || !query.trim()}>
            Search sources
          </Button>
        </div>
      </form>

      <div role="status" className="text-small text-text-secondary">
        {busy ? (
          <span className="inline-flex items-center gap-2">
            <Loader className="w-4 h-4 animate-spin" aria-hidden="true" />
            Searching Semantic Scholar…
          </span>
        ) : (
          notice
        )}
      </div>
      {busy && (
        <Button type="button" variant="outline" size="sm" onClick={cancel}>
          Cancel search
        </Button>
      )}
      {phase.name === "failed" && (
        <div role="alert" className="space-y-2 text-small text-text-secondary">
          <p>{phase.message}</p>
          <Button type="button" variant="outline" size="sm" onClick={() => void search()}>
            Retry search
          </Button>
        </div>
      )}
    </section>
  );
}
