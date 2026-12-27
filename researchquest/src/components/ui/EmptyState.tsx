import type { ComponentPropsWithoutRef, ReactNode } from "react";

import { cn } from "@/lib/utils";

export type EmptyStateProps = Omit<
  ComponentPropsWithoutRef<"div">,
  "children" | "title"
> & {
  readonly title: ReactNode;
  readonly description: ReactNode;
  readonly action?: ReactNode;
};

export function EmptyState({
  title,
  description,
  action,
  className,
  ...props
}: EmptyStateProps) {
  return (
    <div
      {...props}
      role="status"
      aria-live="polite"
      className={cn(
        "mx-auto flex max-w-md flex-col items-start gap-4 px-6 py-12",
        className,
      )}
    >
      <div className="flex flex-col gap-1">
        <h2 className="text-title font-semibold">
          {title}
        </h2>
        <p className="text-text-secondary">{description}</p>
      </div>
      {action !== undefined ? (
        <div className="flex flex-wrap items-center gap-2">
          {action}
        </div>
      ) : null}
    </div>
  );
}
