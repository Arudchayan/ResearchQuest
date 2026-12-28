import { useState } from "react";

import type { useIdeas } from "../../hooks/useIdeas";
import type { Idea, IdeaStage } from "../../types/database";
import type { IdeaExportFormat } from "../../utils/ideaExport";
import { Button } from "../ui/button";
import { CollectionExportMenu } from "../ui/CollectionExportMenu";
import { Select } from "../ui/input";
import { SelectionBar } from "../ui/SelectionBar";
import { StageOptions } from "./StageOptions";

/** What can be done to the picked ideas. */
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

  return (
    <SelectionBar
      label="Selected ideas"
      selected={selected}
      shown={shown}
      busy={busy}
      onSelect={(ids) => {
        setOutcome("");
        onSelectionChange(ids);
      }}
      report={<p role="status" className={outcome ? "mt-1 text-small" : "sr-only"}>{outcome}</p>}
    >
      <Select aria-label="New stage" value={stage} onChange={(event) => setStage(event.target.value as IdeaStage | "")} className="w-32">
        <option value="">Set stage</option>
        <StageOptions />
      </Select>
      <Button type="button" variant="outline" disabled={busy || !stage || selected.length === 0} onClick={() => void move()}>
        {busy ? "Applying…" : "Apply"}
      </Button>
      {selected.length > 0 && <CollectionExportMenu onExport={onExport} />}
    </SelectionBar>
  );
}
