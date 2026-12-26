import { PinnedRecords } from "../offline/OfflinePins";
import { Button } from "../ui/button";
import { Mark } from "../ui/Mark";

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
    <main className="h-screen-dynamic overflow-y-auto bg-bg-base px-6 pb-8 pt-[12vh]">
      <div role="alert" data-testid={`profile-startup-${issue}`} className="mx-auto max-w-md">
        <Mark className="size-10" />
        <h1 className="mt-4 font-serif text-record font-semibold">{copy.title}</h1>
        <p className="mt-1 text-text-secondary">{copy.body}</p>
        <div className="mt-6 flex flex-wrap gap-2">
          <Button onClick={onRetry}>{copy.retry}</Button>
          <Button variant="outline" onClick={onSignOut}>Sign out</Button>
        </div>
        {/* Signed in but unreachable: pinned copies are still readable. */}
        <div className="mt-6 empty:hidden"><PinnedRecords userId={userId} /></div>
      </div>
    </main>
  );
}
