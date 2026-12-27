import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, renderHook, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TopicPicker } from "../../../components/topics/TopicPicker";
import { useTopicContext } from "../../../components/topics/topicContext";
import { useTopics, resetTopicsCache } from "../../../hooks/useTopics";
import { fetchLinkPage } from "../../../lib/topicConnectedWork";
import { useAppStore } from "../../../store/appStore";
import { topicKindOf, useTopicKindStore } from "../../../store/topicKindStore";
import type { TopicWithCounts } from "../../../types/database";

const db = vi.hoisted(() => ({
  topics: [] as Record<string, unknown>[],
  writes: [] as { patch: unknown; filters: unknown[][] }[],
  missingColumns: false,
  selects: [] as string[],
}));

vi.mock("../../../lib/supabase", () => {
  const from = (table: string) => {
    const filters: unknown[][] = [];
    let patch: unknown;
    let columns = "";
    const query: Record<string, unknown> = {};
    for (const name of ["eq", "gt", "is", "in", "order", "limit", "range", "insert", "single"]) {
      query[name] = (...args: unknown[]) => {
        filters.push([name, ...args]);
        return query;
      };
    }
    query["select"] = (value: string) => {
      columns = value;
      if (table !== "topics") db.selects.push(value);
      return query;
    };
    query["update"] = (value: unknown) => {
      patch = value;
      return query;
    };
    query["then"] = (resolve: (value: unknown) => unknown) => {
      if (patch) {
        db.writes.push({ patch, filters });
        return resolve({ data: [{ id: "written" }], error: null });
      }
      if (db.missingColumns && columns.includes("pinned_at")) {
        return resolve({ data: null, error: { code: "42703", message: "no column" } });
      }
      return resolve({ data: table === "topics" ? db.topics : [], error: null, count: 0 });
    };
    return query;
  };
  return { isDemoMode: false, supabase: { from, auth: {} } };
});

function topic(id: string, extra: Partial<TopicWithCounts> = {}): TopicWithCounts {
  return {
    id,
    user_id: "u1",
    name: id,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    note_count: 0,
    paper_count: 0,
    idea_count: 0,
    ...extra,
  };
}

beforeEach(() => {
  Object.assign(db, { topics: [], writes: [], missingColumns: false, selects: [] });
  useTopicKindStore.setState({ kinds: {} });
  useAppStore.setState({ topics: [] });
  resetTopicsCache();
});

describe("topic kind", () => {
  it("copies a legacy local kind only where the account has none", async () => {
    useTopicKindStore.setState({ kinds: { legacy: "subject", chosen: "subject" } });
    db.topics = [topic("legacy", { kind: null }), topic("chosen", { kind: "area" })];

    renderHook(() => useTopics("u1"));

    await waitFor(() =>
      expect(useAppStore.getState().topics.find((t) => t.id === "legacy")?.kind).toBe("subject"),
    );
    expect(db.writes.map((write) => write.patch)).toEqual([{ kind: "subject" }]);
    expect(db.writes[0]?.filters).toContainEqual(["is", "kind", null]);
    expect(useAppStore.getState().topics.find((t) => t.id === "chosen")?.kind).toBe("area");
  });

  it("keeps the local value and the Research fallback before the column exists", async () => {
    useTopicKindStore.setState({ kinds: { old: "area" } });
    db.topics = [topic("old"), topic("plain")];

    renderHook(() => useTopics("u1"));

    await waitFor(() => expect(useAppStore.getState().topics).toHaveLength(2));
    expect(db.writes).toEqual([]);
    const { kinds } = useTopicKindStore.getState();
    expect(topicKindOf(topic("old"), kinds)).toBe("area");
    expect(topicKindOf(topic("plain"), kinds)).toBe("research");
  });
});

describe("link pages before the migration", () => {
  it("retries without the new columns and reports pins as unavailable", async () => {
    db.missingColumns = true;
    const page = await fetchLinkPage("papers", "t1", 0, 3);
    expect(page.extended).toBe(false);
    expect(db.selects).toEqual([
      "paper_id, role, created_at, pinned_at, memo",
      "paper_id, role, created_at",
    ]);
  });
});

function Picker({ topics, onPick }: { topics: TopicWithCounts[]; onPick: (t: TopicWithCounts) => void }) {
  const { describe: context } = useTopicContext(topics);
  return <TopicPicker topics={topics} describe={context} busy={false} onPick={onPick} />;
}

describe("TopicPicker", () => {
  it("finds a rare term among 500 topics using only the keyboard", async () => {
    const onPick = vi.fn();
    const topics = Array.from({ length: 500 }, (_, i) => topic(`t${i}`, { name: `Topic ${i}` }));
    topics[437] = topic("rare", { name: "Zymurgy methods" });
    render(<Picker topics={topics} onPick={onPick} />);
    const user = userEvent.setup();

    await user.tab();
    await user.keyboard("zymurgy{Enter}");

    expect(onPick).toHaveBeenCalledExactlyOnceWith(topics[437]);
  });

  it("tells same-named topics apart and picks the chosen id", async () => {
    const onPick = vi.fn();
    const topics = [
      topic("aaaaaa", { name: "Methods", kind: "area", description: "Lab protocols" }),
      topic("bbbbbb", { name: "Methods", kind: "subject" }),
      topic("cccccc", { name: "Methods", kind: "subject" }),
    ];
    render(<Picker topics={topics} onPick={onPick} />);
    const user = userEvent.setup();

    await user.tab();
    await user.keyboard("meth");
    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual([
      "MethodsArea · Lab protocols",
      "MethodsSubject · created 2026-01-01 · bbbbbb",
      "MethodsSubject · created 2026-01-01 · cccccc",
    ]);
    await user.keyboard("{ArrowDown}{ArrowDown}{Enter}");

    expect(onPick).toHaveBeenCalledExactlyOnceWith(topics[2]);
  });
});
