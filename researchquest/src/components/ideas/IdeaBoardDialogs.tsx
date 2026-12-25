import { useRef, useState } from "react";
import { ArrowLeft, X } from "lucide-react";
import * as Dialog from "@radix-ui/react-dialog";
import type { Idea, IdeaStage } from "../../types/database";
import { IDEA_STAGES } from "./ideaStages";
import { IdeaFieldLimit } from "./IdeaFieldLimit";
import { IDEA_DESCRIPTION_MAX_LENGTH, IDEA_TITLE_MAX_LENGTH } from "../../lib/ideaLimits";
import { IdeaDetailView } from "../entities/IdeaDetailView";
import { Button } from "../ui/button";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import type { IdeaBoardActions } from "./useIdeaBoardActions";

interface IdeaDetailsProps {
  selectedIdea: Idea | null;
  setSelectedIdea: (idea: Idea | null) => void;
  updateIdea: IdeaBoardActions["updateIdea"];
  handleDeleteWithUndo: IdeaBoardActions["handleDeleteWithUndo"];
}

export function IdeaBoardDetails({
  selectedIdea,
  setSelectedIdea,
  updateIdea,
  handleDeleteWithUndo,
}: IdeaDetailsProps) {
  const lastFocusedBeforeDetailRef = useRef<Element | null>(null);

  // Keep the desktop board interactive alongside this non-modal drawer.
  return (
    <Dialog.Root
      open={!!selectedIdea}
      modal={false}
      onOpenChange={(open) => {
        if (!open) setSelectedIdea(null);
      }}
    >
      {selectedIdea && (
        <Dialog.Content
          aria-describedby={undefined}
          onEscapeKeyDown={(event) => {
            // The close may be held back by the unsaved-edits question.
            event.preventDefault();
            setSelectedIdea(null);
          }}
          onOpenAutoFocus={() => {
            // Non-modal Radix dialogs don't guarantee focus placement;
            // remember the opener so close can restore it.
            lastFocusedBeforeDetailRef.current = document.activeElement;
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const opener = lastFocusedBeforeDetailRef.current;
            if (opener instanceof HTMLElement) opener.focus();
            lastFocusedBeforeDetailRef.current = null;
          }}
          onInteractOutside={(event) => {
            if (
              typeof window !== "undefined" &&
              window.matchMedia("(min-width: 1024px)").matches
            ) {
              event.preventDefault();
              return;
            }
            setSelectedIdea(null);
          }}
          className="absolute inset-0 z-20 flex h-full min-h-0 w-full flex-col border-l-0 border-border-subtle bg-bg-surface shadow-lg lg:relative lg:inset-auto lg:w-[450px] lg:border-l"
        >
          <div className="flex items-center justify-between border-b border-border-subtle p-4">
            <div className="flex items-center gap-3">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setSelectedIdea(null)}
                className="-ml-2 rounded-full lg:hidden"
                aria-label="Back to board"
              >
                <ArrowLeft aria-hidden="true" />
              </Button>
              <Dialog.Title className="font-semibold text-text-primary">
                Idea Details
              </Dialog.Title>
            </div>
            <Dialog.Close asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Close details"
                className="hidden rounded-full lg:inline-flex"
              >
                <X aria-hidden="true" />
              </Button>
            </Dialog.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-4">
            <IdeaDetailView
              key={selectedIdea.id}
              idea={selectedIdea}
              onUpdate={updateIdea}
              onDelete={handleDeleteWithUndo}
            />
          </div>
        </Dialog.Content>
      )}
    </Dialog.Root>
  );
}

const IDEA_TEMPLATES = [
  { id: "hypothesis", label: "Hypothesis", text: "Research question:\nPrediction:\nEvidence that would support it:\nEvidence that would challenge it:\nNext test:" },
  { id: "replication", label: "Replication", text: "Original finding:\nVariables and controls:\nPlanned replication:\nSuccess criteria:\nLikely limitations:" },
  { id: "methods", label: "Method comparison", text: "Research goal:\nMethods to compare:\nData and assumptions:\nEvaluation criteria:\nTrade-offs and next steps:" },
] as const;

function appendTemplate(description: string, template: string) {
  return description ? `${description}\n\n${template}` : template;
}

interface CreateDialogProps {
  isCreateDialogOpen: boolean;
  setIsCreateDialogOpen: (open: boolean) => void;
  createIdea: IdeaBoardActions["createIdea"];
  onCloseAutoFocus: (event: Event) => void;
}

export function IdeaBoardCreateDialog({
  isCreateDialogOpen,
  setIsCreateDialogOpen,
  createIdea,
  onCloseAutoFocus,
}: CreateDialogProps) {
  const [newIdeaTitle, setNewIdeaTitle] = useState("");
  const [newIdeaDesc, setNewIdeaDesc] = useState("");
  const [newIdeaStage, setNewIdeaStage] = useState<IdeaStage>("Seed");
  const [isCreating, setIsCreating] = useState(false);
  const [templateId, setTemplateId] = useState("");
  const template = IDEA_TEMPLATES.find(({ id }) => id === templateId);
  const templateFits = template && appendTemplate(newIdeaDesc, template.text).trim().length <= IDEA_DESCRIPTION_MAX_LENGTH;

  const insertTemplate = () => {
    if (!template || !templateFits || isCreating) return;
    setNewIdeaDesc((current) => {
      const next = appendTemplate(current, template.text);
      return next.trim().length <= IDEA_DESCRIPTION_MAX_LENGTH ? next : current;
    });
    setTemplateId("");
  };

  const overLimit =
    newIdeaTitle.trim().length > IDEA_TITLE_MAX_LENGTH ||
    newIdeaDesc.trim().length > IDEA_DESCRIPTION_MAX_LENGTH;

  const handleCreate = async () => {
    if (!newIdeaTitle.trim() || overLimit || isCreating) return;
    setIsCreating(true);
    try {
      const idea = await createIdea({
        title: newIdeaTitle,
        description: newIdeaDesc,
        stage: newIdeaStage,
      });
      if (idea) {
        setNewIdeaTitle("");
        setNewIdeaDesc("");
        setNewIdeaStage("Seed");
        setTemplateId("");
        setIsCreateDialogOpen(false);
      }
    } finally {
      setIsCreating(false);
    }
  };

  return (
    <Dialog.Root open={isCreateDialogOpen} onOpenChange={setIsCreateDialogOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-overlay bg-overlay backdrop-blur-xs animate-fade-in" />
        <Dialog.Content
          className="fixed left-1/2 top-1/2 z-modal max-h-[calc(100dvh-1rem)] w-11/12 overflow-y-auto overscroll-contain max-w-lg -translate-x-1/2 -translate-y-1/2 rounded-surface border border-border-subtle bg-bg-surface p-6 shadow-lg focus:outline-hidden animate-slide-in"
          aria-describedby={undefined}
          onCloseAutoFocus={onCloseAutoFocus}
        >
          <Dialog.Title className="mb-4 font-serif text-subtitle font-bold text-text-primary">
            Capture New Idea
          </Dialog.Title>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void handleCreate();
            }}
            className="space-y-4"
            aria-busy={isCreating}
          >
            <div>
              <label
                htmlFor="create-idea-title"
                className="mb-1 block text-small font-medium text-text-primary"
              >
                Title
              </label>
              <input
                id="create-idea-title"
                autoFocus
                className="w-full rounded-control border border-border-subtle bg-bg-base px-4 py-2 text-body text-text-primary placeholder:text-text-tertiary outline-hidden focus:ring-2 focus:ring-focus disabled:cursor-not-allowed disabled:opacity-60"
                placeholder="e.g. Quantum Entanglement in Biology"
                value={newIdeaTitle}
                onChange={(e) => setNewIdeaTitle(e.target.value)}
                aria-describedby="create-idea-title-limit"
                aria-invalid={newIdeaTitle.trim().length > IDEA_TITLE_MAX_LENGTH}
                disabled={isCreating}
              />
              <IdeaFieldLimit
                id="create-idea-title-limit"
                value={newIdeaTitle}
                max={IDEA_TITLE_MAX_LENGTH}
              />
            </div>
            <div>
              <label htmlFor="create-idea-template" className="mb-1 block text-small font-medium text-text-primary">
                Research template (optional)
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  id="create-idea-template"
                  value={templateId}
                  onChange={(event) => setTemplateId(event.target.value)}
                  disabled={isCreating}
                  aria-describedby="create-idea-template-hint"
                  className="min-w-0 flex-1 rounded-control border border-border-subtle bg-bg-base px-3 py-2 text-small text-text-primary focus:ring-2 focus:ring-focus"
                >
                  <option value="">Choose a template</option>
                  {IDEA_TEMPLATES.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
                </select>
                <Button type="button" variant="outline" onClick={insertTemplate} disabled={!templateFits || isCreating}>
                  Insert template
                </Button>
              </div>
              <p id="create-idea-template-hint" className="mt-1 text-caption text-text-secondary">
                {template && !templateFits
                  ? "Shorten the description to fit this template."
                  : "Adds editable prompts to the description without replacing your writing."}
              </p>
            </div>
            <div>
              <label
                htmlFor="create-idea-description"
                className="mb-1 block text-small font-medium text-text-primary"
              >
                Description
              </label>
              <textarea
                id="create-idea-description"
                className="h-32 w-full resize-none rounded-control border border-border-subtle bg-bg-base px-4 py-2 text-body text-text-primary placeholder:text-text-tertiary outline-hidden focus:ring-2 focus:ring-focus disabled:cursor-not-allowed disabled:opacity-60"
                placeholder="Briefly describe your hypothesis..."
                value={newIdeaDesc}
                onChange={(e) => setNewIdeaDesc(e.target.value)}
                aria-describedby="create-idea-description-limit"
                aria-invalid={newIdeaDesc.trim().length > IDEA_DESCRIPTION_MAX_LENGTH}
                disabled={isCreating}
              />
              <IdeaFieldLimit
                id="create-idea-description-limit"
                value={newIdeaDesc}
                max={IDEA_DESCRIPTION_MAX_LENGTH}
              />
            </div>
            <div>
              <label
                htmlFor="create-idea-stage"
                className="mb-1 block text-small font-medium text-text-primary"
              >
                Starting stage (optional)
              </label>
              <select
                id="create-idea-stage"
                value={newIdeaStage}
                onChange={(e) => setNewIdeaStage(e.target.value as IdeaStage)}
                disabled={isCreating}
                className="w-full rounded-control border border-border-subtle bg-bg-base px-3 py-2 text-body text-text-primary outline-hidden focus:ring-2 focus:ring-focus disabled:cursor-not-allowed disabled:opacity-60"
              >
                {IDEA_STAGES.map(({ id, label }) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex justify-end gap-3 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsCreateDialogOpen(false)}
                disabled={isCreating}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={!newIdeaTitle.trim() || overLimit || isCreating}
              >
                {isCreating ? "Creating…" : "Create Idea"}
              </Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

type DeleteDialogProps = Pick<
  IdeaBoardActions,
  "ideaToDelete" | "setIdeaToDelete" | "isDeleting" | "confirmDelete"
>;

export function IdeaBoardDeleteDialog({
  ideaToDelete,
  setIdeaToDelete,
  isDeleting,
  confirmDelete,
}: DeleteDialogProps) {
  return (
    <ConfirmDialog
      isOpen={Boolean(ideaToDelete)}
      onClose={() => {
        if (!isDeleting) {
          setIdeaToDelete(null);
        }
      }}
      onConfirm={() => {
        void confirmDelete();
      }}
      title="Delete idea"
      message={`Are you sure you want to delete "${ideaToDelete?.title || "Untitled Idea"}"? You can undo for a short time after deleting.`}
      confirmText="Delete"
      cancelText="Cancel"
      isLoading={isDeleting}
    />
  );
}
