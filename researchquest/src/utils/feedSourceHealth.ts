import type { FeedSource } from "../types/database";
import { isValidUrl } from "./security";

export type FeedSourceHealthStatus = "healthy" | "unavailable";

export interface FeedSourceHealth {
  status: FeedSourceHealthStatus;
  checked_at: string;
  detail: string;
}

const CHECK_TIMEOUT_MS = 8000;

/** The last stored connection check, if the config carries a well-formed one. */
export function feedSourceHealthOf(config: FeedSource["config"]): FeedSourceHealth | null {
  const raw = (config as { health?: unknown } | null)?.health;
  if (typeof raw !== "object" || raw === null) return null;
  const { status, checked_at, detail } = raw as Record<string, unknown>;
  if (
    (status !== "healthy" && status !== "unavailable") ||
    typeof checked_at !== "string" ||
    typeof detail !== "string"
  ) {
    return null;
  }
  return { status, checked_at, detail };
}

/**
 * Verify that a source address answers. This is only a reachability check:
 * it never fetches or ingests leads, and a registered source stays metadata.
 * `no-cors` is enough — an opaque response still proves the host answered.
 */
export async function checkFeedSourceConnection(
  url: string | null,
  options: { fetchImpl?: typeof fetch; now?: () => Date } = {},
): Promise<FeedSourceHealth | null> {
  const now = options.now ?? (() => new Date());
  const result = (status: FeedSourceHealthStatus, detail: string): FeedSourceHealth => ({
    status,
    detail,
    checked_at: now().toISOString(),
  });
  if (!url?.trim()) return null;
  const target = url.trim();
  if (!isValidUrl(target)) {
    return result("unavailable", "The saved address is not an http(s) URL.");
  }
  if (!/^https:\/\//i.test(target)) {
    return result("unavailable", "Only https:// addresses can be checked from the app.");
  }
  const fetchImpl = options.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CHECK_TIMEOUT_MS);
  try {
    await fetchImpl(target, {
      method: "GET",
      mode: "no-cors",
      cache: "no-store",
      signal: controller.signal,
    });
    return result("healthy", "The address answered.");
  } catch {
    return result("unavailable", "The address did not answer (offline, blocked or timed out).");
  } finally {
    clearTimeout(timer);
  }
}
