export function extractFunctionErrorMessage(
  error: any,
  fallback: string,
): string {
  if (!error) return fallback;

  if (typeof error === "string" && error.trim()) return error;

  const candidates: any[] = [];

  if (error.context) {
    const context = error.context;
    candidates.push(context.body, context.response);
    if (context.response) {
      candidates.push(context.response.error, context.response.data);
    }
  }

  if (error.error) {
    candidates.push(error.error);
  }

  for (const candidate of candidates) {
    if (!candidate) continue;
    if (typeof candidate === "string") {
      if (candidate.trim()) return candidate;
      continue;
    }

    if (typeof candidate.message === "string" && candidate.message.trim()) {
      return candidate.message.trim();
    }

    if (candidate.error) {
      if (typeof candidate.error === "string" && candidate.error.trim()) {
        return candidate.error.trim();
      }

      if (
        typeof candidate.error.message === "string" &&
        candidate.error.message.trim()
      ) {
        return candidate.error.message.trim();
      }
    }
  }

  if (typeof error.message === "string" && error.message.trim()) {
    return error.message.trim();
  }

  return fallback;
}

const AUTH_ERROR_COPY = {
  invalidCredentials: "Invalid email or password. Please try again.",
  emailNotConfirmed: "Please confirm your email address before signing in.",
  offline:
    "We couldn't reach the sign-in service. Check your connection, then retry.",
  throttled:
    "Too many sign-in attempts. Please wait a moment before trying again.",
} as const;

export type AuthErrorKind =
  | "invalidCredentials"
  | "emailNotConfirmed"
  | "offline"
  | "throttled"
  | "other";

function readField(error: unknown, key: string): unknown {
  return error && typeof error === "object"
    ? (error as Record<string, unknown>)[key]
    : undefined;
}

/**
 * Classify a provider sign-in failure without exposing anything about the
 * account: only transport, throttling and the two existing credential cases
 * are distinguished.
 */
export function classifyAuthError(error: unknown): AuthErrorKind {
  const raw = extractFunctionErrorMessage(error, "").toLowerCase();
  const status = readField(error, "status");
  const code = String(readField(error, "code") ?? "").toLowerCase();
  const name = String(readField(error, "name") ?? "");

  if (raw.includes("invalid login credentials")) return "invalidCredentials";
  if (raw.includes("email not confirmed")) return "emailNotConfirmed";
  if (
    status === 429 ||
    code.includes("rate_limit") ||
    raw.includes("rate limit") ||
    raw.includes("too many requests")
  ) {
    return "throttled";
  }
  if (
    name === "AuthRetryableFetchError" ||
    status === 0 ||
    raw.includes("failed to fetch") ||
    raw.includes("networkerror") ||
    raw.includes("network request failed") ||
    raw.includes("load failed")
  ) {
    return "offline";
  }
  return "other";
}

/** Map provider auth errors to the copy already used on the sign-in door. */
export function toFriendlyAuthError(error: unknown, fallback: string): string {
  const kind = classifyAuthError(error);
  return kind === "other" ? fallback : AUTH_ERROR_COPY[kind];
}
