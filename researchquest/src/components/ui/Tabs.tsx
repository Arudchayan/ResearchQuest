import type { ComponentPropsWithoutRef, KeyboardEvent, ReactNode } from "react";

import { cn } from "@/lib/utils";

const tabId = (group: string, value: string) => `${group}-tab-${value}`;
const panelId = (group: string, value: string) => `${group}-panel-${value}`;

export interface TabListProps<T extends string> {
  /** Ties the tabs to their panels. Unique on the page. */
  group: string;
  /** Names the choice: "Format". */
  label: string;
  value: T;
  onChange: (value: T) => void;
  tabs: readonly { value: T; label: ReactNode }[];
  className?: string | undefined;
}

/** Parts of a dialog, one at a time. Arrow keys, Home and End switch between them. */
export function TabList<T extends string>({ group, label, value, onChange, tabs, className }: TabListProps<T>) {
  const onKeyDown = (event: KeyboardEvent) => {
    const at = tabs.findIndex((tab) => tab.value === value);
    const last = tabs.length - 1;
    const to = { ArrowRight: at < last ? at + 1 : 0, ArrowLeft: at > 0 ? at - 1 : last, Home: 0, End: last }[event.key];
    const next = to === undefined ? undefined : tabs[to];
    if (!next) return;
    event.preventDefault();
    onChange(next.value);
    document.getElementById(tabId(group, next.value))?.focus();
  };
  return (
    <div role="tablist" aria-label={label} onKeyDown={onKeyDown} className={cn("flex shrink-0 gap-1 overflow-x-auto border-b border-border-subtle", className)}>
      {tabs.map((tab) => (
        <button
          key={tab.value}
          type="button"
          role="tab"
          id={tabId(group, tab.value)}
          aria-selected={tab.value === value}
          aria-controls={tab.value === value ? panelId(group, tab.value) : undefined}
          tabIndex={tab.value === value ? 0 : -1}
          onClick={() => onChange(tab.value)}
          className={cn(
            "control-size -mb-px max-w-full shrink-0 border-b-2 px-3 text-small -outline-offset-2",
            tab.value === value ? "border-primary-500 font-semibold" : "border-transparent text-text-secondary hover:text-text-primary",
          )}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

/** What the chosen tab shows. Render only the one that is open. */
export function TabPanel({ group, value, ...props }: { group: string; value: string } & ComponentPropsWithoutRef<"div">) {
  return <div role="tabpanel" id={panelId(group, value)} aria-labelledby={tabId(group, value)} {...props} />;
}
