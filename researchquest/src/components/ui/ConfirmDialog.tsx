import type { ReactNode } from "react";
import { useEffect, useRef, useState, useCallback } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogActions, DialogContent } from "@/components/ui/Dialog";
import { useDismissDuringRouteRecovery } from "../layout/KeepAliveRecoveryContext";

interface ConfirmDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onCloseAutoFocus?: (event: Event) => void;
  onConfirm: () => void;
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  variant?: "danger" | "warning" | "info";
  isLoading?: boolean;
  supplementalAction?: ReactNode;
  disableConfirm?: boolean;
}

export function ConfirmDialog({
  isOpen,
  onClose,
  onCloseAutoFocus,
  onConfirm,
  title,
  message,
  confirmText = "Confirm",
  cancelText = "Cancel",
  variant = "danger",
  isLoading = false,
  supplementalAction,
  disableConfirm = false,
}: ConfirmDialogProps) {
  const confirmButtonRef = useRef<HTMLButtonElement>(null);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);
  const recovering = useDismissDuringRouteRecovery(isOpen, onClose);
  const recoveryRef = useRef(recovering);
  recoveryRef.current = recovering;
  const visible = isOpen && !recovering;

  useEffect(() => {
    if (visible) {
      previouslyFocusedRef.current = document.activeElement as HTMLElement;
    }
  }, [visible]);

  const handleConfirm = () => {
    if (!recoveryRef.current && !isLoading && !disableConfirm) {
      onConfirm();
    }
  };

  return (
    <Dialog
      open={visible}
      onOpenChange={(open) => {
        if (!open && !isLoading && !recovering) onClose();
      }}
    >
      <DialogContent
        role="alertdialog"
        stacked
        title={title}
        description={message}
        busy={isLoading}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (variant === "info" ? confirmButtonRef : cancelButtonRef).current?.focus();
        }}
        onCloseAutoFocus={(event) => {
          if (recoveryRef.current) {
            event.preventDefault();
            // The portal has been removed; don't return focus to an inert pane.
            const active = document.activeElement;
            if (!active || active === document.body || active.closest("[hidden],[inert]")) {
              document.getElementById("main-content")?.focus({ preventScroll: true });
            }
            return;
          }
          if (onCloseAutoFocus) { onCloseAutoFocus(event); return; }
          event.preventDefault();
          previouslyFocusedRef.current?.focus();
        }}
      >
        {supplementalAction}
        <DialogActions>
          <Button ref={cancelButtonRef} variant="outline" onClick={onClose} disabled={isLoading}>
            {cancelText}
          </Button>
          <Button
            ref={confirmButtonRef}
            onClick={handleConfirm}
            disabled={isLoading || disableConfirm}
            aria-live="polite"
            aria-atomic="true"
            variant={variant === "danger" ? "destructive" : "default"}
          >
            {isLoading ? "Working\u2026" : confirmText}
          </Button>
        </DialogActions>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Hook to manage confirm dialog state
 */
export function useConfirmDialog() {
  const [isOpen, setIsOpen] = useState(false);
  const [config, setConfig] = useState<Partial<ConfirmDialogProps>>({});

  const confirm = useCallback(
    (
      options: Partial<ConfirmDialogProps> & { title: string; message: string },
    ) => {
      return new Promise<boolean>((resolve) => {
        setConfig({
          ...options,
          onConfirm: () => {
            resolve(true);
            setIsOpen(false);
          },
          onClose: () => {
            resolve(false);
            setIsOpen(false);
          },
        });
        setIsOpen(true);
      });
    },
    [],
  );

  return { confirm, isOpen, config };
}
