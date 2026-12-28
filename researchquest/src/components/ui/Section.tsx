import { createContext, useContext, useId, type ReactNode } from "react";

import { cn } from "@/lib/utils";

/** The heading level the next Section takes, so nesting never skips one. */
export const HeadingLevel = createContext<2 | 3 | 4>(2);

export interface SectionProps {
  title: ReactNode;
  count?: number | undefined;
  /** One quiet action on the heading line, as a ghost Button. */
  action?: ReactNode;
  /** Only where the surroundings are not a view, an Inspector or a Section: those set it. */
  level?: 2 | 3 | 4 | undefined;
  children: ReactNode;
  className?: string | undefined;
}

/** A titled part of a view or an open record. Separated by space, not by a box. */
export function Section({ title, count, action, level: own, children, className }: SectionProps) {
  const id = useId();
  const around = useContext(HeadingLevel);
  const level = own ?? around;
  const Heading = `h${level}` as const;
  return (
    <section aria-labelledby={id} className={cn("mt-6 first:mt-0", className)}>
      <div className="mb-2 flex min-h-8 flex-wrap items-center gap-x-2">
        <Heading id={id} className="font-semibold">{title}</Heading>
        {count !== undefined && <span className="text-text-tertiary">{count.toLocaleString()}</span>}
        {action && <div className="ml-auto">{action}</div>}
      </div>
      <HeadingLevel.Provider value={level === 2 ? 3 : 4}>{children}</HeadingLevel.Provider>
    </section>
  );
}
