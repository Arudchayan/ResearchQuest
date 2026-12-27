import type { Idea, IdeaStage } from "../../types/database";
import { MenuItem, MenuRadioGroup, MenuSeparator, MenuSub } from "../ui/Menu";
import { pinOf, type IdeaPins } from "./ideaPins";
import { isIdeaArchived } from "./ideaResearch";
import { IDEA_STAGES } from "./ideaStages";

export interface IdeaRowActions {
  pins: IdeaPins;
  onMove: (idea: Idea, stage: IdeaStage) => void;
  hasTask: (idea: Idea) => boolean;
  onTask: (idea: Idea) => void;
  onArchive: (idea: Idea) => void;
  onDelete: (idea: Idea) => void;
}

/** What can be done to an idea without opening it. */
export function IdeaRowMenu({ idea, actions: { pins, onMove, hasTask, onTask, onArchive, onDelete } }: { idea: Idea; actions: IdeaRowActions }) {
  const archived = isIdeaArchived(idea);
  const pinned = pinOf(idea) !== null;
  return (
    <>
      <MenuSub label="Move to">
        <MenuRadioGroup label="Stage" value={idea.stage} onChange={(stage) => onMove(idea, stage)} closeOnSelect
          options={IDEA_STAGES.map((stage) => ({ value: stage, label: stage }))} />
      </MenuSub>
      {!archived && <MenuItem onSelect={() => pins.toggle(idea)}>{pinned ? "Unpin" : "Pin to the top"}</MenuItem>}
      {pinned && pins.pinned.length > 1 && (
        <>
          <MenuItem disabled={pins.pinned[0]?.id === idea.id} onSelect={() => pins.shift(idea, -1)}>Move up</MenuItem>
          <MenuItem disabled={pins.pinned[pins.pinned.length - 1]?.id === idea.id} onSelect={() => pins.shift(idea, 1)}>Move down</MenuItem>
        </>
      )}
      <MenuItem onSelect={() => onTask(idea)}>{hasTask(idea) ? "Open task" : "Make a task"}</MenuItem>
      <MenuItem onSelect={() => onArchive(idea)}>{archived ? "Restore from archive" : "Archive idea"}</MenuItem>
      <MenuSeparator />
      <MenuItem destructive onSelect={() => onDelete(idea)}>Delete idea</MenuItem>
    </>
  );
}
