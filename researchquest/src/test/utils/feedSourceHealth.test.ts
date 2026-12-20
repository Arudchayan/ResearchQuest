import { describe, expect, it, vi } from "vitest";
import {
  checkFeedSourceConnection,
  feedSourceHealthOf,
} from "../../utils/feedSourceHealth";

const now = () => new Date("2026-12-01T10:00:00.000Z");

describe("checkFeedSourceConnection", () => {
  it("reports an answering address as healthy without reading its body", async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ type: "opaque" });
    const health = await checkFeedSourceConnection("https://ok.example/feed.xml", {
      fetchImpl: fetchImpl as unknown as typeof fetch,
      now,
    });
    expect(health).toEqual({
      status: "healthy",
      checked_at: "2026-12-01T10:00:00.000Z",
      detail: "The address answered.",
    });
    expect(fetchImpl).toHaveBeenCalledWith(
      "https://ok.example/feed.xml",
      expect.objectContaining({ mode: "no-cors", method: "GET" }),
    );
  });

  it("reports a failing request as unavailable", async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const health = await checkFeedSourceConnection("https://down.example/feed.xml", {
      fetchImpl: fetchImpl as unknown as typeof fetch,
      now,
    });
    expect(health?.status).toBe("unavailable");
    expect(health?.checked_at).toBe("2026-12-01T10:00:00.000Z");
  });

  it("does not call the network for plain http, invalid or missing URLs", async () => {
    const fetchImpl = vi.fn();
    const options = { fetchImpl: fetchImpl as unknown as typeof fetch, now };
    expect((await checkFeedSourceConnection("http://plain.example", options))?.status).toBe("unavailable");
    expect((await checkFeedSourceConnection("javascript:alert(1)", options))?.status).toBe("unavailable");
    expect(await checkFeedSourceConnection("  ", options)).toBeNull();
    expect(await checkFeedSourceConnection(null, options)).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("feedSourceHealthOf", () => {
  it("reads a well-formed stored check and ignores malformed ones", () => {
    const stored = { status: "healthy", checked_at: "2026-12-01T10:00:00.000Z", detail: "ok" };
    expect(feedSourceHealthOf({ url: "https://x", health: stored })).toEqual(stored);
    expect(feedSourceHealthOf({ health: { status: "weird" } })).toBeNull();
    expect(feedSourceHealthOf({})).toBeNull();
  });
});
