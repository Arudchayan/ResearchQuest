import { useDialogFocusReturn } from "../../hooks/useDialogFocusReturn";
import * as Dialog from "@radix-ui/react-dialog";
import { X, Keyboard } from "lucide-react";
import { useState, useEffect, useRef, useCallback } from "react";
import { useAppStore } from "../../store/appStore";
import type { AppView } from "../../lib/router";
import { navigateToView } from "../../lib/softNavigation";

interface ShortcutItem {
  keys: string[];
  description: string;
}

interface ShortcutSection {
  title: string;
  shortcuts: ShortcutItem[];
}

const NAVIGATION_SHORTCUTS: Record<string, { view: AppView; url: string }> = {
  "1": { view: "dashboard", url: "/" },
  "2": { view: "notes", url: "/notes" },
  "3": { view: "papers", url: "/papers" },
  "4": { view: "ideas", url: "/ideas" },
  "5": { view: "tasks", url: "/tasks" },
  "6": { view: "focus", url: "/focus" },
  "7": { view: "topics", url: "/topics" },
  "8": { view: "feeds", url: "/feeds" },
};

const isMac =
  typeof window !== "undefined" && typeof window.navigator !== "undefined"
    ? /Mac|iPod|iPhone|iPad/.test(window.navigator.platform)
    : false;

const META_KEY = isMac ? "Cmd" : "Ctrl";
const META_SYMBOL = isMac ? "⌘" : "Ctrl";

const SHORTCUTS: ShortcutSection[] = [
  {
    title: "General",
    shortcuts: [
      { keys: [META_KEY, "K"], description: "Open Command Palette (works in editors)" },
      { keys: ["?"], description: "Show Keyboard Shortcuts" },
      { keys: ["/"], description: "Open Command Palette (Search)" },
      { keys: [META_KEY, "."], description: "Toggle Context Panel" },
    ],
  },
  {
    title: "Editor",
    shortcuts: [
      { keys: [META_KEY, "B"], description: "Bold" },
      { keys: [META_KEY, "I"], description: "Italic" },
      { keys: [META_KEY, "Shift", "C"], description: "Inline Code" },
      { keys: [META_KEY, "Shift", "L"], description: "Bulleted List" },
      { keys: [META_KEY, "Shift", "K"], description: "Insert Link" },
      { keys: [META_KEY, "Shift", "E"], description: "Edit View" },
      { keys: [META_KEY, "Shift", "S"], description: "Split View" },
      { keys: [META_KEY, "Shift", "P"], description: "Preview View" },
    ],
  },
  {
    title: "Global Navigation",
    shortcuts: [
      { keys: [META_KEY, "Alt", "1"], description: "Go to Today" },
      { keys: [META_KEY, "Alt", "2"], description: "Go to Notes" },
      { keys: [META_KEY, "Alt", "3"], description: "Go to Papers" },
      { keys: [META_KEY, "Alt", "4"], description: "Go to Ideas" },
      { keys: [META_KEY, "Alt", "5"], description: "Go to Tasks" },
      { keys: [META_KEY, "Alt", "6"], description: "Go to Focus" },
      { keys: [META_KEY, "Alt", "7"], description: "Go to Topics" },
      { keys: [META_KEY, "Alt", "8"], description: "Go to Feeds" },
    ],
  },
  {
    title: "Interface",
    shortcuts: [
      { keys: [META_KEY, "Shift", "F"], description: "Toggle Zen Mode" },
      { keys: ["Tab"], description: "Navigate Focus" },
      { keys: ["Enter"], description: "Select Item" },
      { keys: ["Esc"], description: "Close Dialogs" },
    ],
  },
];

export function ShortcutsDialog() {
  const { remember, restore } = useDialogFocusReturn();
  const [open, setOpen] = useState(false);
  // The document listener must see an open/close immediately, even when
  // another keydown arrives before React commits the modal.
  const openRef = useRef(false);
  const changeOpen = useCallback((next: boolean) => {
    openRef.current = next;
    setOpen(next);
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Leave composing text (including the legacy IME keycode), AltGr,
      // repeats and events already consumed by an editor to their owner.
      if (e.defaultPrevented || e.isComposing || e.keyCode === 229 ||
          e.repeat || e.getModifierState("AltGraph")) return;
      const isMod = e.metaKey || e.ctrlKey;
      const isHelp = e.key === "?" && !isMod && !e.altKey;

      // While help is open, only its own deliberate toggle belongs here.
      // Radix retains Escape, focus trapping and close/focus restoration.
      if (openRef.current && !isHelp) return;

      // Global Navigation (Mod+Alt+1-8)
      if (isMod && e.altKey && !e.shiftKey) {
        const destination = NAVIGATION_SHORTCUTS[e.key];

        if (destination) {
          e.preventDefault();

          const {
            setSelectedNote,
            setSelectedPaper,
            setSelectedIdea,
            setSelectedTopic,
          } = useAppStore.getState();

          // Clear selections when switching main views
          if (destination.view !== "notes") setSelectedNote(null);
          if (destination.view !== "papers") setSelectedPaper(null);
          if (destination.view !== "ideas") setSelectedIdea(null);
          if (destination.view !== "topics") setSelectedTopic(null);

          navigateToView(destination.view, destination.url);
          return;
        }
      }

      // Ignore if typing in an input for other shortcuts
      const target = e.target;
      const isEditableElement =
        target instanceof HTMLElement &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable ||
          target.getAttribute("contenteditable") === "true" ||
          target.getAttribute("contenteditable") === "");

      if (isEditableElement) return;

      if (isMod && (e.key === "e" || e.key === "E") && !e.shiftKey && !e.altKey) {
        const { currentView } = useAppStore.getState();
        const exportCapable =
          currentView === "notes" ||
          currentView === "papers" ||
          currentView === "ideas" ||
          currentView === "tasks" ||
          currentView === "topics";
        if (exportCapable) {
          e.preventDefault();
          document.dispatchEvent(new CustomEvent("export-current-view"));
          return;
        }
      }

      if (isHelp) {
        e.preventDefault();
        if (!openRef.current) remember();
        changeOpen(!openRef.current);
      }
    };

    const handleCustomEvent = (event: Event) => {
      if (openRef.current) return;
      remember(event instanceof CustomEvent && event.detail instanceof HTMLElement ? event.detail : document.activeElement);
      changeOpen(true);
    };

    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("open-shortcuts-help", handleCustomEvent);

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("open-shortcuts-help", handleCustomEvent);
    };
  }, [changeOpen, remember]);

  return (
    <Dialog.Root open={open} onOpenChange={changeOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-black/50 backdrop-blur-xs z-50 animate-fade-in" />
        <Dialog.Content
          className="fixed left-[50%] top-[50%] z-50 flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-xl translate-x-[-50%] translate-y-[-50%] flex-col overflow-hidden rounded-surface border border-border-subtle bg-bg-surface p-0 shadow-lg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus animate-slide-in"
          aria-describedby={undefined}
          onCloseAutoFocus={restore}
        >
          <div className="flex items-center justify-between p-4 border-b border-border-subtle bg-bg-elevated/50">
            <div className="flex items-center gap-2">
              <Keyboard className="w-5 h-5 text-primary-500" />
              <Dialog.Title className="text-lg font-semibold text-text-primary">
                Keyboard Shortcuts
              </Dialog.Title>
            </div>
            <Dialog.Close
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full transition-colors hover:bg-bg-elevated focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
              aria-label="Close dialog"
            >
              <X className="w-5 h-5 text-text-tertiary" aria-hidden="true" />
            </Dialog.Close>
          </div>

          <div className="flex-1 overflow-y-auto p-6 space-y-8">
            {SHORTCUTS.map((section) => (
              <div key={section.title} className="space-y-4">
                <h3 className="text-sm font-semibold text-text-secondary uppercase tracking-wider">
                  {section.title}
                </h3>
                <div className="grid gap-3">
                  {section.shortcuts.map((shortcut, index) => (
                    <div
                      key={index}
                      className="flex items-center justify-between group"
                    >
                      <span className="text-sm text-text-primary group-hover:text-primary-600 transition-colors">
                        {shortcut.description}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {shortcut.keys.map((key, kIndex) => (
                          <kbd
                            key={kIndex}
                            className="inline-flex items-center justify-center h-6 min-w-[24px] px-1.5 text-[11px] font-bold text-text-secondary bg-bg-elevated border border-border-subtle rounded shadow-sm font-mono"
                          >
                            {key === META_KEY ? (
                              <span className="text-xs">{META_SYMBOL}</span>
                            ) : (
                              key
                            )}
                          </kbd>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <div className="p-4 border-t border-border-subtle bg-bg-elevated/30 text-center">
            <p className="text-xs text-text-tertiary">
              Tip: Press{" "}
              <kbd className="font-mono font-bold text-text-secondary">?</kbd>{" "}
              anywhere to open this dialog.
            </p>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
