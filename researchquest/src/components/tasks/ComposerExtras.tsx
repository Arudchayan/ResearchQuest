import { Button } from "../ui/button";
import type { Task } from "../../types/database";
import type { LearningTaskDraft } from "./learningHandoff";
import { LessonNotice } from "./LessonNotice";

/** What the composer should know about the draft before its fields. */
export function ComposerNotices({ pendingHandoff, onReplaceDraft, onKeepDraft, existingLessonTask, onOpenExisting, onCreateAnyway, lessonLink, duplicateOf }: {
  pendingHandoff: LearningTaskDraft | null;
  onReplaceDraft: (draft: LearningTaskDraft) => void;
  onKeepDraft: () => void;
  existingLessonTask: Task | null;
  onOpenExisting: (task: Task) => void;
  /** Set while the duplicate lesson still blocks saving. */
  onCreateAnyway: (() => void) | undefined;
  lessonLink: string | null;
  duplicateOf: string | null;
}) {
  return (
    <>
      {pendingHandoff && (
        <LessonNotice
          text={`New lesson waiting: ${pendingHandoff.title}`}
          actions={[["Replace my draft", () => onReplaceDraft(pendingHandoff)], ["Keep my draft", onKeepDraft]]}
        />
      )}
      {existingLessonTask && (
        <LessonNotice
          text={`Already queued: ${existingLessonTask.title}`}
          actions={[
            ["Open existing task", () => onOpenExisting(existingLessonTask)],
            ...(onCreateAnyway ? [["Create another anyway", onCreateAnyway] as const] : []),
          ]}
        />
      )}
      {lessonLink && (
        <p className="rounded-control border border-border-subtle bg-bg-elevated px-3 py-2 text-small text-text-secondary">
          Started from Learning Atlas.{" "}
          <a
            href={lessonLink}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-primary-500 underline underline-offset-2"
          >
            Back to lesson
          </a>
        </p>
      )}
      {duplicateOf !== null && (
        <p className="text-small text-text-secondary">
          Copy of “{duplicateOf}”. It starts incomplete with no due date.
        </p>
      )}
    </>
  );
}

export function SaveAndAddAnother({ savedTitle, disabled, onClick }: {
  savedTitle: string | null;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <>
      <p role="status" className="text-small text-text-secondary empty:sr-only">
        {savedTitle && `Saved “${savedTitle}”. Add the next task.`}
      </p>
      <Button type="button" variant="outline" className="w-full whitespace-normal" disabled={disabled} onClick={onClick}>
        Save and add another
      </Button>
    </>
  );
}
