import { cn } from "@/lib/utils";

/** How much of something is done. Say the numbers in text beside it. */
export function Progress({ label, value, max = 100, className }: { label: string; value: number; max?: number; className?: string }) {
  const share = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={Math.min(max, Math.max(0, value))}
      className={cn("h-1.5 overflow-hidden rounded-full bg-bg-elevated forced-colors:border", className)}
    >
      <div className="h-full bg-primary-500 forced-colors:bg-[Highlight] forced-colors:forced-color-adjust-none" style={{ width: `${share}%` }} />
    </div>
  );
}
