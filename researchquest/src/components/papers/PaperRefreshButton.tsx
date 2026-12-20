import { useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { PaperRefreshDialog } from "./PaperRefreshDialog";
import { buildPaperRefreshChanges, type PaperRefreshChange } from "../../utils/paperRefresh";
import type { CrossrefPaper, Paper } from "../../types/database";

interface PaperRefreshButtonProps {
  paper: Paper;
  /** Without a lookup (or a DOI) there is nothing to refresh and nothing renders. */
  lookupDoi?: (doi: string) => Promise<CrossrefPaper | null>;
  onUpdate: (paperId: string, updates: Partial<Paper>) => Promise<boolean>;
  className?: string;
}

/** Looks the paper's DOI up again and lets the researcher pick what to take. */
export function PaperRefreshButton({
  paper,
  lookupDoi,
  onUpdate,
  className,
}: PaperRefreshButtonProps) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [loading, setLoading] = useState(false);
  const [changes, setChanges] = useState<PaperRefreshChange[] | null>(null);

  const open = async () => {
    if (!paper.doi || !lookupDoi || loading) return;
    setLoading(true);
    try {
      const incoming = await lookupDoi(paper.doi);
      if (!incoming) {
        toast.error("No provider record was found for this DOI");
        return;
      }
      setChanges(buildPaperRefreshChanges(paper, incoming));
    } finally {
      setLoading(false);
    }
  };

  const apply = async (patch: Partial<Paper>) => {
    const ok = await onUpdate(paper.id, patch);
    if (ok) toast.success("Paper refreshed from DOI");
    return ok;
  };

  if (!paper.doi || !lookupDoi) return null;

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
      {changes && (
        <PaperRefreshDialog
          // Remount per lookup so the default selection matches this diff.
          key={changes.map((c) => c.field).join("|")}
          paper={paper}
          changes={changes}
          isOpen
          onOpenChange={(next) => {
            if (!next) setChanges(null);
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
