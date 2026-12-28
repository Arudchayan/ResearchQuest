import type { StoreApi } from "zustand";

/**
 * Stores and module-level caches outlive the components that fill them, so what
 * they hold about one account has to be dropped when another one, or nobody, is
 * signed in. Each registers how to forget here; App runs them all in one step,
 * between unmounting the old workspace and showing anything new.
 */
const forgetters = new Set<() => void>();

export function onAccountChange(forget: () => void): void {
  forgetters.add(forget);
}

/** Put a store back to how it started. */
export function resetOnAccountChange<T>(store: Pick<StoreApi<T>, "setState" | "getInitialState">): void {
  onAccountChange(() => store.setState(store.getInitialState(), true));
}

const keepers = new Set<() => void>();

/** Runs while the old workspace is still on screen, for text that would close with it. */
export function beforeAccountChange(keep: () => void): void {
  keepers.add(keep);
}
export function leaveAccount(): void {
  keepers.forEach((keep) => keep());
}

let account = 0;

/** Taken before a request; false afterwards when the account changed meanwhile, so the answer is not this one's to see. */
export function sameAccount(): () => boolean {
  const started = account;
  return () => started === account;
}

export function forgetAccount(): void {
  account += 1;
  forgetters.forEach((forget) => forget());
}
