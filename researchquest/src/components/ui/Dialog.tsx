import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Radix's root and trigger, re-exported so a dialog needs one import. */
export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;

const WIDTH = { sm: "max-w-md", md: "max-w-xl", lg: "max-w-3xl" } as const;

export interface DialogContentProps
  extends Omit<React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content>, "title"> {
  title: React.ReactNode;
  description?: React.ReactNode;
  size?: keyof typeof WIDTH | undefined;
  /** Opens over another dialog. */
  stacked?: boolean | undefined;
  /** Work is in flight, so the dialog cannot be closed. */
  busy?: boolean | undefined;
}

/**
 * The window every modal uses: a title, a close button, a scrolling body.
 * End the body with <DialogActions>. It stays inside the visual viewport, so a
 * phone keyboard never covers the actions, and hands focus back to whatever
 * opened it. If that is gone by then, prevent `onCloseAutoFocus` and call
 * focusRecord().
 */
export const DialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  DialogContentProps
>(({ title, description, size = "sm", stacked, busy, className, children, onOpenAutoFocus, onCloseAutoFocus, ...props }, forwarded) => {
  const layer = stacked ? "z-modal-stacked" : "z-modal";
  const [node, setNode] = React.useState<HTMLDivElement | null>(null);
  React.useImperativeHandle(forwarded, () => node as HTMLDivElement, [node]);

  const opener = React.useRef<Element | null>(null);

  // A phone keyboard shrinks the visual viewport without changing dvh.
  React.useEffect(() => {
    const viewport = window.visualViewport;
    if (!node || !viewport) return;
    const sync = () => {
      node.style.setProperty("--dialog-center", `${viewport.offsetTop + viewport.height / 2}px`);
      node.style.setProperty("--dialog-height", `${viewport.height}px`);
    };
    sync();
    viewport.addEventListener("resize", sync);
    viewport.addEventListener("scroll", sync);
    return () => {
      viewport.removeEventListener("resize", sync);
      viewport.removeEventListener("scroll", sync);
    };
  }, [node]);

  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className={cn("fixed inset-0 bg-overlay animate-fade-in", layer)} />
      <DialogPrimitive.Content
        ref={setNode}
        aria-modal="true"
        {...(description ? {} : { "aria-describedby": undefined })}
        className={cn(
          "fixed left-1/2 top-(--dialog-center,50%) flex max-h-[calc(var(--dialog-height,100dvh)-1rem)] w-[calc(100%-1rem)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-surface border border-border-subtle bg-bg-surface shadow-lg animate-fade-in",
          layer,
          WIDTH[size],
          className,
        )}
        onOpenAutoFocus={(event) => {
          opener.current = document.activeElement;
          onOpenAutoFocus?.(event);
        }}
        onCloseAutoFocus={(event) => {
          onCloseAutoFocus?.(event);
          if (event.defaultPrevented) return;
          event.preventDefault();
          if (opener.current instanceof HTMLElement) opener.current.focus({ preventScroll: true });
        }}
        {...props}
      >
        <div className="flex items-start gap-4 px-6 pt-4">
          <div className="min-w-0 flex-1 py-1">
            <DialogPrimitive.Title className="text-title font-semibold">{title}</DialogPrimitive.Title>
            {description && (
              <DialogPrimitive.Description className="mt-1 text-text-secondary">
                {description}
              </DialogPrimitive.Description>
            )}
          </div>
          <DialogPrimitive.Close asChild>
            <Button variant="ghost" size="icon" disabled={busy} aria-label="Close dialog" className="-mr-2">
              <X aria-hidden="true" />
            </Button>
          </DialogPrimitive.Close>
        </div>
        <div className="min-h-0 overflow-y-auto overscroll-contain px-6 pb-6 pt-3">{children}</div>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
});
DialogContent.displayName = "DialogContent";

/** Cancel first, then the one action the dialog exists for. */
export function DialogActions({ className, ...props }: React.ComponentPropsWithoutRef<"div">) {
  return <div className={cn("mt-6 flex flex-wrap justify-end gap-2", className)} {...props} />;
}
