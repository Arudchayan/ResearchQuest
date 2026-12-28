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

type Preview = { generation: number; paper: Paper; changes: PaperRefreshChange[]; notices: CrossrefPaper["notices"] };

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
  const [preview, setPreview] = useState<Preview | null>(null);
  const activePreview = useRef<Preview | null>(null);
  const generation = useRef(0);

  const closePreview = (expected: Preview) => {
    if (activePreview.current !== expected) return;
    activePreview.current = null;
    setPreview(null);
  };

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
      const next = { generation: ++generation.current, paper: current, changes: buildPaperRefreshChanges(current, incoming), notices: incoming.notices };
      activePreview.current = next;
      setPreview(next);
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
    if (!current || !preview || activePreview.current !== preview) return false;
    // Only reviewed values may be replaced. Unselected edits do not block Apply.
    const fields = Object.keys(patch) as PaperRefreshField[];
    if (fields.some((field) => !sameField(preview.paper[field], current[field]))) {
      closePreview(preview);
      toast.error("This paper changed while the preview was open. Refresh from DOI again to review the latest values.");
      return false;
    }
    try {
      const ok = await onUpdate(current.id, patch);
      if (ok && currentPaper.current) toast.success("Paper refreshed from DOI");
      // The issued update may have completed after Cancel. Its result must not
      // dismiss a newer, independently reviewed preview.
      return Boolean(ok && currentPaper.current && activePreview.current === preview);
    } catch (err) {
      if (currentPaper.current && activePreview.current === preview) {
        toast.error(err instanceof Error ? err.message : "Failed to refresh this paper");
      }
      return false;
    }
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
          key={preview.generation}
          paper={preview.paper}
          changes={preview.changes}
          notices={preview.notices}
          isOpen
          onOpenChange={(next) => {
            if (!next) closePreview(preview);
          }}
          onApply={apply}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            // A retiring dialog must not move focus out of a newer preview
            // (or another control the user has deliberately focused).
            if (!activePreview.current && currentPaper.current && document.activeElement === document.body) {
              buttonRef.current?.focus({ preventScroll: true });
            }
          }}
        />
      )}
    </>
  );
}
