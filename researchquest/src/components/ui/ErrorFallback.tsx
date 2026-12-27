import { AlertTriangle, RefreshCw, Home } from "lucide-react";

import { Button } from "@/components/ui/button";
import { isChunkLoadFailure } from "@/lib/lazyWithReload";

interface ErrorFallbackProps {
  error: Error;
  resetError?: () => void;
  title?: string;
  showHomeButton?: boolean;
}

export function ErrorFallback({
  error,
  resetError,
  title = "Something went wrong",
  showHomeButton = true,
}: ErrorFallbackProps) {
  const handleGoHome = () => {
    window.location.href = "/";
  };

  const isStaleChunk = isChunkLoadFailure(error);

  const handleRetry = () => {
    if (isStaleChunk) {
      // Retrying the same split-chunk import can never succeed: the tab
      // holds a manifest from before the latest deploy. Hard-reload instead.
      window.location.reload();
      return;
    }
    if (resetError) {
      resetError();
    } else {
      window.location.reload();
    }
  };

  // Get user-friendly error message
  const getUserFriendlyMessage = (err: Error) => {
    if (isChunkLoadFailure(err)) {
      return "ResearchQuest was updated while this tab was open. Reload to load the latest version.";
    }

    const message = err.message.toLowerCase();

    if (message.includes("network") || message.includes("fetch")) {
      return "Network connection issue. Please check your internet connection and try again.";
    }

    if (message.includes("unauthorized") || message.includes("401")) {
      return "Your session has expired. Please log in again.";
    }

    if (message.includes("forbidden") || message.includes("403")) {
      return "You don't have permission to access this resource.";
    }

    if (message.includes("not found") || message.includes("404")) {
      return "The requested resource was not found.";
    }

    if (message.includes("timeout")) {
      return "The request took too long. Please try again.";
    }

    return "An unexpected error occurred. This error has not been reported automatically, so please contact support if it keeps happening.";
  };

  // Nothing submits a report on the user's behalf, so offer a prefilled email.
  const supportHref = `mailto:support@researchquest.com?subject=${encodeURIComponent("ResearchQuest error report")}&body=${encodeURIComponent(`What I was doing:\n\nError: ${error.message.slice(0, 500)}`)}`;

  return (
    <div className="min-h-[400px] flex items-center justify-center p-6 bg-bg-base">
      <div className="w-full max-w-md">
        {/* Error Icon */}
        <div className="flex justify-center mb-6">
          <div className="w-16 h-16 rounded-control bg-destructive-bg flex items-center justify-center">
            <AlertTriangle className="w-8 h-8 text-destructive" aria-hidden="true" />
          </div>
        </div>

        {/* Error Title */}
        <h2 className="font-serif text-xl font-bold text-text-primary text-center mb-3">
          {title}
        </h2>

        {/* User-Friendly Message */}
        <p role="alert" className="text-body text-text-secondary text-center mb-6">
          {getUserFriendlyMessage(error)}
        </p>

        {/* Technical Details (Collapsible) */}
        <details className="mb-6 p-4 bg-bg-elevated rounded-lg border border-border-moderate">
          <summary className="text-small font-medium text-text-secondary cursor-pointer hover:text-text-primary transition-colors focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2">
            Technical Details
          </summary>
          <div className="mt-3 space-y-2">
            <p className="text-caption font-mono text-destructive wrap-break-word">
              {error.message}
            </p>
            
          </div>
        </details>

        {/* Action Buttons */}
        <div className="flex gap-3">
          <Button
            type="button"
            onClick={handleRetry}
            className="flex-1"
          >
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
            Try again
          </Button>

          {showHomeButton && (
            <Button
              type="button"
              onClick={handleGoHome}
              variant="outline"
              className="flex-1"
            >
              <Home className="w-4 h-4" aria-hidden="true" />
              Go home
            </Button>
          )}
        </div>

        {/* Support Link */}
        <p className="text-caption text-text-tertiary text-center mt-6">
          If the problem persists, please{" "}
          <a
            href={supportHref}
            className="inline-flex min-h-11 items-center text-primary-500 hover:text-primary-600 underline focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
          >
            contact support
          </a>
        </p>
      </div>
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
    <div
        className={`p-4 rounded-surface bg-destructive-bg border border-destructive ${className}`}
    >
      <div className="flex items-start gap-3">
        <AlertTriangle className="w-5 h-5 text-destructive shrink-0 mt-0.5" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p role="alert" className="mb-2 wrap-break-word text-small text-destructive">
            {message}
          </p>
          {onRetry && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={onRetry}
              className="px-2 text-destructive hover:bg-destructive-bg hover:text-destructive-hover underline"
            >
              {retryLabel}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Network error specific component
 */
export function NetworkError({ onRetry }: { onRetry?: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center p-8 text-center">
        <div className="w-16 h-16 rounded-control bg-warning-bg flex items-center justify-center mb-4">
          <AlertTriangle className="w-8 h-8 text-warning" aria-hidden="true" />
      </div>

      <h3 className="font-serif text-lg font-semibold text-text-primary mb-2">
        Connection Lost
      </h3>

      <p className="text-body text-text-secondary mb-4 max-w-sm">
        Unable to connect to the server. Please check your internet connection.
      </p>

      {onRetry && (
        <Button
          type="button"
          onClick={onRetry}
          className="px-6"
        >
          <RefreshCw className="w-4 h-4" aria-hidden="true" />
          Retry Connection
        </Button>
      )}
    </div>
  );
}
