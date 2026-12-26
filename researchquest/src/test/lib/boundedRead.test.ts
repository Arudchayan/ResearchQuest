import { afterEach, describe, expect, it, vi } from "vitest";
import { GatewayError, listViaGateway, listWithGatewayFallback } from "../../lib/apiGateway";
import {
  checkRows, isValidRow, LIST_READ_TIMEOUT_MS, ReadTimeoutError, RowContractError, waitWithinReadDeadline, withDeadline,
} from "../../lib/boundedRead";
import { classifyReadError, describeReadFailure } from "../../lib/readFailure";
import { retryOnRateLimit } from "../../lib/rateLimitRetry";
import { supabase } from "../../lib/supabase";

const paper = { id: "p1", user_id: "u1", title: "Kept", authors: [], added_later: { any: 1 } };

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("bounded reads", () => {
  it.each([false, true])("reports the typed timeout even when transport rejects on abort (%s)", async (rejectsOnAbort) => {
    vi.useFakeTimers();
    let signal: AbortSignal | undefined;
    const read = withDeadline((given) => {
      signal = given;
      return new Promise<never>((_, reject) => {
        if (rejectsOnAbort) given.addEventListener("abort", () => reject(new Error("Transport abort")), { once: true });
      });
    });
    const outcome = read.catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(LIST_READ_TIMEOUT_MS);
    expect(await outcome).toBeInstanceOf(ReadTimeoutError);
    expect(signal?.aborted).toBe(true);
  });

  it("ends a never-settling gateway read without starting a post-deadline fallback", async () => {
    vi.useFakeTimers();
    let signal: AbortSignal | undefined;
    const fetchFn = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      signal = init?.signal ?? undefined;
      return new Promise<Response>(() => {});
    });
    const direct = vi.fn(async () => [paper]);
    const outcome = listWithGatewayFallback(
      "papers", { baseUrl: "https://local.invalid", accessToken: null, fetchFn }, direct,
    ).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(LIST_READ_TIMEOUT_MS);
    expect(await outcome).toBeInstanceOf(ReadTimeoutError);
    expect(signal?.aborted).toBe(true);
    expect(direct).not.toHaveBeenCalled();
  });

  it.each([false, true])("gives a late gateway failure only remaining time for direct fallback (rejects on abort: %s)", async (rejectsOnAbort) => {
    vi.useFakeTimers();
    let gatewaySignal: AbortSignal | undefined;
    const fetchFn = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      gatewaySignal = init?.signal ?? undefined;
      return new Promise<Response>((resolve) => setTimeout(() =>
        resolve(new Response("{}", { status: 503 })), 14_000));
    });
    const direct = vi.fn((signal: AbortSignal) => new Promise<typeof paper[]>((_, reject) => {
      if (rejectsOnAbort) signal.addEventListener("abort", () => reject(new Error("Direct transport abort")), { once: true });
    }));
    const outcome = listWithGatewayFallback(
      "papers", { baseUrl: "https://local.invalid", accessToken: null, fetchFn }, direct,
    ).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(14_000);
    expect(direct).toHaveBeenCalledExactlyOnceWith(gatewaySignal);
    expect(gatewaySignal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await outcome).toBeInstanceOf(ReadTimeoutError);
    expect(gatewaySignal?.aborted).toBe(true);
  });

  it("accepts a fallback that completes inside the shared deadline", async () => {
    vi.useFakeTimers();
    const fetchFn = vi.fn(async () => new Response("{}", { status: 502 }));
    const direct = vi.fn((_signal: AbortSignal) => new Promise<typeof paper[]>((resolve) =>
      setTimeout(() => resolve([paper]), 1000)));
    const read = listWithGatewayFallback(
      "papers", { baseUrl: "https://local.invalid", accessToken: null, fetchFn }, direct,
    );
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(read).resolves.toEqual({ data: [paper], source: "direct" });
  });

  it("ignores a gateway failure that arrives after expiry", async () => {
    vi.useFakeTimers();
    let finish!: (response: Response) => void;
    const late = new Promise<Response>((resolve) => { finish = resolve; });
    const fetchFn = vi.fn(() => late);
    const direct = vi.fn(async () => [paper]);
    const outcome = listWithGatewayFallback(
      "papers", { baseUrl: "https://local.invalid", accessToken: null, fetchFn }, direct,
    ).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(LIST_READ_TIMEOUT_MS);
    expect(await outcome).toBeInstanceOf(ReadTimeoutError);
    finish(new Response("{}", { status: 503 }));
    await vi.advanceTimersByTimeAsync(0);
    expect(direct).not.toHaveBeenCalled();
  });

  it("does not initiate a fetch if session resolution consumes the entire deadline", async () => {
    vi.useFakeTimers();
    type SessionResult = Awaited<ReturnType<typeof supabase.auth.getSession>>;
    let finish!: (result: SessionResult) => void;
    const session = new Promise<SessionResult>((resolve) => { finish = resolve; });
    vi.spyOn(supabase.auth, "getSession").mockReturnValueOnce(session);
    const fetchFn = vi.fn(async () => new Response(JSON.stringify({ data: [paper] })));
    const direct = vi.fn(async () => [paper]);
    const outcome = listWithGatewayFallback(
      "papers", { baseUrl: "https://local.invalid", fetchFn }, direct,
    ).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(LIST_READ_TIMEOUT_MS);
    expect(await outcome).toBeInstanceOf(ReadTimeoutError);
    finish({ data: { session: null }, error: null });
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchFn).not.toHaveBeenCalled();
    expect(direct).not.toHaveBeenCalled();
  });

  it("counts task rate-limit backoff against the same deadline and cancels the wait", async () => {
    vi.useFakeTimers();
    const fetchFn = vi.fn(async () => new Response("{}", { status: 429, headers: { "Retry-After": "8" } }));
    const direct = vi.fn(async () => [paper]);
    const outcome = withDeadline((signal) => retryOnRateLimit(
      () => listWithGatewayFallback("tasks", { baseUrl: "https://local.invalid", accessToken: null, fetchFn }, direct, signal),
      (ms) => waitWithinReadDeadline(ms, signal),
    )).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(8_000);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(7_000);
    expect(await outcome).toBeInstanceOf(ReadTimeoutError);
    await vi.advanceTimersByTimeAsync(8_000);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(direct).not.toHaveBeenCalled();
  });
});

describe("row contract", () => {
  const respond = (data: unknown[]) => vi.fn(async () => new Response(JSON.stringify({ data })));

  it("accepts unknown columns and missing newer ones", async () => {
    const rows = [paper, { id: "p2", title: "Older database" }];
    await expect(listViaGateway("papers", { baseUrl: "https://local.invalid", accessToken: null, fetchFn: respond(rows) }))
      .resolves.toEqual({ data: rows });
  });

  it("rejects a successful response holding an object without an ID", async () => {
    await expect(listViaGateway("papers", {
      baseUrl: "https://local.invalid", accessToken: null, fetchFn: respond([paper, { title: "No ID" }]),
    })).rejects.toBeInstanceOf(GatewayError);
  });

  it("keeps the usable rows of a rejected read apart from the bad ones", () => {
    let thrown: unknown;
    try {
      checkRows("papers", [paper, { id: "p2", title: 5 }, null]);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(RowContractError);
    expect((thrown as RowContractError).rows).toEqual([paper]);
    expect(isValidRow("notes", { id: "n1", tags: "not a list" })).toBe(false);
    expect(isValidRow("notes", { id: "n1", tags: null })).toBe(true);
  });
});

describe("read failure categories", () => {
  it.each([
    [{ message: "TypeError: Failed to fetch", code: "" }, "network"],
    [new ReadTimeoutError(), "timeout"],
    [new GatewayError("x", { status: 401, code: "UNAUTHORIZED" }), "auth"],
    [{ code: "PGRST301", message: "x" }, "auth"],
    [{ code: "42501", message: "permission denied for table notes" }, "forbidden"],
    [new GatewayError("x", { status: 429, code: "RATE_LIMITED" }), "busy"],
    [new RowContractError([]), "contract"],
    [{ code: "XX000", message: "secret internals" }, "unknown"],
  ])("classifies %o as %s", (error, kind) => {
    expect(classifyReadError(error)).toBe(kind);
    expect(describeReadFailure("notes", error)[0]).not.toContain("secret");
  });

  it("says offline when the browser is", () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    expect(classifyReadError(new TypeError("Failed to fetch"))).toBe("offline");
  });
});
