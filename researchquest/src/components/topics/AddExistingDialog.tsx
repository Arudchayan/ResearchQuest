import * as Dialog from "@radix-ui/react-dialog";
import { useEffect, useState } from "react";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { logger } from "../../utils/logger";
import {
  connectedItemTitle,
  searchExistingItems,
  type ConnectedItem,
  type ConnectedKind,
  type ExistingCandidate,
} from "../../lib/topicConnectedWork";

const SEARCH_DEBOUNCE_MS = 200;

const KIND_LABELS: Record<ConnectedKind, { plural: string; singular: string }> = {
  notes: { plural: "notes", singular: "note" },
  papers: { plural: "papers", singular: "paper" },
  ideas: { plural: "ideas", singular: "idea" },
};

interface Props {
  kind: ConnectedKind;
  topicId: string;
  topicName: string;
  userId: string;
  onClose: () => void;
  /** Links the item to the topic; resolves true when the link was saved. */
  onAttach: (kind: ConnectedKind, item: ConnectedItem) => Promise<boolean>;
}

/** Search the user's existing notes, papers or ideas and attach them to the topic. */
export function AddExistingDialog({ kind, topicId, topicName, userId, onClose, onAttach }: Props) {
  const { plural, singular } = KIND_LABELS[kind];
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<ExistingCandidate[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attaching, setAttaching] = useState<string | null>(null);
  const [attached, setAttached] = useState<ReadonlySet<string>>(() => new Set());

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      searchExistingItems(kind, topicId, userId, query).then(
        (found) => {
          if (!active) return;
          setResults(found);
          setError(null);
        },
        (failure: unknown) => {
          if (!active) return;
          logger.error("Failed to search existing items", failure);
          setResults(null);
          setError(failure instanceof Error ? failure.message : "Search failed.");
        },
      );
    }, query ? SEARCH_DEBOUNCE_MS : 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [kind, query, topicId, userId]);

  async function attach(item: ConnectedItem) {
    if (attaching) return;
    setAttaching(item.id);
    try {
      if (await onAttach(kind, item)) {
        setAttached((previous) => new Set(previous).add(item.id));
      }
    } finally {
      setAttaching(null);
    }
  }

  return (
    <Dialog.Root open onOpenChange={(next) => { if (!next) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-modal-stacked bg-overlay" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-modal-stacked flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 -translate-y-1/2 flex-col gap-4 overflow-y-auto rounded-surface border border-border-moderate bg-bg-surface p-4 shadow-lg sm:p-6">
          <div>
            <Dialog.Title className="text-lg font-semibold text-text-primary">
              Add existing {plural}
            </Dialog.Title>
            <Dialog.Description className="text-small text-text-secondary">
              Search your {plural} by name and link them to {topicName}.
            </Dialog.Description>
          </div>
          <Input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={`Search ${plural} by name…`}
            aria-label={`Search existing ${plural}`}
          />
          <div aria-live="polite">
            {error ? (
              <p role="alert" className="text-small text-destructive">
                Could not search {plural}. {error}
              </p>
            ) : results === null ? (
              <p role="status" className="text-small text-text-secondary">Searching…</p>
            ) : results.length === 0 ? (
              <p className="text-small text-text-secondary">No {plural} match.</p>
            ) : (
              <ul className="space-y-2">
                {results.map(({ item, linked }) => {
                  const title = connectedItemTitle(kind, item);
                  const isLinked = linked || attached.has(item.id);
                  return (
                    <li
                      key={item.id}
                      className="flex items-center justify-between gap-3 rounded-md bg-bg-elevated px-4 py-2"
                    >
                      <span className="min-w-0 text-small font-medium text-text-primary line-clamp-2">
                        {title}
                      </span>
                      {isLinked ? (
                        <span className="shrink-0 text-caption text-text-secondary">Linked</span>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={attaching !== null}
                          aria-label={`Add ${title} to ${topicName}`}
                          onClick={() => void attach(item)}
                        >
                          Add {singular}
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          <div className="flex justify-end">
            <Dialog.Close asChild>
              <Button type="button" variant="secondary">Done</Button>
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
