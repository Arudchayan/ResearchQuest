import { BookMarked, Building2, Tag } from "lucide-react";
import type { ReactNode } from "react";
import type { Paper } from "../../types/database";
import {
  PAPER_WORK_TYPE_LABELS,
  normalizePaperWorkType,
} from "../../utils/paperWorkType";

function Field({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2 text-text-tertiary">
        {icon}
        <span className="text-sm font-medium">{label}</span>
      </div>
      <p className="text-text-primary break-words">{children}</p>
    </div>
  );
}

/** Venue, publisher and work type of a paper, shown only when stored. */
export function PaperBibliographicDetails({ paper }: { paper: Paper }) {
  const workType = normalizePaperWorkType(paper.work_type);
  return (
    <>
      {paper.venue && (
        <Field icon={<BookMarked className="w-4 h-4" aria-hidden="true" />} label="Venue">
          {paper.venue}
        </Field>
      )}
      {paper.publisher && (
        <Field icon={<Building2 className="w-4 h-4" aria-hidden="true" />} label="Publisher">
          {paper.publisher}
        </Field>
      )}
      {workType && (
        <Field icon={<Tag className="w-4 h-4" aria-hidden="true" />} label="Type">
          {PAPER_WORK_TYPE_LABELS[workType]}
        </Field>
      )}
    </>
  );
}
