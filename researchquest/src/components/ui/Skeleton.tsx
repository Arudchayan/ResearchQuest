import { cn } from "../../lib/utils";

interface SkeletonProps extends React.HTMLAttributes<HTMLDivElement> {
  className?: string;
}

/**
 * Base skeleton component for loading states
 */
export function Skeleton({ className, ...props }: SkeletonProps) {
  return (
    <div
      className={cn(
        "animate-pulse rounded-control bg-bg-elevated",
        className,
      )}
      aria-label="Loading..."
      role="status"
      {...props}
    />
  );
}

/**
 * Shared chrome for the four entity-card skeletons; each variant differs
 * only in bar widths.
 */
interface EntityCardSkeletonProps {
  titleWidth: string;
  lineWidths?: readonly string[];
  badgeWidth?: string;
  chipWidths?: readonly string[];
  iconSize?: string;
  padding?: string;
}

function EntityCardSkeleton({
  titleWidth,
  lineWidths = [],
  badgeWidth,
  chipWidths = [],
  iconSize = "w-4 h-4 shrink-0",
  padding = "p-3",
}: EntityCardSkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        padding,
        "rounded-md border border-border-subtle bg-bg-surface space-y-2",
      )}
    >
      <div className="flex items-center gap-2">
        <Skeleton className={iconSize} />
        <Skeleton className={cn("h-4", titleWidth)} />
      </div>
      {lineWidths.map((width) => (
        <Skeleton key={width} className={cn("h-3", width)} />
      ))}
      <div className="flex gap-2 mt-2">
        {badgeWidth && <Skeleton className={cn("h-6 rounded-md", badgeWidth)} />}
        {chipWidths.map((width) => (
          <Skeleton key={width} className={cn("h-3", width)} />
        ))}
      </div>
    </div>
  );
}

const CARD_SKELETON_CONFIG = {
  note: {
    titleWidth: "w-3/4",
    lineWidths: ["w-full", "w-2/3"],
    chipWidths: ["w-12", "w-16"],
  },
  paper: {
    titleWidth: "w-4/5",
    lineWidths: ["w-3/5"],
    badgeWidth: "w-20",
    chipWidths: ["w-12"],
  },
  idea: {
    titleWidth: "w-4/5",
    lineWidths: ["w-full", "w-3/4"],
    badgeWidth: "w-24",
    chipWidths: ["w-16"],
  },
  task: {
    titleWidth: "w-4/5",
    lineWidths: ["w-2/3"],
    badgeWidth: "w-16",
    iconSize: "w-5 h-5 rounded shrink-0 mt-0.5",
    padding: "p-4",
  },
  topic: {
    titleWidth: "w-2/3",
    lineWidths: ["w-full", "w-1/2"],
    chipWidths: ["w-12", "w-16"],
  },
} as const;

export type CardSkeletonType = keyof typeof CARD_SKELETON_CONFIG;

export const NoteCardSkeleton = () => (
  <EntityCardSkeleton {...CARD_SKELETON_CONFIG.note} />
);

export const PaperCardSkeleton = () => (
  <EntityCardSkeleton {...CARD_SKELETON_CONFIG.paper} />
);

export const IdeaCardSkeleton = () => (
  <EntityCardSkeleton {...CARD_SKELETON_CONFIG.idea} />
);

export const TaskCardSkeleton = () => (
  <EntityCardSkeleton {...CARD_SKELETON_CONFIG.task} />
);

/**
 * Skeleton for list containers (shows multiple item skeletons)
 */
interface ListSkeletonProps {
  count?: number;
  itemType?: CardSkeletonType;
}

export function ListSkeleton({
  count = 5,
  itemType = "note",
}: ListSkeletonProps) {
  return (
    <div
      className="space-y-2"
      role="status"
      aria-label={`Loading ${itemType}s...`}
    >
      {Array.from({ length: count }).map((_, i) => (
        <EntityCardSkeleton key={i} {...CARD_SKELETON_CONFIG[itemType]} />
      ))}
    </div>
  );
}
