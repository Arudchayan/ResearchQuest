import { useMemo, useRef } from "react";

import { useRowFocus } from "../../hooks/useRowFocus";
import { STANCE_LABEL, usesOf, type Evidence } from "../../lib/ideaEvidence";
import { beforeRemoval } from "../../lib/recordFocus";
import { pathForView } from "../../lib/softNavigation";
import { useAppStore } from "../../store/appStore";
import { useHasOlder } from "../../store/libraryPagingStore";
import { MenuItem, RecordMenu } from "../ui/Menu";
import { Section } from "../ui/Section";
import { StatusLabel } from "../ui/StatusLabel";
import type { EvidenceRequest } from "./evidenceEntry";
import type { SourceRef } from "./sources";
import { useEvidenceActions } from "./useEvidenceActions";

/** "Supports, p. 4" */
function StanceLine({ evidence: { stance, locator } }: { evidence: Evidence }) {
  return (
    <p className="wrap-break-word text-caption text-text-secondary">
      <StatusLabel tone={stance === "supports" ? "success" : "plain"}>{STANCE_LABEL[stance ?? "unjudged"]}</StatusLabel>
      {locator && `, ${locator}`}
    </p>
  );
}

/** The ideas an open paper or note is evidence in, and what it says there. */
export function EvidenceUses({ source, ask }: { source: SourceRef; ask: (request: EvidenceRequest) => void }) {
  const ideas = useAppStore((state) => state.ideas);
  const uses = useMemo(() => usesOf(ideas, source.id), [ideas, source.id]);
  const partial = useHasOlder("ideas");
  const { remove } = useEvidenceActions();
  const list = useRef<HTMLUListElement>(null);
  useRowFocus(list);
  return (
    <Section title="Used as evidence in" count={uses.length}>
      {uses.length > 0 && (
        <ul ref={list} aria-label="Ideas" className="flex flex-col gap-3">
          {uses.map(({ idea, evidence }) => (
            <li key={idea.id} data-row-key={idea.id} className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <a href={pathForView("ideas", idea.id)} data-row-main="" className="wrap-break-word text-primary-500 underline-offset-2 hover:underline">{idea.title}</a>
                <StanceLine evidence={evidence} />
                {evidence.rationale && <p className="line-clamp-3 wrap-break-word text-small text-text-secondary">{evidence.rationale}</p>}
              </div>
              <RecordMenu record={idea.title}>
                <MenuItem onSelect={() => ask({ source, ideaId: idea.id })}>Edit evidence</MenuItem>
                <MenuItem
                  destructive
                  onSelect={() => {
                    const settle = beforeRemoval(idea.id);
                    void remove(idea, evidence, idea.id).then((removed) => { if (removed) settle(); });
                  }}
                >
                  Remove from this idea
                </MenuItem>
              </RecordMenu>
            </li>
          ))}
        </ul>
      )}
      {partial && <p className="mt-2 text-caption text-text-secondary">Older ideas that are not loaded are left out.</p>}
    </Section>
  );
}
