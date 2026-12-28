import { Search } from "lucide-react";

import { IconButton } from "../../ui/IconButton";
import { Mark } from "../../ui/Mark";
import { AccountMenu } from "./AccountMenu";

export function MobileHeader({ recoveringRoute }: { recoveringRoute: boolean }) {
  return (
    <header className="flex min-h-[48px] shrink-0 items-center border-b border-border-subtle bg-bg-base pl-4 pr-2 lg:hidden">
      <span className="flex min-w-0 flex-1 items-center gap-2">
        <Mark className="size-5" />
        <span className="truncate font-serif text-row font-semibold">ResearchQuest</span>
      </span>
      <IconButton
        label="Search or jump to"
        onClick={(event) => document.dispatchEvent(new CustomEvent("open-command-palette", { detail: event.currentTarget }))}
      >
        <Search aria-hidden="true" />
      </IconButton>
      <AccountMenu compact recoveringRoute={recoveringRoute} />
    </header>
  );
}
