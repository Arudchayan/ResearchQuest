import { useEffect, useRef } from "react";
import type { ReactNode, FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogActions, DialogContent } from "@/components/ui/Dialog";

export interface FormDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onCloseAutoFocus?: (event: Event) => void;
  onSubmit: (e: FormEvent) => void;
  title: string;
  description?: string;
  children: ReactNode;
  submitText?: string;
  cancelText?: string;
  isLoading?: boolean;
  isSubmitDisabled?: boolean;
}

export function FormDialog({
  isOpen,
  onClose,
  onCloseAutoFocus,
  onSubmit,
  title,
  description,
  children,
  submitText = "Submit",
  cancelText = "Cancel",
  isLoading = false,
  isSubmitDisabled = false,
}: FormDialogProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      previouslyFocusedRef.current = document.activeElement as HTMLElement;
    }
  }, [isOpen]);

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open && !isLoading) onClose();
      }}
    >
      <DialogContent
        ref={dialogRef}
        stacked
        title={title}
        description={description}
        busy={isLoading}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          if (window.matchMedia("(pointer: coarse)").matches) {
            // Focusing a field opens the phone keyboard over the form. Keep
            // the whole dialog visible until the user chooses one.
            dialogRef.current?.focus({ preventScroll: true });
            return;
          }
          dialogRef.current
            ?.querySelector<HTMLElement>(
              'input:not([disabled]), select:not([disabled]), textarea:not([disabled])',
            )
            ?.focus();
        }}
        onCloseAutoFocus={onCloseAutoFocus ?? ((event) => {
          event.preventDefault();
          previouslyFocusedRef.current?.focus({ preventScroll: true });
        })}
      >
        <form onSubmit={onSubmit}>
          <div className="space-y-4">{children}</div>
          <DialogActions>
            <Button type="button" variant="outline" onClick={onClose} disabled={isLoading}>
              {cancelText}
            </Button>
            <Button type="submit" disabled={isSubmitDisabled || isLoading} aria-live="polite" aria-atomic="true">
              {isLoading ? "Working\u2026" : submitText}
            </Button>
          </DialogActions>
        </form>
      </DialogContent>
    </Dialog>
  );
}
