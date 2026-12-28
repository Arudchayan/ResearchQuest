import type { SharedLimits } from "./rateLimit.ts";

/** Boundaries used by the paper Edge handlers. Tests provide in-memory adapters. */
export interface EdgePaperDependencies {
  authenticate(authorization: string): Promise<string | null>;
  fetch: typeof globalThis.fetch;
  readEnv(name: string): string | undefined;
  sharedLimits: SharedLimits;
  /** Millisecond clock; tests inject one to exercise request deadlines deterministically. */
  now?(): number;
}
