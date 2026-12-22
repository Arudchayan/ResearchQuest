import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { Note } from "../../types/database";

const hoisted = vi.hoisted(() => ({ fetchLinkPage: vi.fn() }));

vi.mock("../../lib/topicConnectedWork", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/topicConnectedWork")>()),
  fetchLinkPage: hoisted.fetchLinkPage,
  fetchTopicPaperReferences: vi.fn().mockResolvedValue({}),
}));

import { useTopicConnectedWork } from "../../hooks/useTopicConnectedWork";

function note(id: string): Note {
  return { id, user_id: "u1", markdown_body: id } as unknown as Note;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

const EMPTY = { items: [], total: 0, roles: {} };

describe("useTopicConnectedWork topic switching", () => {
  beforeEach(() => hoisted.fetchLinkPage.mockReset());

  it("drops a slow response for topic A after topic B has loaded", async () => {
    const a = deferred<typeof EMPTY>();
    hoisted.fetchLinkPage.mockImplementation(
      (kind: string, topicId: string) => {
        if (kind !== "notes") return Promise.resolve(EMPTY);
        if (topicId === "A") return a.promise;
        return Promise.resolve({ items: [note("b-note")], total: 1, roles: {} });
      },
    );
    const counts = { notes: 1, papers: 0, ideas: 0 };
    const { result, rerender } = renderHook(
      ({ topicId }) => useTopicConnectedWork({ topicId, userId: "u1", counts }),
      { initialProps: { topicId: "A" } },
    );
    rerender({ topicId: "B" });
    await waitFor(() => expect(result.current.state.notes.status).toBe("ready"));
    expect(result.current.state.notes.items.map((n) => n.id)).toEqual(["b-note"]);

    await act(async () => {
      a.resolve({ items: [note("a-note")], total: 1, roles: {} });
      await a.promise;
    });
    expect(result.current.state.notes.items.map((n) => n.id)).toEqual(["b-note"]);
  });
});
