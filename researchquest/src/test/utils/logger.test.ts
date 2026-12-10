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
])("prints only the error message in production (case %#)", (error, expected) => {
  vi.stubEnv("DEV", false);
  const output = vi.spyOn(console, "error").mockImplementation(() => {});
  logger.error("failed", error);
  expect(output.mock.calls).toEqual([[expected]]);
});
