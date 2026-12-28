import * as React from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Search, X } from "lucide-react";

import { cn } from "@/lib/utils";
import { Button } from "./button";
import { IconButton } from "./IconButton";
import { Input, Select } from "./input";

export interface SearchFieldProps {
  /** Names the field: "Search papers". */
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** Says what is searched: "Titles, authors, abstracts". */
  placeholder?: string | undefined;
  className?: string | undefined;
  inputRef?: React.Ref<HTMLInputElement> | undefined;
}

export function SearchField({ label, value, onChange, placeholder, className, inputRef }: SearchFieldProps) {
  const own = React.useRef<HTMLInputElement>(null);
  React.useImperativeHandle(inputRef, () => own.current as HTMLInputElement, []);
  const clear = () => {
    onChange("");
    own.current?.focus();
  };
  return (
    <div className={cn("relative min-w-[min(12.5rem,100%)]", className)}>
      <Search aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-text-tertiary" />
      <Input
        ref={own}
        type="search"
        aria-label={label}
        placeholder={placeholder ?? label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Escape" || !value) return;
          event.preventDefault();
          clear();
        }}
        className="truncate pl-8 pr-11 [&::-webkit-search-cancel-button]:hidden"
      />
      {value && (
        <IconButton label="Clear search" onClick={clear} className="absolute right-0 top-1/2 -translate-y-1/2">
          <X aria-hidden="true" />
        </IconButton>
      )}
    </div>
  );
}

export interface ActiveFilter {
  id: string;
  /** Reads on its own: "Reading", "AI Agents", "2019 to 2023". */
  label: string;
  onRemove: () => void;
}

export interface ToolbarProps {
  /** Names the toolbar's records: "papers". */
  noun: string;
  search?: Omit<SearchFieldProps, "label" | "className"> & { label?: string } | undefined;
  /** FilterField elements. They open under one Filter button. */
  filters?: React.ReactNode;
  /** What is narrowing the list now. Drives the count on the button and the removable tokens. */
  active?: readonly ActiveFilter[] | undefined;
  onClearFilters?: (() => void) | undefined;
  sort?: ({ value: string; onChange: (value: string) => void; options: readonly { value: string; label: string }[] }) | undefined;
  /** One more control that belongs with the list, such as a SegmentedControl. */
  children?: React.ReactNode;
}

/** The width of the filter popover, `md:w-80`. */
const POPOVER_PX = 320;

/**
 * The controls that narrow or order a list. Search never drops below 200px;
 * on a phone the sort order moves into the filter sheet to leave it room.
 */
export function Toolbar({ noun, search, filters, active = [], onClearFilters, sort, children }: ToolbarProps) {
  const [open, setOpen] = React.useState(false);
  const filterButton = React.useRef<HTMLButtonElement>(null);
  const [fromLeft, setFromLeft] = React.useState(false);
  const sortSelect = (className?: string) =>
    sort && (
      <Select aria-label={`Sort ${noun}`} value={sort.value} onChange={(event) => sort.onChange(event.target.value)} className={className}>
        {sort.options.map((option) => (
          <option key={option.value} value={option.value}>{option.label}</option>
        ))}
      </Select>
    );

  return (
    <div role="group" aria-label={`Find ${noun}`} className="gutter shrink-0 border-b border-border-subtle bg-bg-surface pb-2.5">
      <div className="flex flex-wrap items-center gap-2">
        {search && <SearchField label={`Search ${noun}`} {...search} // Ends where the title column of the rows below ends.
          className="max-w-192 flex-[1_1_12.5rem] md:flex-[1_1_15rem]" />}
        {filters && (
          <Dialog.Root
            modal={false}
            open={open}
            onOpenChange={(next) => {
              // In a narrow pane the toolbar wraps and the button lands on the left,
              // where a popover hung from its right edge would leave the pane.
              const button = filterButton.current?.getBoundingClientRect();
              const pane = filterButton.current?.closest('[role="group"]')?.getBoundingClientRect();
              if (next && button && pane) setFromLeft(button.right - pane.left < POPOVER_PX);
              setOpen(next);
            }}
          >
            <div className="relative">
              <Dialog.Trigger asChild>
                <Button
                  ref={filterButton}
                  type="button"
                  variant="outline"
                  className="max-md:px-2"
                  aria-label={active.length > 0 ? `Filter ${active.length} active` : undefined}
                >
                  Filter
                  {active.length > 0 && (
                    <span className="min-w-4.5 rounded-full bg-primary-500 px-1 text-center text-caption text-bg-base">
                      {active.length}
                    </span>
                  )}
                </Button>
              </Dialog.Trigger>
              {open && <div aria-hidden="true" className="fixed inset-0 z-overlay bg-overlay md:hidden" />}
              <Dialog.Content
                aria-describedby={undefined}
                className={cn(
                  "z-overlay flex flex-col gap-4 border border-border-subtle bg-bg-surface p-4 shadow-md animate-fade-in max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:max-h-[80dvh] max-md:overflow-y-auto max-md:rounded-t-surface max-md:pb-[calc(1rem+env(safe-area-inset-bottom))] md:absolute md:top-full md:mt-1 md:w-80 md:rounded-surface",
                  fromLeft ? "md:left-0" : "md:right-0",
                )}
              >
                <Dialog.Title className="font-semibold">Filter {noun}</Dialog.Title>
                {sort && <FilterField label="Sort" className="md:hidden">{sortSelect("w-full")}</FilterField>}
                {filters}
                <div className="flex flex-wrap justify-end gap-2">
                  {onClearFilters && (
                    <Button type="button" variant="ghost" disabled={active.length === 0} onClick={onClearFilters}>
                      Clear filters
                    </Button>
                  )}
                  <Dialog.Close asChild>
                    <Button type="button" variant="outline">Done</Button>
                  </Dialog.Close>
                </div>
              </Dialog.Content>
            </div>
          </Dialog.Root>
        )}
        {sortSelect(cn("w-44 max-w-full", filters && "max-md:hidden"))}
        {children}
      </div>
      {active.length > 0 && (
        <ul aria-label="Active filters" className="mt-2 flex flex-wrap gap-2">
          {active.map((filter) => (
            <li key={filter.id} className="min-w-0">
              <button
                type="button"
                aria-label={`Remove filter: ${filter.label}`}
                onClick={() => {
                  // This button is about to go; the one that sets filters stays.
                  filterButton.current?.focus();
                  filter.onRemove();
                }}
                className="inline-flex min-h-6 max-w-full items-center gap-1 rounded-control bg-primary-50 px-2 text-caption hover:text-primary-500 pointer-coarse:min-h-11"
              >
                <span className="truncate">{filter.label}</span>
                <X aria-hidden="true" className="size-3.5 shrink-0" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** One labelled control in the filter popover. Pass a Select, an Input or a SegmentedControl. */
export function FilterField({ label, className, children }: { label: string; className?: string; children: React.ReactNode }) {
  return (
    <div role="group" aria-label={label} className={cn("flex flex-col gap-1", className)}>
      <span aria-hidden="true" className="text-caption text-text-secondary">{label}</span>
      {children}
    </div>
  );
}
