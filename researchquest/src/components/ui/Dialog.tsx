import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { askBeforeLeaving, FormScope } from "@/lib/unsavedText";
import { cn } from "@/lib/utils";

/**
 * Escape, the close button and a click outside ask first when a form inside
 * holds unsaved text (`useUnsavedForm`). Setting `open` to false does not.
 */
export function Dialog({ onOpenChange, children, ...props }: React.ComponentPropsWithoutRef<typeof DialogPrimitive.Root>) {
  const scope = React.useId();
  return (
    <DialogPrimitive.Root
      {...props}
      onOpenChange={(open) => {
        if (open) onOpenChange?.(true);
        else askBeforeLeaving(() => onOpenChange?.(false), scope);
      }}
    >
      <FormScope.Provider value={scope}>{children}</FormScope.Provider>
    </DialogPrimitive.Root>
  );
}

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
  /** Gets the focus first, instead of the first field or control. */
  firstFocus?: React.RefObject<HTMLElement | null> | undefined;
}

const FIELD = ":is(input:not([type=hidden],[type=checkbox],[type=radio]),textarea,select):not(:disabled)";
const CONTROL = ":is(button,input,a[href],[tabindex]):not(:disabled,[tabindex='-1'])";

/**
 * The window every modal uses: a title, a close button, a scrolling body that
 * starts with the description. End the body with <DialogActions>. It stays inside the visual viewport, so a
 * phone keyboard never covers the actions. It opens with focus on its first
 * field, or its first control when it has none, and hands focus back to whatever
 * opened it. When that control is further down than the window shows, the window
 * itself has the focus, so that it is read from the top. If that is gone by then, prevent `onCloseAutoFocus` and call
 * focusRecord().
 */
export const DialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  DialogContentProps
>(({ title, description, size = "sm", stacked, busy, firstFocus, className, children, onOpenAutoFocus, onCloseAutoFocus, ...props }, forwarded) => {
  const layer = stacked ? "z-modal-stacked" : "z-modal";
  const [node, setNode] = React.useState<HTMLDivElement | null>(null);
  React.useImperativeHandle(forwarded, () => node as HTMLDivElement, [node]);

  const opener = React.useRef<Element | null>(null);
  const body = React.useRef<HTMLDivElement>(null);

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
          "fixed left-1/2 top-[calc(var(--dialog-center,50%)-var(--toast-reach)/2)] flex max-h-[calc(var(--dialog-height,100dvh)-1rem-var(--toast-reach))] w-[calc(100%-1rem)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-surface border border-border-subtle bg-bg-surface shadow-lg animate-fade-in",
          layer,
          WIDTH[size],
          className,
        )}
        onOpenAutoFocus={(event) => {
          opener.current = document.activeElement;
          onOpenAutoFocus?.(event);
          if (event.defaultPrevented) return;
          // The close button comes first in the window, and is the last thing anyone opened it for.
          const first = firstFocus?.current ?? body.current?.querySelector<HTMLElement>(FIELD) ?? body.current?.querySelector<HTMLElement>(CONTROL);
          if (!first) return;
          event.preventDefault();
          const pane = body.current;
          if (!pane || first.getBoundingClientRect().bottom <= pane.getBoundingClientRect().bottom) return first.focus({ preventScroll: true });
          // Then the text comes first, and the arrow keys have to scroll it.
          pane.tabIndex = -1;
          pane.focus({ preventScroll: true });
        }}
        onCloseAutoFocus={(event) => {
          onCloseAutoFocus?.(event);
          if (event.defaultPrevented) return;
          event.preventDefault();
          if (opener.current instanceof HTMLElement) opener.current.focus({ preventScroll: true });
        }}
        {...props}
      >
        <div className="flex items-start gap-x-4 px-[min(1.5rem,6vw)] pt-4">
          {/* With enlarged text a long title takes a third of the window at most, so the body keeps its room. */}
          <DialogPrimitive.Title className="my-1 max-h-[calc(var(--dialog-height,100dvh)/3)] min-w-0 flex-1 overflow-y-auto text-title font-semibold wrap-break-word">
            {title}
          </DialogPrimitive.Title>
          <DialogPrimitive.Close asChild>
            <Button variant="ghost" size="icon" disabled={busy} aria-label="Close dialog" className="-mr-2">
              <X aria-hidden="true" />
            </Button>
          </DialogPrimitive.Close>
        </div>
        <div ref={body} className={cn("min-h-0 overflow-y-auto overscroll-contain px-[min(1.5rem,6vw)] pb-6 outline-none", !description && "pt-3")}>
          {description && (
            <DialogPrimitive.Description className="mb-4 text-text-secondary wrap-break-word">{description}</DialogPrimitive.Description>
          )}
          {children}
        </div>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
});
DialogContent.displayName = "DialogContent";

/** Closes the dialog as Escape does, so it asks about unsaved text. */
export const DialogClose = DialogPrimitive.Close;

/** Cancel first, then the one action the dialog exists for. */
export function DialogActions({ className, ...props }: React.ComponentPropsWithoutRef<"div">) {
  return <div className={cn("mt-6 flex flex-wrap justify-end gap-2 *:max-w-full *:whitespace-normal", className)} {...props} />;
}
