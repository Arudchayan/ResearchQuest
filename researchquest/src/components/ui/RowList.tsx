import * as React from "react";
import { defaultRangeExtractor, useVirtualizer } from "@tanstack/react-virtual";

import { cn } from "@/lib/utils";
import { focusOpenRecord, registerRows, usingKeyboard } from "@/lib/recordFocus";
import { Button, type ButtonProps } from "./button";
import { Checkbox } from "./input";
import { RecordMenu } from "./Menu";

/** Below this every row is rendered, so the browser's own find-in-page works. */
const VIRTUAL_FROM = 80;

/**
 * The column of facts before the titles, one width for the whole list so that every title lines up.
 * The last column never gives up its fact: the title, which can be cut, takes what is left.
 */
const COLUMNS = {
  default: "@md:grid-cols-[6rem_minmax(0,40rem)_minmax(max-content,1fr)]",
  wide: "@md:grid-cols-[7rem_minmax(0,40rem)_minmax(max-content,1fr)]",
  none: "@md:grid-cols-[minmax(0,47rem)_minmax(max-content,1fr)]",
} as const;
export type RowMargins = keyof typeof COLUMNS;

/** Inside the row being rendered: is it the list's one tab stop, and how wide is the margin? */
const RowContext = React.createContext<{ tabIndex: 0 | -1; label: string; margins: RowMargins }>({ tabIndex: 0, label: "", margins: "default" });

export interface RowListProps<T> {
  /** Names the list: "Papers". */
  label: string;
  items: readonly T[];
  getKey: (item: T) => string;
  /** Returns a <Row>. */
  children: (item: T, index: number) => React.ReactNode;
  /** The record open in the inspector. */
  selectedKey?: string | null | undefined;
  /** A heading to print above an item, when a group starts there. */
  heading?: ((item: T, index: number) => React.ReactNode) | undefined;
  /** "wide" for idea stages, "none" for a list whose rows never have a margin. */
  margins?: RowMargins | undefined;
  /** How many rows the view shows in all its lists, when it has several: the columns of a board. */
  total?: number | undefined;
  className?: string | undefined;
}

/**
 * A list of records. It is one tab stop: arrows or j/k move, Home and End jump,
 * Enter opens. Long lists render only what is on screen, measured against the
 * nearest ScrollPane, so never give a list its own height or overflow.
 */
export function RowList<T>({ label, items, getKey, children, selectedKey, heading, margins = "default", total = items.length, className }: RowListProps<T>) {
  const listRef = React.useRef<HTMLUListElement>(null);
  const [activeKey, setActiveKey] = React.useState<string | null>(null);
  const lastIndex = React.useRef(0);
  const pending = React.useRef<string | null>(null);

  const indexOf = (key: string | null | undefined) => (key == null ? -1 : items.findIndex((item) => getKey(item) === key));
  let active = indexOf(activeKey);
  if (active < 0) active = indexOf(selectedKey);
  // The active record is gone: its place in the list still means something.
  if (active < 0) active = Math.min(lastIndex.current, items.length - 1);
  React.useEffect(() => { if (active >= 0) lastIndex.current = active; });

  const virtual = total > VIRTUAL_FROM;
  const [scrollMargin, setScrollMargin] = React.useState(0);
  const virtualizer = useVirtualizer({
    count: items.length,
    enabled: virtual,
    getScrollElement: () => listRef.current?.closest<HTMLElement>("[data-scroll-pane]") ?? null,
    getItemKey: (index) => getKey(items[index]!),
    estimateSize: () => 59,
    overscan: 8,
    // The row with the tab stop, and perhaps the focus, stays when it is scrolled away.
    rangeExtractor: (range) => {
      const near = defaultRangeExtractor(range);
      return active < 0 || near.includes(active) ? near : [...near, active].sort((a, b) => a - b);
    },
    scrollMargin,
  });
  React.useLayoutEffect(() => {
    const list = listRef.current;
    const pane = list?.closest<HTMLElement>("[data-scroll-pane]");
    if (!virtual || !list || !pane) return;
    const top = list.getBoundingClientRect().top - pane.getBoundingClientRect().top + pane.scrollTop;
    // Sub-pixel noise must not feed back into another render.
    setScrollMargin((current) => (Math.abs(current - top) > 1 ? top : current));
  });

  const focusMounted = (key: string) => {
    const row = [...(listRef.current?.children ?? [])].find((element) => (element as HTMLElement).dataset["rowKey"] === key);
    const control = row?.querySelector<HTMLElement>("[data-row-main]");
    control?.focus();
    return Boolean(control) && document.activeElement === control;
  };
  const focusKey = (key: string) => {
    const index = indexOf(key);
    if (index < 0) return false;
    setActiveKey(key);
    if (focusMounted(key)) return true;
    if (!virtual) return false;
    // Not on screen yet: scroll there, and focus it in the render that brings it in.
    pending.current = key;
    virtualizer.scrollToIndex(index, { align: "auto" });
    return true;
  };
  React.useLayoutEffect(() => {
    if (pending.current && focusMounted(pending.current)) pending.current = null;
  });

  // Registered once; always answers for the rows of the latest render.
  const latest = React.useRef({ focusKey, indexOf, items, getKey });
  latest.current = { focusKey, indexOf, items, getKey };
  React.useEffect(
    () =>
      registerRows({
        focus: (key) => latest.current.focusKey(key),
        neighbour: (key) => {
          const { indexOf: find, items: rows, getKey: keyOf } = latest.current;
          const index = find(key);
          const next = index < 0 ? undefined : (rows[index + 1] ?? rows[index - 1]);
          return next === undefined ? null : keyOf(next);
        },
        isVisible: () => Boolean(listRef.current && !listRef.current.closest("[hidden],[inert]")),
      }),
    [],
  );

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    // Only from the row itself: a menu, field or checkbox inside it keeps its own keys.
    if (!(event.target as HTMLElement).closest("[data-row-main],[data-row-check]")) return;
    const to = {
      ArrowDown: active + 1, j: active + 1, ArrowUp: active - 1, k: active - 1, Home: 0, End: items.length - 1,
    }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    const item = items[Math.min(items.length - 1, Math.max(0, to))];
    if (item !== undefined) focusKey(getKey(item));
  };

  const renderRow = (index: number, place?: React.HTMLAttributes<HTMLLIElement> & { ref?: React.Ref<HTMLLIElement>; "data-index"?: number }) => {
    const item = items[index]!;
    const key = getKey(item);
    const above = heading?.(item, index);
    return (
      <li key={key} data-row-key={key} {...place}>
        {above && <h2 className="gutter border-b border-border-subtle bg-bg-base py-1.5 text-caption font-semibold text-text-secondary">{above}</h2>}
        <RowContext.Provider value={{ tabIndex: index === active ? 0 : -1, label: "", margins }}>
          {children(item, index)}
        </RowContext.Provider>
      </li>
    );
  };

  return (
    <ul
      ref={listRef}
      aria-label={label}
      onKeyDown={onKeyDown}
      onFocus={(event) => {
        const key = (event.target as HTMLElement).closest<HTMLElement>("[data-row-key]")?.dataset["rowKey"];
        if (key) setActiveKey(key);
      }}
      className={cn("@container relative", className)}
      style={virtual ? { height: virtualizer.getTotalSize() } : undefined}
    >
      {virtual
        ? virtualizer.getVirtualItems().map((row) =>
            renderRow(row.index, {
              ref: virtualizer.measureElement,
              "data-index": row.index,
              "aria-setsize": items.length,
              "aria-posinset": row.index + 1,
              className: "absolute inset-x-0 top-0",
              style: { transform: `translateY(${row.start - scrollMargin}px)` },
            }))
        : items.map((_, index) => renderRow(index))}
    </ul>
  );
}

export interface RowProps {
  /** The record's title as plain text. Names the row, its checkbox and its actions. */
  label: string;
  /** What opening does, before the title: "Open paper". */
  verb?: string | undefined;
  /** The fact this kind of record is found by: a citation key, a date, a stage. A record without one keeps its place in the column. */
  margin?: React.ReactNode;
  title: React.ReactNode;
  /** The title is something you read, not something you wrote: set it in the serif. */
  serif?: boolean | undefined;
  secondary?: React.ReactNode;
  /** A StatusLabel, or a short fact. */
  trailing?: React.ReactNode;
  /** RowAction elements, always visible. One at most. */
  actions?: React.ReactNode;
  /** Items for the row's "…" menu. */
  menu?: React.ReactNode;
  /** Open in the inspector. */
  selected?: boolean | undefined;
  /** Shows a checkbox: completing a task, or picking rows in selection mode. */
  checked?: boolean | undefined;
  onCheckedChange?: ((checked: boolean) => void) | undefined;
  /** What the checkbox does, before the title: "Select", "Complete". */
  checkVerb?: string | undefined;
  /** Struck through, for finished tasks. */
  done?: boolean | undefined;
  /** Makes the row a link, so it opens in a new tab like one. */
  href?: string | undefined;
  /** Omit in selection mode: the whole row then toggles the checkbox. */
  onOpen?: (() => void) | undefined;
}

export const Row = React.memo(function Row({
  label, verb, margin, title, serif, secondary, trailing, actions, menu, selected, checked, onCheckedChange, checkVerb = "Select", done, href, onOpen,
}: RowProps) {
  const { tabIndex, margins } = React.useContext(RowContext);
  const id = React.useId();
  const checkable = checked !== undefined;
  const picking = checkable && !onOpen;
  const parts = [margin && `${id}m`, secondary && `${id}s`, trailing && `${id}t`].filter(Boolean).join(" ");
  const open = onOpen && (() => {
    // Already open: Enter goes on to it.
    if (!(selected && usingKeyboard() && focusOpenRecord())) onOpen();
  });
  const main = {
    "data-row-main": "",
    tabIndex,
    "aria-label": verb ? `${verb}: ${label}` : label,
    "aria-describedby": parts || undefined,
    "aria-current": selected || undefined,
    // The title is the control; its hit area is the whole row.
    className: "block w-full text-left outline-none after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-focus",
  } as const;
  const heading = (
    <span dir="auto" className={cn("line-clamp-2 wrap-break-word text-left font-semibold @md:line-clamp-1", serif ? "font-serif text-row" : "text-body leading-5.5", done && "text-text-tertiary line-through")}>
      {title}
    </span>
  );

  return (
    <div
      className={cn(
        "gutter relative grid min-h-14.75 grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 border-b border-border-subtle py-2.25 hover:bg-bg-elevated/50 max-md:py-3 pointer-coarse:py-3",
        COLUMNS[margins],
        (selected || (picking && checked)) && "current-fill hover:bg-primary-50",
      )}
    >
      {margin && (
        <div id={`${id}m`} data-row-fact="" dir="auto" className="text-left text-caption text-text-secondary @md:truncate @md:pt-0.5 @md:text-right">
          {margin}
        </div>
      )}
      {/* On a narrow list the title stands below the menu, clear of its touch area. */}
      <div className={cn("flex min-w-0 gap-1", margins !== "none" && "@md:col-start-2", margin && "@max-md:col-span-2 @max-md:row-start-2 @max-md:mt-1")}>
        {checkable && (
          // As tall as the title's first line: a control of any size sits on its centre.
          <span className="-ml-2 flex h-5.5 shrink-0 items-center max-md:-ml-[min(0.875rem,4vw)] pointer-coarse:-ml-[min(0.875rem,4vw)]">
            <Checkbox
              checked={checked}
              onChange={(event) => onCheckedChange?.(event.target.checked)}
              aria-label={`${checkVerb}: ${label}`}
              aria-describedby={picking ? parts || undefined : undefined}
              tabIndex={tabIndex}
              data-row-check=""
              {...(picking ? { "data-row-main": "" } : {})}
              className={picking ? "after:absolute after:inset-0" : "relative z-10"}
            />
          </span>
        )}
        <div className="min-w-0 flex-1">
          {picking ? heading : href ? (
            <a href={href} onClick={open && ((event) => { if (!event.metaKey && !event.ctrlKey && !event.shiftKey) { event.preventDefault(); open(); } })} {...main}>{heading}</a>
          ) : (
            <button type="button" onClick={open} {...main}>{heading}</button>
          )}
          {secondary && <div id={`${id}s`} dir="auto" className="truncate text-left text-caption text-text-secondary">{secondary}</div>}
        </div>
      </div>
      {(trailing || actions || menu) && (
        // Too narrow for one line, as with enlarged text: the fact goes below, and the menu keeps its corner.
        <div className={cn("flex h-5.5 items-center justify-between gap-2 @max-md:col-start-2 @max-md:row-start-1 @max-2xs:contents", margin && "@max-md:h-4.5")}>
          {trailing && <div id={`${id}t`} data-row-fact="" className="max-w-48 truncate text-caption text-text-secondary @max-2xs:col-span-2 @max-2xs:row-start-3 @max-2xs:max-w-full">{trailing}</div>}
          {(actions || (menu && !picking)) && (
            <RowContext.Provider value={{ tabIndex, label, margins }}>
              <div className="relative z-10 -mr-2 ml-auto flex shrink-0 items-center max-md:-mr-[min(0.875rem,4vw)] pointer-coarse:-mr-[min(0.875rem,4vw)] @max-2xs:col-start-2 @max-2xs:row-start-1 @max-2xs:h-5.5">
                {actions}
                {menu && !picking && <RecordMenu record={label} tabIndex={tabIndex}>{menu}</RecordMenu>}
              </div>
            </RowContext.Provider>
          )}
        </div>
      )}
    </div>
  );
});

/** A button at the end of a row. Its name includes the record, so "Edit" is never just "Edit". */
export function RowAction({ children, ...props }: Omit<ButtonProps, "aria-label"> & { children: string }) {
  const { tabIndex, label } = React.useContext(RowContext);
  return (
    <Button type="button" variant="ghost" size="sm" tabIndex={tabIndex} aria-label={`${children}: ${label}`} {...props}>
      {children}
    </Button>
  );
}

/** Stand-in rows while the first page loads. */
export function RowListSkeleton({ label, rows = 8 }: { label: string; rows?: number }) {
  return (
    <div role="status" aria-label={label} className="@container">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} aria-hidden="true" className="gutter grid min-h-14.75 items-center gap-x-4 border-b border-border-subtle @md:grid-cols-[6rem_minmax(0,40rem)]">
          <div className="h-3 w-16 @md:ml-auto animate-pulse rounded-control bg-bg-elevated" />
          <div className="space-y-2">
            <div className="h-3.5 animate-pulse rounded-control bg-bg-elevated" style={{ width: `${70 - (index % 3) * 15}%` }} />
            <div className="h-3 w-2/5 animate-pulse rounded-control bg-bg-elevated" />
          </div>
        </div>
      ))}
    </div>
  );
}
