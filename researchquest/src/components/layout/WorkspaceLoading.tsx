import { Mark } from "../ui/Mark";

/** The frame of the workspace, so it fills in rather than replacing a splash screen. */
export function WorkspaceLoading() {
  return (
    <div role="status" className="flex h-screen-dynamic bg-bg-base">
      <div className="w-54 shrink-0 border-r border-border-subtle px-4.5 max-lg:hidden">
        <span className="flex min-h-13 items-center gap-2">
          <Mark className="size-5" />
          <span className="font-serif text-row font-semibold">ResearchQuest</span>
        </span>
      </div>
      <div className="gutter flex-1 bg-bg-surface py-4">
        {/* Said at once, shown only if it takes long enough to wonder. */}
        <p className="animate-fade-in text-text-secondary [animation-delay:700ms] [animation-fill-mode:both]">Loading your workspace…</p>
      </div>
    </div>
  );
}
