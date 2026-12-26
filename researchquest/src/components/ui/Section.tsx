import { useId, type ReactNode } from "react";

import { cn } from "@/lib/utils";

export interface SectionProps {
  title: ReactNode;
  count?: number;
  /** One quiet action on the heading line, as a ghost Button. */
  action?: ReactNode;
  /** 2 directly under a view title, 3 inside an inspector or another section. */
  level?: 2 | 3;
  children: ReactNode;
  className?: string;
}

/** A titled part of a view or an open record. Separated by space, not by a box. */
export function Section({ title, count, action, level = 2, children, className }: SectionProps) {
  const id = useId();
  const Heading = `h${level}` as const;
  return (
    <section aria-labelledby={id} className={cn("mt-6 first:mt-0", className)}>
      <div className="mb-2 flex min-h-8 items-center gap-2">
        <Heading id={id} className="font-semibold">{title}</Heading>
        {count !== undefined && <span className="text-text-tertiary">{count.toLocaleString()}</span>}
        {action && <div className="ml-auto">{action}</div>}
      </div>
      {children}
    </section>
  );
}
