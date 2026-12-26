import * as React from "react";
import { ArrowLeft, X } from "lucide-react";

import { BESIDE, useMediaQuery } from "@/hooks/useMediaQuery";
import { cn } from "@/lib/utils";
import { focusRecord, usingKeyboard } from "@/lib/recordFocus";
import { Button } from "./button";
import { IconButton } from "./IconButton";

/**
 * A list with the open record beside it (1280px and up) or instead of it.
 * The list stays mounted, so its search, scroll position and focus survive.
 */
export function SplitView({ children, inspector }: { children: React.ReactNode; inspector?: React.ReactNode }) {
  const open = Boolean(inspector);
  return (
    <div className="relative flex h-full min-h-0 bg-bg-surface">
      <div className={cn("flex min-w-0 flex-1 flex-col", open && "max-xl:invisible")}>{children}</div>
      {inspector}
    </div>
  );
}

/** The part of a view that scrolls. A view has one; lists inside it measure themselves against it. */
export const ScrollPane = React.forwardRef<HTMLDivElement, React.ComponentPropsWithoutRef<"div">>(
  ({ className, ...props }, ref) => (
    <div ref={ref} data-scroll-pane="" className={cn("min-h-0 flex-1 overflow-y-auto overscroll-contain", className)} {...props} />
  ),
);
ScrollPane.displayName = "ScrollPane";

export interface InspectorProps {
  /** Identifies the open record. Focus and scroll start over when it changes. */
  recordKey: string;
  title: React.ReactNode;
  /** Defaults to true for papers and notes: titles you read. Pass false for ideas, tasks and topics. */
  serif?: boolean;
  /** One line under the title: the authors. */
  subtitle?: React.ReactNode;
  /** The list this returns to, for the Back button: "papers". */
  listName: string;
  /** Up to three text buttons and one MoreMenu. Anything destructive goes in the menu. */
  actions?: React.ReactNode;
  /** A MetaList. */
  meta?: React.ReactNode;
  onClose: () => void;
  children?: React.ReactNode;
}

/** One open record. Escape or Close returns focus to its row. */
export function Inspector({ recordKey, title, serif = true, subtitle, listName, actions, meta, onClose, children }: InspectorProps) {
  const beside = useMediaQuery(BESIDE);
  const ref = React.useRef<HTMLElement>(null);
  const titleRef = React.useRef<HTMLHeadingElement>(null);
  const Heading = beside ? "h2" : "h1";

  React.useEffect(() => {
    ref.current?.querySelector("[data-scroll-pane]")?.scrollTo?.(0, 0);
    // Beside the list a mouse click leaves focus on the row, so j and k go on working.
    if (!window.matchMedia(BESIDE).matches || usingKeyboard()) titleRef.current?.focus({ preventScroll: true });
  }, [recordKey]);

  const closeRef = React.useRef(() => {});
  closeRef.current = () => {
    const active = document.activeElement;
    const held = !active || active === document.body || Boolean(ref.current?.contains(active));
    onClose();
    if (held) focusRecord(recordKey);
  };
  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // A menu, dialog or field that used this Escape has already claimed it.
      if (event.key !== "Escape" || event.defaultPrevented || ref.current?.closest("[hidden],[inert]")) return;
      event.preventDefault();
      closeRef.current();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <section
      ref={ref}
      aria-label={typeof title === "string" ? title : undefined}
      aria-labelledby={typeof title === "string" ? undefined : `inspector-${recordKey}`}
      className="flex min-w-0 flex-col bg-bg-surface max-xl:absolute max-xl:inset-0 max-xl:z-10 xl:w-100 xl:shrink-0 xl:border-l xl:border-border-subtle"
    >
      <div className="gutter flex min-h-13 shrink-0 items-center gap-1 py-1">
        <Button type="button" variant="ghost" onClick={() => closeRef.current()} className="-ml-3 mr-auto xl:hidden">
          <ArrowLeft aria-hidden="true" />
          <span className="max-sm:sr-only">Back to {listName}</span>
        </Button>
        <div className="ml-auto flex min-w-0 items-center xl:ml-0 xl:mr-auto xl:-ml-3">{actions}</div>
        <IconButton label="Close" onClick={() => closeRef.current()} className="-mr-2 max-xl:hidden">
          <X aria-hidden="true" />
        </IconButton>
      </div>
      <div data-scroll-pane="" className="gutter min-h-0 flex-1 overflow-y-auto overscroll-contain pb-8">
        <div className="max-xl:mx-auto max-xl:max-w-3xl">
          <Heading
            ref={titleRef}
            id={`inspector-${recordKey}`}
            tabIndex={-1}
            data-view-heading=""
            className={cn("wrap-break-word font-semibold outline-hidden", serif ? "font-serif text-record" : "text-title")}
          >
            {title}
          </Heading>
          {subtitle && <p className="mt-1.5 text-text-secondary">{subtitle}</p>}
          {meta}
          {children}
        </div>
      </div>
    </section>
  );
}

/** Facts about the open record. Entries with no value are left out. */
export function MetaList({ items }: { items: readonly (readonly [term: string, value: React.ReactNode])[] }) {
  const known = items.filter(([, value]) => value !== null && value !== undefined && value !== "" && value !== false);
  if (known.length === 0) return null;
  return (
    <dl className="my-4 grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-4 gap-y-1.5 border-y border-border-subtle py-3 text-small">
      {known.map(([term, value]) => (
        <React.Fragment key={term}>
          <dt className="text-right text-text-secondary">{term}</dt>
          <dd className="min-w-0 wrap-break-word">{value}</dd>
        </React.Fragment>
      ))}
    </dl>
  );
}
