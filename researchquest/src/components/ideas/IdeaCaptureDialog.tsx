import { useState } from "react";

import type { useIdeas } from "../../hooks/useIdeas";
import type { Idea, IdeaStage } from "../../types/database";
import { Field } from "../ui/Field";
import { FormDialog } from "../ui/FormDialog";
import { Select, Textarea } from "../ui/input";
import { ideaTextProblem } from "./ideaEdit";
import { IDEA_STAGES } from "./ideaStages";

const EMPTY = { title: "", description: "", stage: "Seed" as IdeaStage };

/** Writes down a new idea. Text that was not saved is there again when the dialog is opened again. */
export function IdeaCaptureDialog({ isOpen, onClose, onCreate, onCreated, onCloseAutoFocus }: {
  isOpen: boolean;
  onClose: () => void;
  onCreate: ReturnType<typeof useIdeas>["createIdea"];
  onCreated: (idea: Idea) => void;
  onCloseAutoFocus: (event: Event) => void;
}) {
  const [idea, setIdea] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const titleProblem = idea.title.trim() ? ideaTextProblem("title", idea.title) : undefined;
  const descriptionProblem = ideaTextProblem("description", idea.description);
  const incomplete = !idea.title.trim() || Boolean(titleProblem ?? descriptionProblem);

  const create = async () => {
    if (incomplete || saving) return;
    setSaving(true);
    const created = await onCreate(idea).finally(() => setSaving(false));
    if (!created) return;
    setIdea(EMPTY);
    onCreated(created);
  };
  return (
    <FormDialog
      isOpen={isOpen}
      onClose={onClose}
      onCloseAutoFocus={onCloseAutoFocus}
      title="New idea"
      submitText="Create idea"
      isLoading={saving}
      isSubmitDisabled={incomplete}
      onSubmit={(event) => {
        event.preventDefault();
        void create();
      }}
    >
      <Field label="Idea" hint="A statement that evidence can support or challenge." error={titleProblem}>
        <Textarea
          rows={2}
          value={idea.title}
          onChange={(event) => setIdea({ ...idea, title: event.target.value })}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
            event.preventDefault();
            void create();
          }}
        />
      </Field>
      <Field label="Description" hint="Optional. Markdown." error={descriptionProblem}>
        <Textarea rows={4} value={idea.description} onChange={(event) => setIdea({ ...idea, description: event.target.value })} />
      </Field>
      <Field label="Stage">
        <Select value={idea.stage} onChange={(event) => setIdea({ ...idea, stage: event.target.value as IdeaStage })} className="w-40">
          {IDEA_STAGES.map((stage) => <option key={stage} value={stage}>{stage}</option>)}
        </Select>
      </Field>
    </FormDialog>
  );
}
