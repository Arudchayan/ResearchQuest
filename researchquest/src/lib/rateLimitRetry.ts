import { GatewayError } from "./apiGateway";

const MAX_RETRIES = 2;
const BASE_DELAY_MS = 1000;
const MAX_DELAY_MS = 8000;

/** True for a throttled read: HTTP 429 from the gateway or a rate-limit message from the backend. */
export function isRateLimitError(error: unknown): boolean {
  if (error instanceof GatewayError) return error.status === 429;
  if (!error || typeof error !== "object") return false;
  const { status, code, message } = error as {
    status?: unknown;
    code?: unknown;
    message?: unknown;
  };
  return (
    status === 429 ||
    code === "429" ||
    (typeof message === "string" && /rate limit|too many requests/i.test(message))
  );
}

/**
 * Runs `operation`, retrying a bounded number of times only when the failure
 * is a rate limit, waiting for the server's Retry-After when it sent one.
 */
export async function retryOnRateLimit<T>(
  operation: () => Promise<T>,
  sleep: (ms: number) => Promise<void> = (ms) =>
    new Promise((resolve) => setTimeout(resolve, ms)),
): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      if (!isRateLimitError(error) || attempt >= MAX_RETRIES) throw error;
      const asked = error instanceof GatewayError ? error.retryAfterMs : null;
      await sleep(Math.min(asked ?? BASE_DELAY_MS * 2 ** attempt, MAX_DELAY_MS));
    }
  }
}
