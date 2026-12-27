import { useState } from "react";

import type { useIdeas } from "../../hooks/useIdeas";
import type { Idea, IdeaStage } from "../../types/database";
import type { IdeaExportFormat } from "../../utils/ideaExport";
import { Button } from "../ui/button";
import { CollectionExportMenu } from "../ui/CollectionExportMenu";
import { Select } from "../ui/input";
import { IDEA_STAGES } from "./ideaStages";

/** What can be done to the picked ideas. The last row of the view, so nothing is covered. */
export function IdeaSelectionBar({ selected, shown, onSelectionChange, onExport, onUpdate }: {
  /** Every picked idea, including any the search or filters hide. */
  selected: Idea[];
  shown: Idea[];
  onSelectionChange: (ids: ReadonlySet<string>) => void;
  onExport: (format: IdeaExportFormat) => void;
  onUpdate: ReturnType<typeof useIdeas>["updateIdea"];
}) {
  const [stage, setStage] = useState<IdeaStage | "">("");
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState("");
  const shownIds = shown.map(({ id }) => id);
  const hidden = selected.filter(({ id }) => !shownIds.includes(id)).length;

  /** Those that could not be moved stay picked, so the same button tries them again. */
  const move = async () => {
    if (!stage) return;
    setBusy(true);
    setOutcome("");
    const failed: Idea[] = [];
    const toMove = selected.filter((idea) => idea.stage !== stage);
    for (const idea of toMove) {
      if (!await onUpdate(idea.id, { stage }, idea.stage)) failed.push(idea);
    }
    const moved = toMove.length - failed.length;
    onSelectionChange(new Set(failed.map(({ id }) => id)));
    setOutcome([
      `${moved} ${moved === 1 ? "idea" : "ideas"} moved to ${stage}.`,
      failed.length > 0 && `Not moved, and still selected: ${failed.map(({ title }) => title || "Untitled").join("; ")}.`,
    ].filter(Boolean).join(" "));
    setBusy(false);
  };
  const select = (ids: string[]) => {
    setOutcome("");
    onSelectionChange(new Set(ids));
  };

  return (
    <div role="region" aria-label="Selected ideas" className="gutter shrink-0 border-t border-border-moderate bg-bg-elevated py-2">
      <div className="flex flex-wrap items-center gap-2">
        <p role="status" className="mr-auto font-semibold">
          {selected.length} selected{hidden > 0 && <span className="font-normal text-text-secondary"> ({hidden} hidden by search or filters)</span>}
        </p>
        <Button type="button" variant="ghost" disabled={busy || shown.length === selected.length - hidden} onClick={() => select([...selected.map(({ id }) => id), ...shownIds])}>
          Select all {shown.length} shown
        </Button>
        <Button type="button" variant="ghost" disabled={busy || selected.length === 0} onClick={() => select([])}>Clear selection</Button>
        <Select aria-label="New stage" value={stage} onChange={(event) => setStage(event.target.value as IdeaStage | "")} className="w-32">
          <option value="">Set stage</option>
          {IDEA_STAGES.map((value) => <option key={value} value={value}>{value}</option>)}
        </Select>
        <Button type="button" variant="outline" disabled={busy || !stage || selected.length === 0} onClick={() => void move()}>
          {busy ? "Applying…" : "Apply"}
        </Button>
        {selected.length > 0 && <CollectionExportMenu onExport={onExport} />}
      </div>
      <p role="status" className={outcome ? "mt-1 text-small" : "sr-only"}>{outcome}</p>
    </div>
  );
}
