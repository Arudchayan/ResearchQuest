import { useEffect, useRef, useState, type ComponentType } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Button } from "../ui/button";

interface Props {
  open: boolean;
  onClose: () => void;
  onCloseAutoFocus?: (event: Event) => void;
}

let loaded: ComponentType<Props> | undefined;
let pending: Promise<ComponentType<Props>> | undefined;

function loadDataManagement() {
  if (loaded) return Promise.resolve(loaded);
  pending ??= import("./DataManagementDialog")
    .then(({ DataManagementDialog }) => (loaded = DataManagementDialog))
    .catch((error: unknown) => {
      pending = undefined;
      throw error;
    });
  return pending;
}

/** The shell is immediately operable even when the backup code is still downloading. */
function LoadingDataManagement({ onClose, onCloseAutoFocus, failed, retry }: Omit<Props, "open"> & {
  failed: boolean; retry: () => void;
}) {
  const cancelled = useRef(false);
  const close = () => {
    if (cancelled.current) return;
    cancelled.current = true;
    onClose();
  };
  return (
    <Dialog.Root open onOpenChange={(nextOpen) => { if (!nextOpen) close(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-tooltip bg-overlay backdrop-blur-xs" />
        <Dialog.Content
          onCloseAutoFocus={(event) => {
            // A resolved chunk replaces this shell with the real dialog,
            // which manages its own initial focus. Restore only on dismissal.
            event.preventDefault();
            if (cancelled.current) onCloseAutoFocus?.(event);
          }}
          className="fixed left-1/2 top-1/2 z-tooltip w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 rounded-surface border border-border-subtle bg-bg-surface p-5 shadow-lg outline-hidden"
        >
          <Dialog.Title className="text-base font-semibold text-text-primary">Data Management</Dialog.Title>
          <Dialog.Description className="mt-2 text-small text-text-secondary" role={failed ? "alert" : "status"}>
            {failed ? "Data management couldn’t load. Reconnect and retry. If it still fails, save your work before reloading." : "Opening data management…"}
          </Dialog.Description>
          <div className="mt-4 flex gap-2">
            <Button type="button" variant="outline" onClick={close}>Cancel</Button>
            {failed && <Button type="button" onClick={retry}>Retry</Button>}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** Move backup/restore out of the critical entry, but warm it after the
 * workspace has rendered so it is normally available on loss of connectivity.
 * The dialog stays mounted after its first use (tab and operation state).
 * Chunk errors never reload or replace an open research workspace.
 */
export function DeferredDataManagementDialog({ open, onClose, onCloseAutoFocus }: Props) {
  const [requested, setRequested] = useState(open);
  const [Body, setBody] = useState<ComponentType<Props> | undefined>(() => loaded);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  if (open && !requested) setRequested(true);

  useEffect(() => {
    const warm = () => {
      if (!navigator.onLine) return;
      void loadDataManagement().catch(() => { /* The open dialog owns the visible error. */ });
    };
    const timer = window.setTimeout(warm, 4_000);
    window.addEventListener("online", warm);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("online", warm);
    };
  }, []);

  useEffect(() => {
    if (!requested || Body) return;
    let active = true;
    void loadDataManagement().then((component) => {
      if (active) setBody(() => component);
    }, () => {
      if (active) setFailed(true);
    });
    return () => { active = false; };
  }, [requested, Body, attempt]);

  if (!requested) return null;
  if (Body) return <Body open={open} onClose={onClose} onCloseAutoFocus={onCloseAutoFocus} />;
  return open ? <LoadingDataManagement onClose={onClose} onCloseAutoFocus={onCloseAutoFocus} failed={failed} retry={() => {
    setFailed(false);
    setAttempt((n) => n + 1);
  }} /> : null;
}
