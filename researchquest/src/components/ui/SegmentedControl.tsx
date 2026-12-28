import { useId, type ReactNode } from "react";

import { cn } from "@/lib/utils";

export interface SegmentedControlProps<T extends string> {
  /** Names the choice: "View". */
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: readonly { value: T; label: ReactNode }[];
  className?: string | undefined;
}

/** Two to four choices that are all worth seeing. More than four is a Select. */
export function SegmentedControl<T extends string>({ label, value, onChange, options, className }: SegmentedControlProps<T>) {
  const name = useId();
  return (
    <div role="radiogroup" aria-label={label} className={cn("inline-flex max-w-full flex-wrap rounded-control border border-border-moderate bg-bg-surface p-px", className)}>
      {options.map((option) => (
        <label
          key={option.value}
          className="relative inline-flex min-h-7 flex-1 cursor-pointer items-center justify-center whitespace-nowrap rounded-sm px-3 text-small text-text-secondary hover:text-text-primary has-checked:bg-primary-50 has-checked:font-semibold has-checked:text-text-primary has-focus-visible:outline-2 has-focus-visible:outline-offset-1 has-focus-visible:outline-focus max-md:min-h-10.5 pointer-coarse:min-h-10.5 forced-colors:has-checked:bg-[Highlight] forced-colors:has-checked:text-[HighlightText] forced-colors:forced-color-adjust-none"
        >
          {/* A native radio brings the arrow keys, the group semantics and form behaviour with it. */}
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={option.value === value}
            onChange={() => onChange(option.value)}
            className="absolute inset-0 cursor-pointer opacity-0"
          />
          {option.label}
        </label>
      ))}
    </div>
  );
}
