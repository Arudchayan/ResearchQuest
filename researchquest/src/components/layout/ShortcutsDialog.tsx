import { Fragment, useEffect, useState } from "react";

import { useDialogFocusReturn } from "../../hooks/useDialogFocusReturn";
import { askBeforeLeaving } from "../../lib/unsavedText";
import type { AppView } from "../../lib/router";
import { navigateToView } from "../../lib/softNavigation";
import { useAppStore } from "../../store/appStore";
import { Dialog, DialogContent } from "../ui/Dialog";
import { isMac } from "./v2/platform";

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

const MOD = isMac ? "⌘" : "Ctrl";

/** What a key does, and the keys: pressed together, or one or the other. */
type Shortcut = [does: string, keys: string[], join?: "or"];

const SECTIONS: readonly (readonly [title: string, shortcuts: readonly Shortcut[]])[] = [
  ["In a list", [
    ["Next row", ["↓", "J"], "or"],
    ["Previous row", ["↑", "K"], "or"],
    ["First or last row", ["Home", "End"], "or"],
    ["Open the row; once more to go into it", ["Enter"]],
    ["Pick the row while selecting", ["Space"]],
    ["Close the record and go back to its row", ["Esc"]],
  ]],
  ["Anywhere", [
    ["Search or jump to", [MOD, "K"]],
    ["Search, outside a text field", ["/"]],
    ["Keyboard shortcuts", ["?"]],
    ["Show or hide the context panel", [MOD, "."]],
    ["Zen mode", [MOD, "Shift", "F"]],
    ["Go to the latest message, for example to undo", ["Alt", "T"]],
  ]],
  ["Go to", (["Today", "Notes", "Papers", "Ideas", "Tasks", "Focus", "Topics", "Feeds"] as const)
    .map((view, index): Shortcut => [view, [MOD, "Alt", String(index + 1)]])],
  ["In the editor", [
    ["Bold", [MOD, "B"]],
    ["Italic", [MOD, "I"]],
    ["Inline code", [MOD, "Shift", "C"]],
    ["Bulleted list", [MOD, "Shift", "L"]],
    ["Insert link", [MOD, "Shift", "K"]],
    ["Edit, split or preview", [MOD, "Shift", "E, S or P"]],
    ["Insert citation", [MOD, "Shift", "R"]],
    ["Indent", ["Tab"]],
    ["Leave the note's text", ["Esc", "Tab"]],
  ]],
];

const Key = ({ children }: { children: string }) => (
  <kbd className="min-w-6 rounded-control border border-border-moderate px-1.5 text-center font-sans text-caption text-text-secondary">{children}</kbd>
);

export function ShortcutsDialog() {
  const { remember, restore } = useDialogFocusReturn();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const isMod = e.metaKey || e.ctrlKey;

      if (isMod && e.altKey) {
        const destination = NAVIGATION_SHORTCUTS[e.key];

        if (destination) {
          e.preventDefault();

          askBeforeLeaving(() => {
            const { setSelectedNote, setSelectedIdea, setSelectedTopic } = useAppStore.getState();
            // Clear selections when switching main views
            if (destination.view !== "notes") setSelectedNote(null);
            if (destination.view !== "ideas") setSelectedIdea(null);
            if (destination.view !== "topics") setSelectedTopic(null);

            navigateToView(destination.view, destination.url);
          });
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

      if (e.key === "?" && e.shiftKey) {
        e.preventDefault();
        if (!open) remember();
        setOpen(!open);
      }
    };

    const handleCustomEvent = (event: Event) => {
      if (open) return;
      remember(event instanceof CustomEvent && event.detail instanceof HTMLElement ? event.detail : document.activeElement);
      setOpen(true);
    };

    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("open-shortcuts-help", handleCustomEvent);

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("open-shortcuts-help", handleCustomEvent);
    };
  }, [open, remember]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent title="Keyboard shortcuts" size="lg" stacked onCloseAutoFocus={restore}>
        <div className="gap-x-10 sm:columns-2">
          {SECTIONS.map(([title, shortcuts]) => (
            <section key={title} className="mb-6 break-inside-avoid">
              <h3 className="mb-1 font-semibold">{title}</h3>
              <dl>
                {shortcuts.map(([does, keys, join]) => (
                  <div key={does} className="flex flex-wrap items-center justify-between gap-x-4 border-b border-border-subtle py-1.5 text-small">
                    <dt>{does}</dt>
                    <dd className="flex flex-wrap items-center gap-1">
                      {keys.map((key, index) => (
                        <Fragment key={key}>
                          {index > 0 && <span className={join ? "text-caption text-text-secondary" : "sr-only"}>{join ?? "plus"}</span>}
                          <Key>{key}</Key>
                        </Fragment>
                      ))}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
