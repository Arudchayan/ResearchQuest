import { useLayoutEffect, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { PaperRefreshDialog } from "./PaperRefreshDialog";
import { buildPaperRefreshChanges, type PaperRefreshChange, type PaperRefreshField } from "../../utils/paperRefresh";
import { normalizeDoi } from "../../utils/paperUtils";
import type { CrossrefPaper, Paper } from "../../types/database";

interface PaperRefreshButtonProps {
  paper: Paper;
  /** Without a lookup (or a DOI) there is nothing to refresh and nothing renders. */
  lookupDoi?: (doi: string) => Promise<CrossrefPaper | null>;
  onUpdate: (paperId: string, updates: Partial<Paper>) => Promise<boolean>;
  className?: string;
}

/** Looks the paper's DOI up again and lets the researcher pick what to take. */
export function PaperRefreshButton(props: PaperRefreshButtonProps) {
  const { paper, lookupDoi } = props;
  const doi = normalizeDoi(paper.doi ?? "");
  if (!doi || !lookupDoi) return null;

  // A different paper or DOI gets its own lookup and dialog lifecycle.
  return <DoiRefresh key={JSON.stringify([paper.id, doi])} {...props} doi={doi} lookupDoi={lookupDoi} />;
}

function sameField(a: Paper[PaperRefreshField], b: Paper[PaperRefreshField]): boolean {
  return Array.isArray(a) && Array.isArray(b)
    ? a.length === b.length && a.every((value, index) => value === b[index])
    : a === b;
}

function DoiRefresh({
  paper,
  doi,
  lookupDoi,
  onUpdate,
  className,
}: PaperRefreshButtonProps & {
  doi: string;
  lookupDoi: NonNullable<PaperRefreshButtonProps["lookupDoi"]>;
}) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const currentPaper = useRef<Paper | null>(null);
  const [loading, setLoading] = useState(false);
  const [preview, setPreview] = useState<{ paper: Paper; changes: PaperRefreshChange[] } | null>(null);

  useLayoutEffect(() => {
    currentPaper.current = paper;
    return () => { currentPaper.current = null; };
  }, [paper]);

  const open = async () => {
    if (loading) return;
    setLoading(true);
    try {
      const incoming = await lookupDoi(doi);
      const current = currentPaper.current;
      if (!current) return; // The lookup's paper/DOI is no longer open.
      if (!incoming) {
        toast.error("No provider record was found for this DOI");
        return;
      }
      setPreview({ paper: current, changes: buildPaperRefreshChanges(current, incoming) });
    } catch (err) {
      if (currentPaper.current) {
        toast.error(err instanceof Error ? err.message : "Failed to look up this DOI");
      }
    } finally {
      if (currentPaper.current) setLoading(false);
    }
  };

  const apply = async (patch: Partial<Paper>) => {
    const current = currentPaper.current;
    if (!current || !preview) return false;
    // Only reviewed values may be replaced. Unselected edits do not block Apply.
    const fields = Object.keys(patch) as PaperRefreshField[];
    if (fields.some((field) => !sameField(preview.paper[field], current[field]))) {
      setPreview(null);
      toast.error("This paper changed while the preview was open. Refresh from DOI again to review the latest values.");
      return false;
    }
    const ok = await onUpdate(current.id, patch);
    if (ok && currentPaper.current) toast.success("Paper refreshed from DOI");
    return ok;
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => void open()}
        disabled={loading}
        className={className}
      >
        <RefreshCw className="w-4 h-4" aria-hidden="true" />
        {loading ? "Looking up…" : "Refresh from DOI"}
      </button>
      {preview && (
        <PaperRefreshDialog
          paper={preview.paper}
          changes={preview.changes}
          isOpen
          onOpenChange={(next) => {
            if (!next) setPreview(null);
          }}
          onApply={apply}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            buttonRef.current?.focus({ preventScroll: true });
          }}
        />
      )}
    </>
  );
}
