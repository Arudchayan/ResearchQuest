import { useRef } from "react";
import type { ReactNode, FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogActions, DialogClose, DialogContent } from "@/components/ui/Dialog";
import { Fields } from "@/components/ui/Field";
import { isGivenUp } from "@/lib/unsavedText";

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

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        // A save that never answers must not hold on to someone who chose to discard.
        if (!open && (!isLoading || isGivenUp())) onClose();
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
              // Of a group of radio buttons, the chosen one is its tab stop.
              "input:not([disabled],[type=radio]:not(:checked)), select:not([disabled]), textarea:not([disabled])",
            )
            ?.focus();
        }}
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <form onSubmit={onSubmit}>
          <Fields saving={isLoading} className="space-y-4">{children}</Fields>
          <DialogActions>
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={isLoading}>{cancelText}</Button>
            </DialogClose>
            <Button type="submit" disabled={isSubmitDisabled || isLoading} aria-live="polite" aria-atomic="true">
              {isLoading ? "Working\u2026" : submitText}
            </Button>
          </DialogActions>
        </form>
      </DialogContent>
    </Dialog>
  );
}
