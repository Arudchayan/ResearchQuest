import { describe, expect, it } from "vitest";
import {
  feedDestinationOf,
  feedPromotionOf,
  promotionDestinationKey,
} from "../../lib/feedPromotions";
import type { FeedItem } from "../../types/database";

const lead = (overrides: Partial<FeedItem> = {}): FeedItem => ({
  id: "lead-1",
  user_id: "user-1",
  type: "custom",
  title: "Lead",
  payload: {},
  status: "promoted",
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
  ...overrides,
});

describe("feedPromotionOf", () => {
  it("reads the persisted destination and rejects malformed metadata", () => {
    expect(feedPromotionOf(lead({ payload: { promotion: { target: "task", entity_id: "t1" } } })))
      .toEqual({ target: "task", entityId: "t1" });
    expect(feedPromotionOf(lead({ payload: { promotion: { target: "task", claimed_at: "x" } } }))).toBeNull();
    expect(feedPromotionOf(lead({ payload: { promotion: { target: "idea", entity_id: "i1" } } }))).toBeNull();
    expect(feedPromotionOf(lead())).toBeNull();
  });
});

describe("feedDestinationOf", () => {
  const promoted = (target: string, id: string) =>
    lead({ payload: { promotion: { target, entity_id: id } } });

  it.each([
    ["paper", "papers"],
    ["task", "tasks"],
    ["note", "notes"],
  ] as const)("links a promoted %s to its exact detail route", (target, view) => {
    expect(feedDestinationOf(promoted(target, "abc"), new Set())).toEqual({
      kind: "open",
      target,
      href: `/${view}/abc`,
    });
  });

  it("labels a removed destination and a promotion with no recorded entity", () => {
    const missing = new Set([promotionDestinationKey("note", "gone")]);
    expect(feedDestinationOf(promoted("note", "gone"), missing)).toEqual({ kind: "missing", target: "note" });
    expect(feedDestinationOf(lead(), new Set())).toEqual({ kind: "unrecorded" });
  });

  it("shows nothing for a lead that is not promoted, even with earlier metadata", () => {
    const undone = lead({ status: "new", payload: { promotion: { target: "task", entity_id: "t1" } } });
    expect(feedDestinationOf(undone, new Set())).toBeNull();
  });
});
