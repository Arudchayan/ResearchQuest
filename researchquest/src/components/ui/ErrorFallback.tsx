import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { isChunkLoadFailure } from "@/lib/lazyWithReload";
import { cn } from "@/lib/utils";

interface ErrorFallbackProps {
  error: Error;
  resetError?: () => void;
  title?: string;
  showHomeButton?: boolean;
  /** Another way out, as a Button. */
  children?: ReactNode;
}

/** What went wrong, in words someone can act on. */
function explain(error: Error): string {
  if (isChunkLoadFailure(error)) {
    return navigator.onLine === false
      ? "You are offline, and this part of ResearchQuest is not on this device yet. Connect, then try again."
      : "ResearchQuest was updated while this tab was open. Try again to load the latest version.";
  }
  const message = error.message.toLowerCase();
  if (message.includes("network") || message.includes("fetch")) return "The server could not be reached. Check your connection, then try again.";
  if (message.includes("unauthorized") || message.includes("401")) return "Your session has ended. Sign in again.";
  if (message.includes("forbidden") || message.includes("403")) return "You do not have permission to open this.";
  if (message.includes("not found") || message.includes("404")) return "This was not found.";
  if (message.includes("timeout")) return "The server took too long to answer. Try again.";
  return "This error has not been reported automatically, so please tell us if it keeps happening.";
}

/** Stands in for a view, or the whole app, that could not be shown. */
export function ErrorFallback({ error, resetError, title = "Something went wrong", showHomeButton = true, children }: ErrorFallbackProps) {
  // Nothing submits a report on the user's behalf, so offer a prefilled email.
  const supportHref = `mailto:support@researchquest.com?subject=${encodeURIComponent("ResearchQuest error report")}&body=${encodeURIComponent(`What I was doing:\n\nError: ${error.message.slice(0, 500)}`)}`;
  return (
    <div className="gutter mx-auto max-w-xl py-12">
      <h2 className="text-title font-semibold">{title}</h2>
      <p role="alert" className="mt-1 text-text-secondary">{explain(error)}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button
          type="button"
          onClick={() => {
            // This page still names the old file, so asking for it again cannot succeed: load the page anew.
            if (resetError && !isChunkLoadFailure(error)) resetError();
            else window.location.reload();
          }}
        >
          Try again
        </Button>
        {showHomeButton && <Button type="button" variant="outline" onClick={() => { window.location.href = "/"; }}>Go to Today</Button>}
        {children}
        <Button asChild variant="ghost"><a href={supportHref}>Contact support</a></Button>
      </div>
      <details className="mt-6 text-small text-text-secondary">
        <summary className="w-fit cursor-pointer py-1">Technical details</summary>
        <p className="mt-1 wrap-break-word font-mono text-caption">{error.message}</p>
      </details>
    </div>
  );
}

/**
 * Inline error message component for smaller errors
 */
interface InlineErrorProps {
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
  className?: string;
}

export function InlineError({
  message,
  onRetry,
  retryLabel = "Try again",
  className = "",
}: InlineErrorProps) {
  return (
    <div className={cn("flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 rounded-control bg-destructive-bg py-1 pl-3 pr-1 text-small", className)}>
      <p role="alert" className="min-w-0 flex-[1_1_16rem] wrap-break-word py-1 text-destructive">
        {message}
      </p>
      {onRetry && (
        <Button type="button" variant="ghost" size="sm" onClick={onRetry}>
          {retryLabel}
        </Button>
      )}
    </div>
  );
}
