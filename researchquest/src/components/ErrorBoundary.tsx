import React, { type ReactNode } from "react";
import { ErrorFallback } from "./ui/ErrorFallback";
import { logger } from "../utils/logger";

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

interface ErrorBoundaryProps {
  children: React.ReactNode;
  fallback?: React.ComponentType<{ error: Error; resetError: () => void }>;
  onError?: (error: Error, errorInfo: React.ErrorInfo) => void;
}

export class ErrorBoundary extends React.Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    // Log error using secure logger
    if (import.meta.env.DEV) {
      logger.error("ErrorBoundary caught an error:", error);
    }

    // Call optional error handler
    this.props.onError?.(error, errorInfo);
  }

  resetError = () => {
    this.setState({ hasError: false, error: null });
  };

  render() {
    if (this.state.hasError && this.state.error) {
      const FallbackComponent = this.props.fallback;

      if (FallbackComponent) {
        return (
          <FallbackComponent
            error={this.state.error}
            resetError={this.resetError}
          />
        );
      }

      return (
        <ErrorFallback error={this.state.error} resetError={this.resetError} />
      );
    }

    return this.props.children;
  }
}

function ViewFallback({ error, resetError }: { error: Error; resetError: () => void }) {
  return <ErrorFallback error={error} resetError={resetError} title="This view stopped working" showHomeButton={false} />;
}

/** Keeps a crash inside one view, so navigation and the other views go on working. */
export const ViewBoundary = ({ children }: { children: ReactNode }) => (
  <ErrorBoundary fallback={ViewFallback}>{children}</ErrorBoundary>
);
