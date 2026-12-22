import { useEffect } from "react";
import { navigateToView } from "../../lib/softNavigation";
import { useRouteLookupStore } from "../../store/routeLookupStore";
import { Button } from "./button";

const NOUNS = { note: "Note", paper: "Paper", idea: "Idea", topic: "Topic" } as const;

/** The shared wording for a deep link whose record could not be read. */
export function UnavailableMessage({ noun, hint }: { readonly noun: keyof typeof NOUNS; readonly hint?: string }) {
  return (
    <div role="alert">
      <h2 className="text-subtitle font-medium text-text-primary">{NOUNS[noun]} unavailable</h2>
      <p className="mt-2 text-small text-text-secondary">
        This {noun} was removed or you don’t have access to it.{hint && ` ${hint}`}
      </p>
    </div>
  );
}

/** A missing bookmark's wording and its way back to the list. */
export function UnavailableBanner({ noun, onBack, className = "mb-4" }: { readonly noun: "paper" | "idea" | "topic"; readonly onBack: () => void; readonly className?: string }) {
  return (
    <div className={`flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-card border border-border-moderate bg-bg-elevated p-4 ${className}`}>
      <UnavailableMessage noun={noun} />
      <Button type="button" variant="outline" onClick={onBack}>
        Back to {noun}s
      </Button>
    </div>
  );
}

/** Recovery for a missing Paper or Idea bookmark, shown above its list. */
export function RouteUnavailableBanner({ resource, hasSelection, className = "mb-4" }: { readonly resource: "papers" | "ideas"; readonly hasSelection: boolean; readonly className?: string }) {
  const unavailable = useRouteLookupStore((state) => state.unavailable?.resource === resource);
  const setUnavailable = useRouteLookupStore((state) => state.setUnavailable);
  // Opening another record moves on from the missing one.
  useEffect(() => {
    if (unavailable && hasSelection) setUnavailable(null);
  }, [unavailable, hasSelection, setUnavailable]);
  if (!unavailable || hasSelection) return null;

  return (
    <UnavailableBanner
      noun={resource === "papers" ? "paper" : "idea"}
      className={className}
      onBack={() => {
        setUnavailable(null);
        navigateToView(resource, `/${resource}`);
        document.getElementById("main-content")?.focus({ preventScroll: true });
      }}
    />
  );
}
