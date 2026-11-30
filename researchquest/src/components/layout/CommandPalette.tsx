import { Suspense, useLayoutEffect, useState } from "react";
import { lazyWithReload } from "../../lib/lazyWithReload";
import { DataManagementDialog } from "../settings/DataManagementDialog";

const CommandPaletteIndex = lazyWithReload(() =>
  import("./CommandPaletteIndex").then(({ CommandPaletteIndex }) => ({
    default: CommandPaletteIndex,
  })),
);

export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [showDataDialog, setShowDataDialog] = useState(false);

  useLayoutEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      const isEditable = target instanceof HTMLElement &&
        (target.matches("input, textarea") || target.isContentEditable);
      const shortcut = event.key === "k" && (event.metaKey || event.ctrlKey);
      if (shortcut || (event.key === "/" && !isEditable)) {
        event.preventDefault();
        setOpen((current) => !current);
      }
    };
    const onOpen = () => setOpen(true);
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("open-command-palette", onOpen);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("open-command-palette", onOpen);
    };
  }, []);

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
            onOpenChange={setOpen}
            onOpenDataManagement={() => {
              setShowDataDialog(true);
              setOpen(false);
            }}
          />
        </Suspense>
      )}
      <DataManagementDialog open={showDataDialog} onClose={() => setShowDataDialog(false)} />
    </>
  );
}
