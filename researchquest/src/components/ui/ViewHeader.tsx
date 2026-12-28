import { useEffect, useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";
import { MoreMenu } from "./Menu";

export interface ViewHeaderProps {
  /** The view's name, as it appears in the sidebar. The page's one h1. */
  title: ReactNode;
  /** From useRecordCount: "14", "100+" while older records are not loaded, or null while it is not known. */
  count?: string | null | undefined;
  /** How many of them the search and filters leave. Omit while nothing narrows the list. */
  matches?: number | undefined;
  /** What is counted: "papers". */
  countLabel?: string | undefined;
  /** Menu items: export, select, refresh, everything that is not the primary action. */
  more?: ReactNode;
  /** The one primary action, as a Button. */
  action?: ReactNode;
  className?: string | undefined;
}

export function ViewHeader({ title, count, matches, countLabel = "", more, action, className }: ViewHeaderProps) {
  const shown = matches === undefined ? count : `${matches.toLocaleString()}${count ? ` of ${count}` : ""}`;
  return (
    // Wraps, so that enlarged text moves the actions down instead of cutting the title.
    <header className={cn("gutter flex min-h-13 shrink-0 flex-wrap items-center gap-x-2 bg-bg-surface py-1", className)}>
      <div className="flex min-w-0 flex-auto items-baseline gap-2 py-1.5">
        <h1 data-view-heading tabIndex={-1} className="truncate text-title font-semibold outline-none">
          {title}
        </h1>
        {shown && (
          <p className="whitespace-nowrap text-text-tertiary">
            {shown}
            <span className="sr-only"> {countLabel}</span>
          </p>
        )}
        <Announcement>{matches === undefined ? "" : matches === 0 ? `No ${count?.endsWith("+") ? "loaded " : ""}${countLabel} match` : `${shown} ${countLabel} match`}</Announcement>
      </div>
      {more && <MoreMenu>{more}</MoreMenu>}
      {action}
    </header>
  );
}

/** Tells a screen reader the result of a search once the typing stops, not at every letter. */
function Announcement({ children }: { children: string }) {
  const [text, setText] = useState("");
  useEffect(() => {
    const timer = window.setTimeout(() => setText(children), 600);
    return () => window.clearTimeout(timer);
  }, [children]);
  return <span role="status" className="sr-only">{text}</span>;
}
