import { useDialogFocusReturn } from "../../hooks/useDialogFocusReturn";
import { Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { lazyWithReload } from "../../lib/lazyWithReload";
import { DeferredDataManagementDialog as DataManagementDialog } from "../settings/DeferredDataManagementDialog";

const CommandPaletteIndex = lazyWithReload(() =>
  import("./CommandPaletteIndex").then(({ CommandPaletteIndex }) => ({
    default: CommandPaletteIndex,
  })),
);

export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const dataFocus = useDialogFocusReturn();
  const [showDataDialog, setShowDataDialog] = useState(false);

  const focusOrigin = useRef<HTMLElement | null>(null);
  const shouldRestoreFocus = useRef(false);

  const closeForAction = useCallback(() => {
    shouldRestoreFocus.current = false;
    focusOrigin.current = null;
    setOpen(false);
  }, []);

  const dismiss = useCallback(() => {
    shouldRestoreFocus.current = true;
    setOpen(false);
  }, []);

  useEffect(() => {
    if (open || !shouldRestoreFocus.current) return;
    shouldRestoreFocus.current = false;
    const origin = focusOrigin.current;
    focusOrigin.current = null;
    // Wait for the dialog's focus trap to finish unmounting.
    const timer = window.setTimeout(() => {
      if (origin?.isConnected && origin !== document.body) {
        origin.focus({ preventScroll: true });
        if (document.activeElement === origin) return;
      }
      document.getElementById("main-content")?.focus({ preventScroll: true });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [open]);

  useLayoutEffect(() => {
    const openFrom = (origin: Element | null) => {
      if (open) return;
      focusOrigin.current = origin instanceof HTMLElement ? origin : null;
      setOpen(true);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      const isEditable = target instanceof HTMLElement &&
        (target.matches("input, textarea") || target.isContentEditable);
      const shortcut = event.key === "k" && (event.metaKey || event.ctrlKey);
      if (shortcut || (event.key === "/" && !isEditable)) {
        event.preventDefault();
        if (open) dismiss();
        else openFrom(document.activeElement);
      }
    };
    const onOpen = (event: Event) => {
      const trigger = event instanceof CustomEvent && event.detail instanceof HTMLElement
        ? event.detail
        : document.activeElement;
      openFrom(trigger);
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("open-command-palette", onOpen);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("open-command-palette", onOpen);
    };
  }, [dismiss, open]);

  if (!open && !showDataDialog) return null;
  return (
    <>
      {open && (
        <Suspense
          fallback={
            <div
              role="status"
              className="fixed left-1/2 top-1/2 z-50 -translate-x-1/2 -translate-y-1/2 rounded-surface border border-border-subtle bg-bg-surface px-5 py-3 text-small text-text-secondary"
            >
              Opening search…
            </div>
          }
        >
          <CommandPaletteIndex
            onOpenChange={(nextOpen) => { if (!nextOpen) dismiss(); }}
            onActionClose={closeForAction}
            onOpenShortcuts={() => {
              document.dispatchEvent(new CustomEvent("open-shortcuts-help", { detail: focusOrigin.current }));
              closeForAction();
            }}
            onOpenDataManagement={() => {
              dataFocus.remember(focusOrigin.current);
              setShowDataDialog(true);
              closeForAction();
            }}
          />
        </Suspense>
      )}
      <DataManagementDialog open={showDataDialog} onClose={() => setShowDataDialog(false)} onCloseAutoFocus={dataFocus.restore} />
    </>
  );
}
