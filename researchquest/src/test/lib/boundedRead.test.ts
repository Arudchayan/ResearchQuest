// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { GatewayError, listViaGateway, listWithGatewayFallback } from "../../lib/apiGateway";
import {
  checkRows, isValidRow, LIST_READ_TIMEOUT_MS, ReadTimeoutError, RowContractError, withDeadline,
} from "../../lib/boundedRead";
import { classifyReadError, describeReadFailure } from "../../lib/readFailure";

const paper = { id: "p1", user_id: "u1", title: "Kept", authors: [], added_later: { any: 1 } };

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("bounded reads", () => {
  it("aborts and rejects a transport that never settles", async () => {
    vi.useFakeTimers();
    let signal: AbortSignal | undefined;
    const read = withDeadline((given) => {
      signal = given;
      return new Promise<never>(() => {});
    });
    const outcome = read.catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(LIST_READ_TIMEOUT_MS);
    expect(await outcome).toBeInstanceOf(ReadTimeoutError);
    expect(signal?.aborted).toBe(true);
  });

  it("falls back to the direct read when the gateway never answers", async () => {
    vi.useFakeTimers();
    const fetchFn = vi.fn(() => new Promise<Response>(() => {}));
    const read = listWithGatewayFallback(
      "papers", { baseUrl: "https://local.invalid", accessToken: null, fetchFn }, async () => [paper],
    );
    await vi.advanceTimersByTimeAsync(LIST_READ_TIMEOUT_MS);
    await expect(read).resolves.toEqual({ data: [paper], source: "direct" });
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
