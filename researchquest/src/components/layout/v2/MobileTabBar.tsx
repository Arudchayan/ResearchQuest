import { useDialogFocusReturn } from "../../../hooks/useDialogFocusReturn";
import { Fragment, useEffect, useState } from "react";
import type { MouseEvent } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { BookOpen, Check, FileText, Lightbulb, Plus, SquareCheck, X } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { useNotes } from "../../../hooks/useNotes";
import { composePath } from "../../../lib/composeIntent";
import type { AppView } from "../../../lib/router";
import { navigateToView, pathForView } from "../../../lib/softNavigation";
import { cn } from "../../../lib/utils";
import { useAppStore } from "../../../store/appStore";
import { libraryItems, planItems } from "./navigation";

const composerPaths = { ideas: "/ideas", tasks: "/tasks" } as const;

const createItems = [
  { id: "notes", label: "New Note", icon: FileText },
  { id: "ideas", label: "New Idea", icon: Lightbulb },
  { id: "tasks", label: "New Task", icon: SquareCheck },
] as const;

type CreateView = (typeof createItems)[number]["id"];
type Sheet = "add" | "library";

const tabClass =
  "flex min-h-11 flex-col items-center justify-center gap-1 rounded-sm text-caption font-medium transition-colors focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:-outline-offset-2";
const sheetItemClass =
  "flex min-h-11 w-full items-center gap-3 rounded-control px-3 py-2 text-small font-medium text-text-secondary hover:bg-bg-base hover:text-text-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:-outline-offset-2";
const activeClass = "bg-primary-50 text-primary-500";

export function MobileTabBar({ recoveringRoute = false }: { recoveringRoute?: boolean }) {
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const activeSheet = recoveringRoute && sheet === "add" ? null : sheet;
  useEffect(() => {
    if (recoveringRoute) setSheet((value) => value === "add" ? null : value);
  }, [recoveringRoute]);
  const [creating, setCreating] = useState<CreateView | null>(null);
  const [createFailed, setCreateFailed] = useState(false);
  const sheetFocus = useDialogFocusReturn();
  const { currentView, isMobileSidebarOpen, setIsMobileSidebarOpen, userId } =
    useAppStore(useShallow((state) => ({
      currentView: state.currentView,
      isMobileSidebarOpen: state.isMobileSidebarOpen,
      setIsMobileSidebarOpen: state.setIsMobileSidebarOpen,
      userId: state.user?.id,
    })));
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
    setIsMobileSidebarOpen(false);
    setSheet(null);
    navigateToView(view);
  };

  const create = async (view: CreateView) => {
    if (creating) return;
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
      <nav
        aria-label="Primary"
        className="fixed inset-x-0 bottom-0 z-30 min-h-12 border-t border-border-subtle bg-bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden"
        inert={isMobileSidebarOpen || undefined}
      >
        <div className={cn("grid min-h-12 items-center px-2", recoveringRoute ? "grid-cols-4" : "grid-cols-5")}>
          {planItems.map((tab) => (
            <Fragment key={tab.id}>
              <a
                href={pathForView(tab.id)}
                onClick={(event) => followLink(event, tab.id)}
                className={cn(tabClass, !recoveringRoute && currentView === tab.id ? activeClass : "text-text-secondary hover:bg-bg-elevated")}
                aria-current={!recoveringRoute && currentView === tab.id ? "page" : undefined}
              >
                <tab.icon className="h-5 w-5" aria-hidden="true" />
                {tab.id === "focus" ? "Focus" : tab.label}
              </a>
              {tab.id === "tasks" && !recoveringRoute && (
                <button
                  type="button"
                  onClick={(event) => openSheet("add", event)}
                  aria-label="Quick add"
                  aria-haspopup="dialog"
                  aria-expanded={sheet === "add"}
                  className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-primary-500 text-bg-base shadow-md focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
                >
                  <Plus className="h-5 w-5" aria-hidden="true" />
                </button>
              )}
            </Fragment>
          ))}
          <button
            type="button"
            onClick={(event) => openSheet("library", event)}
            aria-haspopup="dialog"
            aria-expanded={activeSheet === "library"}
            className={cn(tabClass, libraryActive ? activeClass : "text-text-secondary hover:bg-bg-elevated")}
          >
            <BookOpen className="h-5 w-5" aria-hidden="true" />
            Library
          </button>
        </div>
      </nav>

      {activeSheet && (
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-overlay lg:hidden" />
          <Dialog.Content
            aria-modal="true"
            aria-describedby={undefined}
            onCloseAutoFocus={sheetFocus.restore}
            className="fixed inset-x-0 bottom-0 z-50 mx-auto max-h-[calc(100dvh-1rem)] w-full max-w-md overflow-y-auto overscroll-contain rounded-t-xl border-x border-t border-border-subtle bg-bg-elevated p-4 pb-[calc(env(safe-area-inset-bottom)+1rem)] shadow-lg lg:hidden"
          >
            <Dialog.Title className="pr-12 font-serif text-lg font-bold text-text-primary">{title}</Dialog.Title>
            <div className="mt-4 space-y-1">
              {activeSheet === "add" ? createItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-disabled={creating !== null || undefined}
                  onClick={() => void create(item.id)}
                  className={cn(sheetItemClass, "aria-disabled:opacity-60")}
                >
                  <item.icon className="h-4 w-4 text-primary-500" aria-hidden="true" />
                  {item.label}
                </button>
              )) : libraryItems.map((item) => (
                <a
                  key={item.id}
                  href={pathForView(item.id)}
                  onClick={(event) => followLink(event, item.id)}
                  aria-current={!recoveringRoute && currentView === item.id ? "page" : undefined}
                  className={cn(sheetItemClass, !recoveringRoute && currentView === item.id && activeClass)}
                >
                  <item.icon className="h-4 w-4 text-primary-500" aria-hidden="true" />
                  {item.label}
                  {!recoveringRoute && currentView === item.id && <Check className="ml-auto h-4 w-4" aria-hidden="true" />}
                </a>
              ))}
            </div>
            {creating && <p role="status" className="px-3 pt-2 text-small text-text-secondary">Creating…</p>}
            {createFailed && <p role="alert" className="px-3 pt-2 text-small text-destructive">Couldn’t create the item. Try again.</p>}
            <Dialog.Close
              aria-label={activeSheet === "add" ? "Close quick add" : "Close library"}
              aria-disabled={creating !== null || undefined}
              className="absolute right-4 top-2 inline-flex min-h-11 min-w-11 items-center justify-center rounded-control text-text-secondary hover:bg-bg-base focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </Dialog.Close>
          </Dialog.Content>
        </Dialog.Portal>
      )}
    </Dialog.Root>
  );
}
