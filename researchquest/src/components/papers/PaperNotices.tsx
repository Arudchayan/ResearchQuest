import { AlertTriangle } from "lucide-react";
import type { PaperNotice } from "../../types/database";

const TEXT: Record<PaperNotice["about"], Record<PaperNotice["type"], [string, string]>> = {
  "this-work": {
    retraction: ["Retracted", "This work has been retracted or withdrawn. Do not cite it as valid evidence."],
    "partial-retraction": ["Partly retracted", "Part of this work has been retracted. Check which part before citing it."],
    "expression-of-concern": ["Expression of concern", "An expression of concern has been published about this work."],
    correction: ["Corrected", "A correction has been published for this work."],
  },
  "other-work": {
    retraction: ["Retraction notice", "This record is a retraction notice about another work, not the work itself."],
    "partial-retraction": ["Partial retraction notice", "This record retracts part of another work."],
    "expression-of-concern": ["Concern notice", "This record is an expression of concern about another work."],
    correction: ["Correction notice", "This record is a correction to another work."],
  },
};

/** What the registry reports about a looked-up record, shown before it is saved. */
export function PaperNotices({ notices }: { notices?: PaperNotice[] | undefined }) {
  if (!notices?.length) return null;
  return (
    <ul aria-label="Publication notices" className="space-y-2">
      {notices.map((notice) => {
        const [label, detail] = TEXT[notice.about][notice.type];
        const severe = notice.type === "retraction" && notice.about === "this-work";
        return (
          <li
            key={`${notice.type} ${notice.about} ${notice.doi}`}
            className={`flex items-start gap-2 rounded-control border p-3 text-small ${severe ? "border-destructive bg-destructive-bg text-destructive" : "border-warning bg-warning-bg text-text-primary"}`}
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p className="min-w-0">
              <strong>{label}.</strong> {detail}
              {notice.date && ` Dated ${notice.date}.`}
              {notice.doi && (
                <>
                  {" "}
                  <a
                    href={`https://doi.org/${encodeURI(notice.doi)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-block py-1 underline break-all focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus"
                  >
                    {notice.about === "this-work" ? "Read the notice" : "Open the work it is about"}
                  </a>
                </>
              )}
            </p>
          </li>
        );
      })}
    </ul>
  );
}
