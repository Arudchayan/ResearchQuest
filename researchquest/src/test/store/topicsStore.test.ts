import { beforeEach, describe, expect, it } from "vitest";
import { useTopicsStore as store } from "../../store/topicsStore";
import { topic } from "./storeFixtures";

const state = store.getState;
const older = "2026-12-09T12:00:00.000Z";

describe("topicsStore", () => {
  beforeEach(() => store.setState(store.getInitialState(), true));

  it("starts without rows, selection, or loading", () => {
    expect(state()).toMatchObject({ topics: [], selectedTopic: null, topicsLoading: false });
  });

  it("sorts newest first and preserves the order of exact ties", () => {
    const rows = [topic("old", older), topic("second"), topic("first")];
    state().setTopics(rows);
    expect(state().topics.map(({ id }) => id)).toEqual(["second", "first", "old"]);
    expect(rows.map(({ id }) => id)).toEqual(["old", "second", "first"]);
  });

  it("inserts a topic in timestamp order", () => {
    state().setTopics([topic("new")]);
    state().upsertTopic(topic("old", older));
    expect(state().topics.map(({ id }) => id)).toEqual(["new", "old"]);
  });

  it("replaces an existing id and reorders it without duplicating it", () => {
    state().setTopics([topic("A", older), topic("B", older)]);
    const update = { ...topic("B"), paper_count: 4 };
    state().upsertTopic(update);
    expect(state().topics).toEqual([update, topic("A", older)]);
  });

  it("looks up an exact id and reports missing records", () => {
    const item = topic("A");
    state().setTopics([item]);
    expect(state().getTopicById("A")).toBe(item);
    expect(state().getTopicById("a")).toBeUndefined();
  });

  it("removes only the specified topic and tolerates a missing id", () => {
    state().setTopics([topic("A"), topic("B")]);
    state().removeTopic("missing");
    expect(state().topics).toHaveLength(2);
    state().removeTopic("A");
    expect(state().topics).toEqual([topic("B")]);
  });

  it("accepts a rollback from the owner without changing selection or loading", () => {
    const saved = topic("A");
    state().setSelectedTopic(saved);
    state().setTopicsLoading(true);
    state().upsertTopic({ ...saved, name: "draft" });
    state().upsertTopic(saved);
    expect(state()).toMatchObject({ topics: [saved], selectedTopic: saved, topicsLoading: true });
  });

  it("clears prior-session state on reset", () => {
    state().setTopics([topic("A")]);
    state().setSelectedTopic(topic("A"));
    state().setTopicsLoading(true);
    store.setState(store.getInitialState(), true);
    expect(state()).toMatchObject({ topics: [], selectedTopic: null, topicsLoading: false });
  });
});
