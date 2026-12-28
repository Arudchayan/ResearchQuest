import { Fragment, useEffect, useState } from "react";
import type { MouseEvent } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { BookOpen, FileText, Lightbulb, Plus, SquareCheck, X } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { useDialogFocusReturn } from "../../../hooks/useDialogFocusReturn";
import { useNotes } from "../../../hooks/useNotes";
import { composePath } from "../../../lib/composeIntent";
import { requestAddPaper } from "../../../lib/paperShareTarget";
import type { AppView } from "../../../lib/router";
import { navigateToView, pathForView } from "../../../lib/softNavigation";
import { cn } from "../../../lib/utils";
import { useAppStore } from "../../../store/appStore";
import { Button } from "../../ui/button";
import { libraryItems, planItems } from "./navigation";
import { useNavCounts } from "./useNavCounts";

const composerPaths = { ideas: "/ideas", tasks: "/tasks" } as const;

const createItems = [
  { id: "papers", label: "Add paper", icon: BookOpen },
  { id: "notes", label: "New note", icon: FileText },
  { id: "ideas", label: "New idea", icon: Lightbulb },
  { id: "tasks", label: "New task", icon: SquareCheck },
] as const;

type CreateView = (typeof createItems)[number]["id"];
type Sheet = "add" | "library";

const tabClass = "relative flex min-h-[52px] flex-col items-center justify-center gap-0.5 text-caption -outline-offset-2";
// A border, not a fill, so the current tab survives high-contrast modes.
const activeTab = "font-semibold text-primary-500 before:absolute before:inset-x-3 before:top-0 before:border-t-2 before:border-primary-500";
const sheetItemClass =
  "relative flex min-h-11 w-full items-center gap-3 overflow-hidden rounded-control px-3 text-left -outline-offset-2 hover:bg-bg-elevated aria-disabled:opacity-50";

export function MobileTabBar({ recoveringRoute = false }: { recoveringRoute?: boolean }) {
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const activeSheet = recoveringRoute && sheet === "add" ? null : sheet;
  useEffect(() => {
    if (recoveringRoute) setSheet((value) => value === "add" ? null : value);
  }, [recoveringRoute]);
  const [creating, setCreating] = useState<CreateView | null>(null);
  const [createFailed, setCreateFailed] = useState(false);
  const sheetFocus = useDialogFocusReturn();
  const { currentView, userId } = useAppStore(useShallow((state) => ({
    currentView: state.currentView,
    userId: state.user?.id,
  })));
  const counts = useNavCounts();
  const { createNote } = useNotes(userId);

  useEffect(() => {
    if (!sheet) return;
    const desktop = window.matchMedia("(min-width: 1024px)");
    const closeOnDesktop = () => {
      if (desktop.matches) setSheet(null);
    };
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, [sheet]);

  const openSheet = (nextSheet: Sheet, event: MouseEvent<HTMLButtonElement>) => {
    sheetFocus.remember(event.currentTarget);
    setCreateFailed(false);
    setSheet(nextSheet);
  };

  const followLink = (event: MouseEvent<HTMLAnchorElement>, view: AppView) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    setSheet(null);
    navigateToView(view);
  };

  const create = async (view: CreateView) => {
    if (creating) return;
    if (view === "papers") {
      sheetFocus.remember(null);
      setSheet(null);
      navigateToView("papers");
      requestAddPaper();
      return;
    }
    if (view === "ideas" || view === "tasks") {
      // Open the view's own composer so the user can name or cancel the item.
      sheetFocus.remember(null);
      setSheet(null);
      navigateToView(view, composePath(composerPaths[view]));
      return;
    }
    setCreating(view);
    setCreateFailed(false);
    const { setSelectedNote } = useAppStore.getState();
    try {
      const item = await createNote({ markdown_body: "" });
      if (item) setSelectedNote(item);
      if (!item) {
        setCreateFailed(true);
        return;
      }
      navigateToView("notes", pathForView("notes", item.id));
      setSheet(null);
    } catch {
      setCreateFailed(true);
    } finally {
      setCreating(null);
    }
  };

  const title = activeSheet === "add" ? "Quick add" : "Library";
  const libraryActive = !recoveringRoute && libraryItems.some(({ id }) => id === currentView);

  return (
    <Dialog.Root open={activeSheet !== null} onOpenChange={(open) => {
      if (!open && !creating) setSheet(null);
    }}>
      <nav aria-label="Primary" className="shrink-0 border-t border-border-subtle bg-bg-base pb-[env(safe-area-inset-bottom)] lg:hidden">
        <div className={cn("grid items-center", recoveringRoute ? "grid-cols-4" : "grid-cols-[1fr_1fr_auto_1fr_1fr]")}>
          {planItems.map((tab) => {
            const current = !recoveringRoute && currentView === tab.id;
            return (
              <Fragment key={tab.id}>
                <a
                  href={pathForView(tab.id)}
                  onClick={(event) => followLink(event, tab.id)}
                  className={cn(tabClass, current ? activeTab : "text-text-secondary")}
                  aria-current={current ? "page" : undefined}
                >
                  <tab.icon className="size-5" aria-hidden="true" />
                  {tab.label}
                </a>
                {tab.id === "tasks" && !recoveringRoute && (
                  <button
                    type="button"
                    onClick={(event) => openSheet("add", event)}
                    aria-label="Quick add"
                    aria-haspopup="dialog"
                    aria-expanded={sheet === "add"}
                    className="control-square inline-flex items-center justify-center rounded-full border border-transparent bg-primary-500 text-bg-base hover:bg-primary-600"
                  >
                    <Plus aria-hidden="true" className="size-4" />
                  </button>
                )}
              </Fragment>
            );
          })}
          <button
            type="button"
            onClick={(event) => openSheet("library", event)}
            aria-haspopup="dialog"
            aria-expanded={activeSheet === "library"}
            className={cn(tabClass, libraryActive ? activeTab : "text-text-secondary")}
          >
            <BookOpen className="size-5" aria-hidden="true" />
            Library
          </button>
        </div>
      </nav>

      {activeSheet && (
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-overlay bg-overlay animate-fade-in lg:hidden" />
          <Dialog.Content
            aria-modal="true"
            aria-describedby={undefined}
            onOpenAutoFocus={(event) => {
              // The first choice, not the close button that precedes it.
              event.preventDefault();
              (event.currentTarget as HTMLElement).querySelector<HTMLElement>("[data-sheet-item]")?.focus();
            }}
            onCloseAutoFocus={sheetFocus.restore}
            className="fixed inset-x-0 bottom-0 z-modal mx-auto max-h-[calc(100dvh-1rem)] w-full max-w-md animate-slide-in overflow-y-auto overscroll-contain rounded-t-surface bg-bg-surface p-4 pb-[calc(env(safe-area-inset-bottom)+1rem)] shadow-lg lg:hidden"
          >
            <div className="mb-2 flex items-center justify-between">
              <Dialog.Title className="px-3 text-title font-semibold">{title}</Dialog.Title>
              <Dialog.Close asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={activeSheet === "add" ? "Close quick add" : "Close library"}
                  aria-disabled={creating !== null || undefined}
                >
                  <X aria-hidden="true" />
                </Button>
              </Dialog.Close>
            </div>
            {activeSheet === "add" ? createItems.map((item) => (
              <button
                key={item.id}
                data-sheet-item=""
                type="button"
                aria-disabled={creating !== null || undefined}
                onClick={() => void create(item.id)}
                className={sheetItemClass}
              >
                <item.icon className="size-5 text-text-secondary" aria-hidden="true" />
                {item.label}
              </button>
            )) : libraryItems.map((item) => {
              const current = !recoveringRoute && currentView === item.id;
              return (
                <a
                  key={item.id}
                  data-sheet-item=""
                  href={pathForView(item.id)}
                  onClick={(event) => followLink(event, item.id)}
                  aria-current={current ? "page" : undefined}
                  className={cn(sheetItemClass, current && "current-fill font-semibold")}
                >
                  <item.icon className="size-5 text-text-secondary" aria-hidden="true" />
                  <span className="flex-1">{item.label}</span>
                  {counts[item.id] && <span aria-hidden="true" className="text-text-secondary">{counts[item.id]?.text}</span>}
                </a>
              );
            })}
            {creating && <p role="status" className="px-3 pt-2 text-small text-text-secondary">Creating…</p>}
            {createFailed && <p role="alert" className="px-3 pt-2 text-small text-destructive">Couldn’t create the item. Try again.</p>}
          </Dialog.Content>
        </Dialog.Portal>
      )}
    </Dialog.Root>
  );
}
