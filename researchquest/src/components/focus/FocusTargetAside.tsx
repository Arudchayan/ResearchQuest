import type { LucideIcon } from "lucide-react";
import { ChevronDown, ChevronRight, Sparkles } from "lucide-react";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { Input } from "../ui/input";
import { EmptyState } from "../ui/EmptyState";
import { ListSkeleton } from "../ui/Skeleton";
import { SyncErrorNotice } from "../layout/SyncErrorNotice";
import type { DataSyncError } from "../../store/shellStore";
import { navigateToView } from "../../lib/softNavigation";
import type {
  FocusEntityType,
  SelectedTarget,
  CollapsedGroups,
  CollapsiblePanel,
} from "./focusUtils";

interface QuickTargetItem {
  id: string;
  title: string;
  meta: string;
  /** Tasks only: on the Today list, as opposed to merely open. */
  planned?: boolean;
}

interface QuickTargetGroup {
  type: FocusEntityType;
  title: string;
  description: string;
  icon: LucideIcon;
  items: QuickTargetItem[];
}

interface FocusInsight {
  title: string;
  detail: string;
}

interface FocusTargetAsideProps {
  /** Per list, so one slow or failed list never hides the others. */
  loading: Record<FocusEntityType, boolean>;
  errors: Record<FocusEntityType, DataSyncError | null>;
  quickTargets: QuickTargetGroup[];
  selectedTarget: SelectedTarget | null;
  handleTargetSelection: (target: SelectedTarget) => void;
  collapsedGroups: CollapsedGroups;
  toggleGroup: (type: FocusEntityType) => void;
  collapsedPanels: Record<CollapsiblePanel, boolean>;
  togglePanel: (panel: CollapsiblePanel) => void;
  focusInsights: FocusInsight[];
  query: string;
  onQueryChange: (value: string) => void;
  freeformDraft: string;
  onFreeformDraftChange: (value: string) => void;
  onFreeformSubmit: () => void;
}

export function FocusTargetAside({
  loading,
  errors,
  quickTargets,
  selectedTarget,
  handleTargetSelection,
  collapsedGroups,
  toggleGroup,
  collapsedPanels,
  togglePanel,
  focusInsights,
  query,
  onQueryChange,
  freeformDraft,
  onFreeformDraftChange,
  onFreeformSubmit,
}: FocusTargetAsideProps) {
  return (
    <aside
      className="min-w-0 space-y-6"
      aria-label="Focus targets and suggestions"
    >
      <Card className="p-4 sm:p-5">
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            onFreeformSubmit();
          }}
        >
          <label htmlFor="focus-freeform" className="sr-only">
            Focus without an entity
          </label>
          <input
            id="focus-freeform"
            value={freeformDraft}
            onChange={(event) => onFreeformDraftChange(event.target.value)}
            placeholder="Or type what you are working on…"
            className="min-h-11 min-w-0 flex-1 rounded-sm border border-border-moderate bg-bg-base px-3 text-small text-text-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
          />
          <Button type="submit" size="sm" disabled={!freeformDraft.trim()}>
            Use
          </Button>
        </form>
      </Card>
      <div className="space-y-4" aria-label="Suggested focus targets">
        <Input
          type="search"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          aria-label="Search notes, papers and tasks"
          placeholder="Search notes, papers and tasks"
        />
          {quickTargets.map((group) => {
            const Icon = group.icon;
            const items = group.items;
            const error = errors[group.type];
            // Rows already here stay usable while the list is read again.
            const pending = loading[group.type] && items.length === 0;
            const searching = query.trim() !== "";
            // Matches are shown even in a group that was folded away.
            const isCollapsed = !searching && collapsedGroups[group.type];
            const planned = items.filter((item) => item.planned);
            const sections = (
              group.type === "task"
                ? [
                    { label: "Today", items: planned },
                    { label: "Other open tasks", items: items.filter((item) => !item.planned) },
                  ]
                : [{ label: group.title, items }]
            ).filter((section) => section.items.length > 0);
            const renderItem = (item: QuickTargetItem) => {
              const isActive =
                selectedTarget?.type === group.type &&
                selectedTarget.id === item.id;
              return (
                <li key={item.id}>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() =>
                      handleTargetSelection({
                        type: group.type,
                        id: item.id,
                      })
                    }
                    className={`h-auto min-h-11 w-full justify-start whitespace-normal rounded-sm px-4 py-3 text-left sm:px-5 ${
                      isActive
                        ? "border-l-2 border-primary-500 bg-primary-50 text-primary-600"
                        : "hover:bg-bg-elevated"
                    }`}
                    aria-pressed={isActive}
                    title={`Focus on ${item.title}`}
                  >
                    <span className="min-w-0">
                      <span className="block wrap-break-word text-small font-semibold text-text-primary">
                        {item.title}
                      </span>
                      <span className="mt-1 block text-caption text-text-tertiary">
                        {item.meta}
                      </span>
                    </span>
                  </Button>
                </li>
              );
            };
            return (
              <Card key={group.type} className="min-w-0 overflow-hidden">
                <Button
                  id={`focus-${group.type}-picker`}
                  type="button"
                  variant="ghost"
                  onClick={() => toggleGroup(group.type)}
                  className="h-auto min-h-11 w-full justify-between whitespace-normal rounded-sm p-4 text-left sm:p-5"
                  aria-expanded={!isCollapsed}
                  aria-controls={`focus-group-${group.type}`}
                >
                  <span className="min-w-0">
                    <span className="flex items-center gap-2 text-small font-semibold text-text-secondary">
                      <Icon
                        className="h-4 w-4 shrink-0 text-text-tertiary"
                        aria-hidden="true"
                      />
                      <span>{group.title}</span>
                    </span>
                    <span className="mt-1 block text-small font-normal text-text-tertiary">
                      {group.description}
                    </span>
                  </span>
                  {isCollapsed ? (
                    <ChevronRight
                      className="h-4 w-4 shrink-0 text-text-tertiary"
                      aria-hidden="true"
                    />
                  ) : (
                    <ChevronDown
                      className="h-4 w-4 shrink-0 text-text-tertiary"
                      aria-hidden="true"
                    />
                  )}
                </Button>

                {!isCollapsed && (
                  <div
                    id={`focus-group-${group.type}`}
                    className="border-t border-border-subtle"
                  >
                    <SyncErrorNotice error={error} className="m-3" />
                    {pending ? (
                      <div
                        className="p-4"
                        role="status"
                        aria-busy="true"
                        aria-label={`Loading ${group.title.toLowerCase()}`}
                      >
                        <ListSkeleton count={3} itemType={group.type} />
                      </div>
                    ) : items.length > 0 ? (
                      <div className="max-h-80 overflow-y-auto">
                        {sections.map((section) => (
                          <div key={section.label}>
                            {group.type === "task" && (
                              <h3 className="px-4 pt-3 text-caption font-semibold text-text-secondary sm:px-5">
                                {section.label}
                              </h3>
                            )}
                            <ul aria-label={section.label} className="divide-y divide-border-subtle">
                              {section.items.map(renderItem)}
                            </ul>
                          </div>
                        ))}
                      </div>
                    ) : error ? null : searching ? (
                      <p role="status" className="p-4 text-small text-text-secondary">
                        No matching {group.title.toLowerCase()}.
                      </p>
                    ) : (
                      <EmptyState
                        className="items-start gap-2 p-4 text-left"
                        title={
                          group.type === "note"
                            ? "No notes yet"
                            : group.type === "paper"
                              ? "No papers to read"
                              : "No active tasks"
                        }
                        description={
                          group.type === "note"
                            ? "Create a note to capture your thinking."
                            : group.type === "paper"
                              ? "Add a paper from the Papers view."
                              : "Add an item on Today, then start a session."
                        }
                      />
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle px-4 py-3 text-caption sm:px-5">
                  <span className="tabular-nums text-text-tertiary">
                    {pending || (error && items.length === 0)
                      ? ""
                      : searching
                      ? `${items.length} matching`
                      : group.type === "task"
                      ? `${planned.length} planned · ${items.length - planned.length} more`
                      : `${items.length} suggested ${group.title.toLowerCase()}`}
                  </span>
                  <Button
                    variant="link"
                    type="button"
                    onClick={() => {
                      const targetView =
                        group.type === "task"
                          ? "tasks"
                          : group.type === "paper"
                            ? "papers"
                            : "notes";
                      navigateToView(targetView);
                    }}
                    className="h-auto min-h-11 px-0 py-0 text-small"
                    title={`Open all ${group.title.toLowerCase()}`}
                    aria-label={`View all ${group.title.toLowerCase()}`}
                  >
                    View all
                  </Button>
                </div>
              </Card>
            );
          })}
      </div>

      <Card className="min-w-0 overflow-hidden">
        <Button
          type="button"
          variant="ghost"
          onClick={() => togglePanel("suggestions")}
          className="h-auto min-h-11 w-full justify-between rounded-sm p-4 text-small font-semibold text-text-secondary sm:p-5"
          aria-expanded={!collapsedPanels.suggestions}
          aria-controls="focus-suggestions"
        >
          <span className="inline-flex items-center gap-2">
            <Sparkles
              className="h-4 w-4 text-text-tertiary"
              aria-hidden="true"
            />
            Suggested moves
          </span>
          {collapsedPanels.suggestions ? (
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-4 w-4" aria-hidden="true" />
          )}
        </Button>
        {!collapsedPanels.suggestions && (
          <div id="focus-suggestions" className="border-t border-border-subtle">
            {focusInsights.length > 0 ? (
              <ul className="space-y-2 p-4 sm:p-5 sm:pt-4">
                {focusInsights.map((insight) => (
                  <li
                    key={insight.title}
                    className="rounded-control border border-border-subtle bg-bg-elevated p-3"
                  >
                    <p className="text-small font-semibold text-text-primary">
                      {insight.title}
                    </p>
                    <p className="mt-1 text-small text-text-secondary">
                      {insight.detail}
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState
                className="items-start gap-2 p-4 text-left sm:p-5"
                title="No suggested moves"
                description="Your library is ready when you are."
              />
            )}
          </div>
        )}
      </Card>
    </aside>
  );
}
