import { afterEach, expect, it, vi } from "vitest";
import { logger } from "../../utils/logger";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

it.each(["log", "warn"] as const)("routes %s only in development", level => {
  const output = vi.spyOn(console, level).mockImplementation(() => {});
  vi.stubEnv("DEV", true);
  logger[level]("fixture", 42);
  vi.stubEnv("DEV", false);
  logger[level]("suppressed");
  expect(output.mock.calls).toEqual([["fixture", 42]]);
});

it.each([
  [new Error("safe detail"), "[RQ] failed: safe detail"],
  ["safe detail", "[RQ] failed: safe detail"],
  [undefined, "[RQ] failed"],
  [{ message: "safe detail", headers: { Authorization: "fixture-authorization" } }, "[RQ] failed: safe detail"],
])("prints only a scalar error message in development (case %#)", (error, expected) => {
  vi.stubEnv("DEV", true);
  const output = vi.spyOn(console, "error").mockImplementation(() => {});
  logger.error("failed", error);
  expect(output.mock.calls).toEqual([[expected]]);
});

it.each(["log", "warn"] as const)("redacts nested sensitive properties from %s", level => {
  vi.stubEnv("DEV", true);
  const output = vi.spyOn(console, level).mockImplementation(() => {});
  const getter = vi.fn(() => "fixture-raw");
  const request = {
    headers: [{ Authorization: "fixture-auth", api_key: "fixture-key", Accept: "application/json" }],
    credentials: { accessToken: "fixture-token", SECRET: "fixture-secret", password: "fixture-password" },
    get diagnostic() { return getter(); },
  };
  const copied = { request, again: request, self: null as unknown };
  copied.self = copied;

  logger[level]("fixture", copied);

  const clean = {
    headers: [{ Authorization: "[Redacted]", api_key: "[Redacted]", Accept: "application/json" }],
    credentials: { accessToken: "[Redacted]", SECRET: "[Redacted]", password: "[Redacted]" },
    diagnostic: "[Accessor]",
  };
  expect(output.mock.calls).toEqual([["fixture", { request: clean, again: clean, self: "[Circular]" }]]);
  expect(getter).not.toHaveBeenCalled();
  expect(request.headers[0].Authorization).toBe("fixture-auth");
});

it.each([
  new Error("fixture private detail"),
  "fixture private detail",
  { message: "fixture private detail", headers: { Authorization: "fixture-auth" } },
])("does not log external error detail in production (case %#)", error => {
  vi.stubEnv("DEV", false);
  const output = vi.spyOn(console, "error").mockImplementation(() => {});
  logger.error("Failed to load", error);
  expect(output.mock.calls).toEqual([["[RQ] Failed to load"]]);
});

it("does not unwrap or coerce arbitrary error properties", () => {
  vi.stubEnv("DEV", true);
  const output = vi.spyOn(console, "error").mockImplementation(() => {});
  const getter = vi.fn(() => "fixture private detail");
  logger.error("Failed to load", Object.defineProperty({}, "message", { get: getter }));
  logger.error("Failed to load", { message: { Authorization: "fixture-auth" } });
  expect(getter).not.toHaveBeenCalled();
  expect(output.mock.calls).toEqual([["[RQ] Failed to load"], ["[RQ] Failed to load"]]);
});

it("bounds nested snapshots and hides non-data or unavailable values", () => {
  vi.stubEnv("DEV", true);
  const output = vi.spyOn(console, "log").mockImplementation(() => {});
  const deep = Array.from({ length: 9 }).reduce<unknown>((child) => ({ child }), { token: "fixture-token" });
  const unavailable = new Proxy({}, { ownKeys() { throw new Error("unavailable"); } });
  logger.log(deep, () => "fixture-fn", unavailable, null);
  expect(JSON.stringify(output.mock.calls[0][0])).toContain("[Truncated]");
  expect(output.mock.calls[0].slice(1)).toEqual(["[Function]", "[Unavailable]", null]);
});
