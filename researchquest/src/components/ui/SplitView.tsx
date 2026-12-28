import * as React from "react";
import { ArrowLeft, X } from "lucide-react";

import { cn } from "@/lib/utils";
import { focusRecord, usingKeyboard } from "@/lib/recordFocus";
import { Button } from "./button";
import { IconButton } from "./IconButton";
import { HeadingLevel } from "./Section";

/**
 * Room for a list of 600px and a record of 400px, in rem so that both keep it
 * when text is enlarged. A 1280px window has it next to the sidebar, and loses
 * it again while the context panel is open.
 */
const BESIDE_WIDTH = 62.5;
const rem = () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;

/** What gets the room while a record is open beside the list. */
type Focus = "list" | "record";
const BesideContext = React.createContext<Focus | null>(null);

export interface SplitViewProps {
  children: React.ReactNode;
  inspector?: React.ReactNode;
  /** "record" for one that is worked in, such as an idea: the list narrows to its titles. */
  focus?: Focus | undefined;
  /** For a layout that cannot narrow, such as a board: the record takes its place at every width. */
  instead?: boolean | undefined;
}

/**
 * A list with the open record beside it, or instead of it where there is no
 * room for both. The list stays mounted, so its search, scroll position and
 * focus survive.
 */
export function SplitView({ children, inspector, focus = "list", instead = false }: SplitViewProps) {
  const ref = React.useRef<HTMLDivElement>(null);
  const [hasRoom, setHasRoom] = React.useState(false);
  const beside = hasRoom && !instead;
  React.useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => {
      // Zero while a kept-alive view is hidden; it comes back at the size it left.
      if (element.offsetWidth > 0) setHasRoom(element.offsetWidth >= BESIDE_WIDTH * rem());
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const narrow = Boolean(inspector) && beside && focus === "record";
  // A narrower list is a taller one: keep the open record's row where it can be seen.
  React.useLayoutEffect(() => {
    ref.current?.querySelector("[data-row-key]:has([aria-current=true])")?.scrollIntoView?.({ block: "nearest" });
  }, [narrow]);

  return (
    <div ref={ref} className="relative flex h-full min-h-0 bg-bg-surface">
      <div
        className={cn(
          "flex min-w-0 flex-col",
          narrow ? "w-[clamp(24rem,36%,27.5rem)] shrink-0" : "flex-1",
          inspector && !beside && "invisible",
        )}
      >
        {children}
      </div>
      <BesideContext.Provider value={beside ? focus : null}>{inspector}</BesideContext.Provider>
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
  serif?: boolean | undefined;
  /** One line under the title: the authors. */
  subtitle?: React.ReactNode;
  /** The list this returns to, for the Back button: "papers". */
  listName: string;
  /** The record's main action as a `main` Button, up to two ghost ones, and a RecordMenu. Anything destructive goes in the menu. */
  actions?: React.ReactNode;
  /** A MetaList. */
  meta?: React.ReactNode;
  /** `close` from useRecordRoute, which asks about unsaved text first. */
  onClose: () => void;
  children?: React.ReactNode;
}

/**
 * What an open record does, whatever it looks like: Escape and `close` return
 * focus to its row, and `focusTitle` runs when it opens.
 */
export function useRecordPane(recordKey: string, onClose: () => void, focusTitle: (beside: boolean) => void) {
  const focus = React.useContext(BesideContext);
  const beside = focus !== null;
  const besideRef = React.useRef(beside);
  besideRef.current = beside;
  const ref = React.useRef<HTMLElement>(null);
  const focusRef = React.useRef(focusTitle);
  focusRef.current = focusTitle;

  React.useEffect(() => {
    ref.current?.querySelector("[data-scroll-pane]")?.scrollTo?.(0, 0);
    focusRef.current(besideRef.current);
  }, [recordKey]);

  // However the record closes, focus that was in it goes back to its row.
  const keyRef = React.useRef(recordKey);
  keyRef.current = recordKey;
  React.useLayoutEffect(() => {
    const section = ref.current;
    return () => {
      const focused = document.activeElement;
      // Discard, in the question about unsaved text, closes the record and is gone itself by now.
      const asked = focused === document.body || focused?.closest("[role=alertdialog]");
      if (!section || !(asked || section.contains(focused))) return;
      const key = keyRef.current;
      // By then whatever closed it may have put focus somewhere itself.
      window.requestAnimationFrame(() => { if (!section.isConnected && document.activeElement === document.body) focusRecord(key); });
    };
  }, []);

  const closeRef = React.useRef(onClose);
  closeRef.current = onClose;
  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // A menu, dialog or field that used this Escape has already claimed it.
      if (event.key !== "Escape" || event.defaultPrevented || ref.current?.closest("[hidden],[inert]")) return;
      const target = event.target;
      // The text editor keeps Escape: it is how Tab leaves it.
      if (target instanceof HTMLElement && target.closest(".cm-editor")) return;
      event.preventDefault();
      const heading = ref.current?.querySelector<HTMLElement>("[data-view-heading]");
      const typing = target !== heading && target instanceof HTMLElement && ref.current?.contains(target) && target.matches("textarea,[contenteditable='true'],input:not([type=checkbox],[type=radio])");
      // Leaving a field must not throw away what was typed in it.
      if (typing) heading?.focus({ preventScroll: true });
      else closeRef.current();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  return { ref, beside, focus, close: () => closeRef.current() };
}

/** One open record. Closing it, by Escape, a button or Back, returns focus to its row. */
export function Inspector({ recordKey, title, serif = true, subtitle, listName, actions, meta, onClose, children }: InspectorProps) {
  const titleRef = React.useRef<HTMLHeadingElement>(null);
  const { ref, beside, focus, close } = useRecordPane(recordKey, onClose, (besideList) => {
    // Beside the list a mouse click leaves focus on the row, so j and k go on working.
    if (!besideList || usingKeyboard()) titleRef.current?.focus({ preventScroll: true });
  });

  return (
    <section
      ref={ref}
      aria-label={typeof title === "string" ? title : undefined}
      aria-labelledby={typeof title === "string" ? undefined : `inspector-${recordKey}`}
      className={cn("flex min-w-0 flex-col bg-bg-surface", beside ? cn("border-l border-border-subtle", focus === "record" ? "flex-1" : "w-100 shrink-0") : "absolute inset-0")}
    >
      <div className={cn("gutter flex min-h-13 shrink-0 items-center gap-1 py-1", !beside && "flex-wrap")}>
        {!beside && (
          <Button type="button" variant="ghost" onClick={close} className="-ml-[min(0.75rem,3vw)] mr-auto">
            <ArrowLeft aria-hidden="true" />
            <span className="max-sm:sr-only">Back to {listName}</span>
          </Button>
        )}
        <div className={cn("flex min-w-0 flex-wrap items-center gap-1", beside ? "mr-auto" : "-mr-[min(0.75rem,3vw)] ml-auto")}>{actions}</div>
        {beside && (
          <IconButton label="Close" onClick={close} className="-mr-2">
            <X aria-hidden="true" />
          </IconButton>
        )}
      </div>
      <div data-scroll-pane="" data-inspector="" className="gutter min-h-0 flex-1 overflow-y-auto overscroll-contain wrap-break-word pb-8 pt-1">
        <div className={beside ? "max-w-4xl" : "mx-auto max-w-3xl"}>
          <h1
            ref={titleRef}
            // One element at every width: swapping h1 for h2 would drop the focus it holds.
            aria-level={beside ? 2 : undefined}
            id={`inspector-${recordKey}`}
            tabIndex={-1}
            dir="auto"
            data-view-heading=""
            className={cn("wrap-break-word font-semibold outline-none", serif ? "font-serif text-record" : "text-title")}
          >
            {title}
          </h1>
          {subtitle && <div dir="auto" className="mt-1.5 text-text-secondary">{subtitle}</div>}
          {meta}
          <HeadingLevel.Provider value={beside ? 3 : 2}>{children}</HeadingLevel.Provider>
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
    <div className="@container my-5 border-y border-border-subtle py-4">
      <dl className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-baseline gap-x-4 gap-y-2.5 text-small @max-2xs:grid-cols-1 @max-2xs:gap-y-0">
        {known.map(([term, value]) => (
          <React.Fragment key={term}>
            <dt className="text-right text-text-secondary @max-2xs:text-left">{term}</dt>
            <dd dir="auto" className="min-w-0 wrap-break-word @max-2xs:mb-2.5">{value}</dd>
          </React.Fragment>
        ))}
      </dl>
    </div>
  );
}
