import { useId } from "react";
import { Search } from "lucide-react";

import type { AppView } from "../../../lib/router";
import { pathForView } from "../../../lib/softNavigation";
import { cn } from "../../../lib/utils";
import { useAppStore } from "../../../store/appStore";
import { Mark } from "../../ui/Mark";
import { AccountMenu } from "./AccountMenu";
import { isMac } from "./platform";
import { libraryItems, planItems } from "./navigation";
import { useNavCounts, type NavCount } from "./useNavCounts";

function NavLink({ id, label, current, count }: { id: AppView; label: string; current: boolean; count?: NavCount }) {
  const describe = useId();
  return (
    <li className="relative">
      <a
        href={pathForView(id)}
        aria-current={current ? "page" : undefined}
        aria-describedby={count ? describe : undefined}
        className={cn(
          "flex min-h-8 items-center overflow-hidden rounded-control py-1 pl-2.5 pr-12 -outline-offset-2",
          current ? "current-fill font-semibold" : "text-text-secondary hover:bg-bg-elevated hover:text-text-primary",
        )}
      >
        {label}
      </a>
      {count && (
        <>
          <span aria-hidden="true" className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-caption text-text-secondary">{count.text}</span>
          <span id={describe} hidden>{count.description}</span>
        </>
      )}
    </li>
  );
}

export function Sidebar({ recoveringRoute = false }: { recoveringRoute?: boolean }) {
  const libraryLabel = useId();
  const currentView = useAppStore((state) => state.currentView);
  const counts = useNavCounts();
  const link = (item: { id: AppView; label: string }) => (
    <NavLink key={item.id} id={item.id} label={item.label} current={!recoveringRoute && currentView === item.id} count={counts[item.id]} />
  );

  return (
    <aside aria-label="Sidebar" className="flex h-full w-54 shrink-0 flex-col border-r border-border-subtle bg-bg-base px-2 max-lg:hidden">
      <div className="flex min-h-13 shrink-0 items-center gap-2 px-2.5">
        <Mark className="size-5" />
        <span className="font-serif text-row font-semibold">ResearchQuest</span>
      </div>
      <button
        type="button"
        onClick={(event) => document.dispatchEvent(new CustomEvent("open-command-palette", { detail: event.currentTarget }))}
        aria-keyshortcuts="Control+K Meta+K"
        className="flex min-h-8 shrink-0 items-center gap-2 rounded-control border border-border-moderate bg-bg-surface px-2.5 text-small text-text-secondary hover:border-border-strong hover:text-text-primary"
      >
        <Search aria-hidden="true" className="size-4 shrink-0" />
        <span className="flex-1 truncate text-left">Search or jump to</span>
        <kbd aria-hidden="true" className="font-sans text-caption text-text-tertiary">{isMac ? "⌘K" : "Ctrl K"}</kbd>
      </button>
      <nav aria-label="Primary" className="-mx-2 min-h-0 flex-1 overflow-y-auto px-2 pt-2">
        <ul className="space-y-px">{planItems.map(link)}</ul>
        <p id={libraryLabel} className="px-2.5 pb-1 pt-3 text-caption text-text-secondary">Library</p>
        <ul aria-labelledby={libraryLabel} className="space-y-px">{libraryItems.map(link)}</ul>
      </nav>
      <div className="shrink-0 py-2">
        <AccountMenu recoveringRoute={recoveringRoute} />
      </div>
    </aside>
  );
}
