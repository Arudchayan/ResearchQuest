import { beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ from: vi.fn() }));

vi.mock("../../lib/supabase", () => ({
  isDemoMode: false,
  supabase: { from: (table: string) => hoisted.from(table) },
}));

import { fetchLinkPage } from "../../lib/topicConnectedWork";

function query(result: unknown) {
  const chain: Record<string, unknown> = {};
  for (const method of ["select", "eq", "order", "range", "in"]) {
    chain[method] = vi.fn(() => chain);
  }
  (chain as { then: unknown }).then = (resolve: (value: unknown) => unknown) =>
    Promise.resolve(result).then(resolve);
  return chain;
}

describe("fetchLinkPage ordering", () => {
  beforeEach(() => hoisted.from.mockReset());

  it("puts the newest link first even when the response arrives reversed", async () => {
    hoisted.from.mockImplementation((table: string) =>
      table === "topic_notes"
        ? query({
            data: [
              { note_id: "old", created_at: "2026-01-01T00:00:00.000Z" },
              { note_id: "new", created_at: "2026-03-01T00:00:00.000Z" },
              { note_id: "undated", created_at: null },
            ],
            error: null,
            count: 3,
          })
        : query({
            data: [{ id: "old" }, { id: "new" }, { id: "undated" }],
            error: null,
          }),
    );
    const page = await fetchLinkPage("notes", "t1", 0, 10);
    expect(page.items.map((item) => item.id)).toEqual(["new", "old", "undated"]);
  });
});
