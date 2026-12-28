import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";
import { Button } from "../ui/button";

/** max-h-36, and the line more that is shown rather than hidden behind a button of the same height. */
const LIMIT_REM = 9 + 1.5;

/** Text of any length, cut off at a height until someone asks for the rest. `what` names it: "description". */
export function LongText({ what, className, children }: { what: string; className?: string | undefined; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const measure = () => setLong(element.scrollHeight > LIMIT_REM * rem);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [children]);
  return (
    <>
      <div ref={ref} className={cn("wrap-break-word", className, long && !open && "max-h-36 overflow-hidden")}>{children}</div>
      {long && (
        <Button type="button" variant="ghost" size="sm" aria-expanded={open} className="-ml-2" onClick={() => setOpen(!open)}>
          {open ? "Show less" : "Show all"}<span className="sr-only"> of the {what}</span>
        </Button>
      )}
    </>
  );
}
