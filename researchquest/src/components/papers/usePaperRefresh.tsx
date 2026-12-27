import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";

import type { CrossrefPaper, Paper } from "../../types/database";
import { buildPaperRefreshChanges, type PaperRefreshChange, type PaperRefreshField } from "../../utils/paperRefresh";
import { normalizeDoi } from "../../utils/paperUtils";
import { PaperRefreshDialog } from "./PaperRefreshDialog";

interface Preview {
  /** The paper and DOI the lookup was for. */
  of: string;
  paper: Paper;
  changes: PaperRefreshChange[];
  notices: CrossrefPaper["notices"];
}

function sameField(a: Paper[PaperRefreshField], b: Paper[PaperRefreshField]): boolean {
  return Array.isArray(a) && Array.isArray(b)
    ? a.length === b.length && a.every((value, index) => value === b[index])
    : a === b;
}

const messageOf = (error: unknown, fallback: string) => (error instanceof Error ? error.message : fallback);

/**
 * Looks the paper's DOI up again and lets the researcher pick what to take.
 * Null without a DOI or a lookup: there is nothing to refresh from.
 */
export function usePaperRefresh({ paper, lookupDoi, onUpdate }: {
  paper: Paper;
  lookupDoi?: ((doi: string) => Promise<CrossrefPaper | null>) | undefined;
  onUpdate: (paperId: string, updates: Partial<Paper>) => Promise<boolean>;
}): { loading: boolean; start: () => void; dialog: ReactNode } | null {
  const doi = normalizeDoi(paper.doi ?? "");
  const identity = JSON.stringify([paper.id, doi]);
  // What is on screen now; null once the inspector is gone.
  const now = useRef<{ paper: Paper; identity: string } | null>(null);
  useLayoutEffect(() => {
    now.current = { paper, identity };
    return () => { now.current = null; };
  }, [paper, identity]);

  const [loadingFor, setLoadingFor] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  // The review on screen. An answer to an earlier one must not act on it.
  const active = useRef<Preview | null>(null);
  const show = (next: Preview | null) => {
    active.current = next;
    setPreview(next);
  };

  if (!doi || !lookupDoi) return null;
  const loading = loadingFor === identity;

  const start = async () => {
    if (loading) return;
    setLoadingFor(identity);
    try {
      const incoming = await lookupDoi(doi);
      // Another paper, or another DOI, by the time the answer came.
      if (now.current?.identity !== identity) return;
      if (!incoming) {
        toast.error("No record was found for this DOI");
        return;
      }
      show({ of: identity, paper: now.current.paper, changes: buildPaperRefreshChanges(now.current.paper, incoming), notices: incoming.notices });
    } catch (error) {
      if (now.current?.identity === identity) toast.error(messageOf(error, "The DOI could not be looked up"));
    } finally {
      if (now.current) setLoadingFor((current) => (current === identity ? null : current));
    }
  };

  const apply = async (patch: Partial<Paper>) => {
    const reviewed = active.current;
    const current = now.current?.paper;
    if (!reviewed || !current) return false;
    // Only reviewed values may be replaced. Unselected edits do not block Apply.
    const fields = Object.keys(patch) as PaperRefreshField[];
    if (fields.some((field) => !sameField(reviewed.paper[field], current[field]))) {
      show(null);
      toast.error("This paper changed while you were reviewing it. Refresh from DOI again to see the latest values.");
      return false;
    }
    try {
      const saved = await onUpdate(current.id, patch);
      if (saved && now.current?.identity === reviewed.of) toast.success("Paper refreshed from DOI");
      return saved && active.current === reviewed;
    } catch (error) {
      if (active.current === reviewed) toast.error(messageOf(error, "The paper could not be refreshed"));
      return false;
    }
  };

  return {
    loading,
    start: () => void start(),
    dialog: preview?.of === identity && (
      <PaperRefreshDialog
        paper={preview.paper}
        changes={preview.changes}
        notices={preview.notices}
        onClose={() => { if (active.current === preview) show(null); }}
        onApply={apply}
      />
    ),
  };
}
