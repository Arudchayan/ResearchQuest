import { PinnedRecords } from "../offline/OfflinePins";

export type ProfileStartupIssue = "missing" | "error";

const COPY: Record<
  ProfileStartupIssue,
  { title: string; body: string; retry: string }
> = {
  missing: {
    title: "Your profile isn't ready yet",
    body: "You're signed in, but your ResearchQuest profile hasn't been provisioned yet. This usually finishes shortly after an account is first created. Check again in a moment; you don't need to sign in again.",
    retry: "Check again",
  },
  error: {
    title: "We couldn't load your profile",
    body: "You're still signed in. Reading your profile failed, which is usually temporary. Try again; you don't need to re-enter your credentials.",
    retry: "Try again",
  },
};

export function ProfileStartupScreen({
  issue,
  userId,
  onRetry,
  onSignOut,
}: {
  issue: ProfileStartupIssue;
  userId?: string;
  onRetry: () => void;
  onSignOut: () => void;
}) {
  const copy = COPY[issue];
  return (
    <main className="min-h-screen flex items-center justify-center bg-bg-base p-6">
      <div
        role="alert"
        data-testid={`profile-startup-${issue}`}
        className="w-full max-w-md p-8 bg-bg-elevated border border-border-subtle rounded-md shadow-lg text-center"
      >
        <h1 className="font-serif text-title font-bold text-text-primary mb-2">
          {copy.title}
        </h1>
        <p className="text-small text-text-secondary mb-6">{copy.body}</p>
        <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
          <button
            type="button"
            onClick={onRetry}
            className="px-4 py-2 bg-primary-500 text-bg-base rounded-md hover:bg-primary-600 transition-colors font-medium focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
          >
            {copy.retry}
          </button>
          <button
            type="button"
            onClick={onSignOut}
            className="px-4 py-2 border border-border-moderate text-text-secondary rounded-md hover:bg-bg-surface hover:text-text-primary transition-colors font-medium"
          >
            Sign out
          </button>
        </div>
        {/* Signed in but unreachable: pinned copies are still readable. */}
        <div className="mt-6 empty:hidden"><PinnedRecords userId={userId} /></div>
      </div>
    </main>
  );
}
