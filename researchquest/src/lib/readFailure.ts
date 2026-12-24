import { ReadTimeoutError, RowContractError, type ListResource } from "./boundedRead";
import { isRateLimitError } from "./rateLimitRetry";
import type { ResourceErrorKind } from "../store/shellStore";

/** Classify a failed list read from its status and code, never from text shown to the user. */
export function classifyReadError(error: unknown): ResourceErrorKind {
  if (error instanceof RowContractError) return "contract";
  const { status, code, message } = (error ?? {}) as { status?: unknown; code?: unknown; message?: unknown };
  const text = typeof message === "string" ? message : "";
  if (status === 401 || /^PGRST30[1-3]$/.test(String(code)) || /\bjwt\b/i.test(text)) return "auth";
  if (status === 403 || code === "42501") return "forbidden";
  if (isRateLimitError(error)) return "busy";
  if (!navigator.onLine) return "offline";
  if (error instanceof ReadTimeoutError) return "timeout";
  return status === 0 || /fetch|network/i.test(text) ? "network" : "unknown";
}

const COPY: Record<ResourceErrorKind, (resource: string) => string> = {
  offline: (name) => `You're offline, so ${name} couldn't load.`,
  network: (name) => `Couldn't reach the server to load ${name}. Check your connection.`,
  timeout: (name) => `Loading ${name} took too long.`,
  busy: (name) => `The server is busy, so ${name} may be out of date.`,
  auth: (name) => `Your session has ended. Sign in again to load ${name}.`,
  forbidden: (name) => `This account doesn't have access to ${name}.`,
  contract: (name) => `Some ${name} arrived in an unexpected form and couldn't be shown.`,
  unknown: (name) => `Failed to load ${name}.`,
};

/** The message and category to record for a failed read; backend details stay out of both. */
export function describeReadFailure(resource: ListResource, error: unknown): [string, ResourceErrorKind] {
  const kind = classifyReadError(error);
  return [COPY[kind](resource), kind];
}
