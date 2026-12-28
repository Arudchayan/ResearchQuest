import { useEffect, useState } from "react";

import type { useIdeas } from "../../hooks/useIdeas";
import { useStillOpen } from "../../hooks/useStillOpen";
import { dropEntry, keepEntry, keptEntries } from "../../lib/keptEntry";
import { UnsavedForm } from "../../lib/unsavedText";
import { useAppStore } from "../../store/appStore";
import type { Idea, IdeaStage } from "../../types/database";
import { Field } from "../ui/Field";
import { FormDialog } from "../ui/FormDialog";
import { Select, Textarea } from "../ui/input";
import { EMPTY_IDEA, ideaTextProblem } from "./ideaEdit";
import { StageOptions } from "./StageOptions";

interface CaptureProps {
  onClose: () => void;
  onCreate: ReturnType<typeof useIdeas>["createIdea"];
  onCreated: (idea: Idea) => void;
  onCloseAutoFocus: (event: Event) => void;
}

/** Writes down a new idea. */
export function IdeaCaptureDialog({ isOpen, ...props }: CaptureProps & { isOpen: boolean }) {
  return isOpen && <Capture {...props} />;
}

function Capture({ onClose, onCreate, onCreated, onCloseAutoFocus }: CaptureProps) {
  const userId = useAppStore((state) => state.user?.id);
  const [kept] = useState(() => keptEntries(userId, "idea", EMPTY_IDEA)[0]);
  const [idea, setIdea] = useState(kept?.entry ?? EMPTY_IDEA);
  const [saving, setSaving] = useState(false);
  const open = useStillOpen();
  const title = idea.title.trim();
  const titleProblem = title ? ideaTextProblem("title", idea.title) : undefined;
  const descriptionProblem = ideaTextProblem("description", idea.description);
  const incomplete = !title || Boolean(titleProblem ?? descriptionProblem);

  // From here on the form holds it.
  useEffect(() => { if (kept) dropEntry(kept); }, [kept]);

  /** False while the idea is still only in the form. */
  const create = async () => {
    if (incomplete || saving) return false;
    setSaving(true);
    const created = await onCreate(idea).finally(() => setSaving(false));
    if (!created) return false;
    if (open.current) onCreated(created);
    return true;
  };
  return (
    <FormDialog
      isOpen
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
      <UnsavedForm
        form={title || idea.description.trim()
          ? { label: `new idea “${title || "Untitled"}”`, save: create, putAway: () => keepEntry(userId, "idea", idea) }
          : null}
      />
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
        <Select value={idea.stage} onChange={(event) => setIdea({ ...idea, stage: event.target.value as IdeaStage })} className="w-40 max-w-full">
          <StageOptions />
        </Select>
      </Field>
    </FormDialog>
  );
}
