import type { ReactNode } from "react";

import { cn } from "@/lib/utils";
import { MoreMenu } from "./Menu";

export interface ViewHeaderProps {
  /** The view's name, as it appears in the sidebar. The page's one h1. */
  title: ReactNode;
  /** How many records the view holds. */
  count?: number | undefined;
  /** What the count counts, for screen readers: "papers". */
  countLabel?: string | undefined;
  /** Menu items: export, select, refresh, everything that is not the primary action. */
  more?: ReactNode;
  /** The one primary action, as a Button. */
  action?: ReactNode;
  className?: string | undefined;
}

export function ViewHeader({ title, count, countLabel, more, action, className }: ViewHeaderProps) {
  return (
    // Wraps, so that enlarged text moves the actions down instead of cutting the title.
    <header className={cn("gutter flex min-h-13 shrink-0 flex-wrap items-center gap-x-2 bg-bg-surface py-1", className)}>
      <div className="flex min-w-0 flex-auto items-baseline gap-2">
        <h1 data-view-heading tabIndex={-1} className="truncate text-title font-semibold outline-none">
          {title}
        </h1>
        {count !== undefined && (
          <p className="text-text-tertiary">
            {count.toLocaleString()}
            {countLabel && <span className="sr-only"> {countLabel}</span>}
          </p>
        )}
      </div>
      {more && <MoreMenu>{more}</MoreMenu>}
      {action}
    </header>
  );
}
