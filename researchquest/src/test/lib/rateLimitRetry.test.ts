import { describe, it, expect, vi } from "vitest";
import { GatewayError } from "../../lib/apiGateway";
import { isRateLimitError, retryOnRateLimit } from "../../lib/rateLimitRetry";

const limited = (retryAfterMs?: number) =>
  new GatewayError("Rate limit exceeded", { status: 429, code: "RATE_LIMITED", retryAfterMs });

describe("rate limit retry", () => {
  it("recognises throttled reads", () => {
    expect(isRateLimitError(limited())).toBe(true);
    expect(isRateLimitError({ message: "Rate limit exceeded" })).toBe(true);
    expect(isRateLimitError(new GatewayError("nope", { status: 403, code: "X" }))).toBe(false);
    expect(isRateLimitError(null)).toBe(false);
  });

  it("waits for Retry-After and then succeeds", async () => {
    const sleep = vi.fn().mockResolvedValue(undefined);
    const op = vi.fn().mockRejectedValueOnce(limited(3000)).mockResolvedValue("ok");
    await expect(retryOnRateLimit(op, sleep)).resolves.toBe("ok");
    expect(sleep).toHaveBeenCalledExactlyOnceWith(3000);
  });

  it("gives up after a bounded number of retries", async () => {
    const sleep = vi.fn().mockResolvedValue(undefined);
    const op = vi.fn().mockRejectedValue(limited());
    await expect(retryOnRateLimit(op, sleep)).rejects.toBeInstanceOf(GatewayError);
    expect(op).toHaveBeenCalledTimes(3);
    expect(sleep.mock.calls.map(([ms]) => ms)).toEqual([1000, 2000]);
  });

  it("does not retry other failures", async () => {
    const sleep = vi.fn();
    const op = vi.fn().mockRejectedValue(new Error("boom"));
    await expect(retryOnRateLimit(op, sleep)).rejects.toThrow("boom");
    expect(op).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });
});
