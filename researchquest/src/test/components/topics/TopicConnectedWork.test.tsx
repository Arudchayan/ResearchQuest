import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { TopicDetailView } from "../../../components/topics/TopicDetailView";
import { useTopics } from "../../../hooks/useTopics";
import { demoSupabase, resetDemoTablesToSeed } from "../../../lib/demoSupabase";
import { DEMO_USER_ID } from "../../../lib/demoData";
import type { TopicWithCounts } from "../../../types/database";

const hoisted = vi.hoisted(() => ({
  fromSpy: vi.fn<(table: string) => unknown>(),
  navigateToView: vi.fn(),
}));

vi.mock("../../../hooks/useTopics");
vi.mock("../../../lib/softNavigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../lib/softNavigation")>()),
  navigateToView: hoisted.navigateToView,
}));
vi.mock("../../../lib/supabase", async () => {
  const { demoSupabase: client } = await import("../../../lib/demoSupabase");
  return {
    isDemoMode: false,
    hasSupabaseConfig: true,
    supabaseConfigErrorMessage: "demo",
    DEMO_MODE_STORAGE_KEY: "rq_demo_mode",
    enableDemoModeAndReload: vi.fn(),
    disableDemoModeAndReload: vi.fn(),
    supabase: { auth: client.auth, from: (table: string) => hoisted.fromSpy(table) },
  };
});
vi.mock("../../../components/ui/ConfirmDialog", () => ({
  ConfirmDialog: () => null,
  useConfirmDialog: () => ({ confirm: vi.fn().mockResolvedValue(true), isOpen: false, config: {} }),
}));

const T0 = "2026-01-01T00:00:00.000Z";
const TOPIC_A = "topic-a";
const TOPIC_B = "topic-b";

type Counts = Pick<TopicWithCounts, "note_count" | "paper_count" | "idea_count">;

async function insert(table: string, rows: Record<string, unknown>[]) {
  const { error } = await demoSupabase.from(table).insert(rows);
  expect(error).toBeNull();
}

function paperRow(id: string, title: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    user_id: DEMO_USER_ID,
    title,
    authors: ["Ada Lovelace"],
    status: "To Read",
    created_at: T0,
    updated_at: T0,
    ...extra,
  };
}

function noteRow(id: string, body: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    user_id: DEMO_USER_ID,
    title: "",
    markdown_body: body,
    tags: [],
    linked_entity_ids: [],
    created_at: T0,
    updated_at: T0,
    ...extra,
  };
}

function ideaRow(id: string, title: string) {
  return {
    id,
    user_id: DEMO_USER_ID,
    title,
    description: "",
    stage: "Seed",
    created_at: T0,
    updated_at: T0,
  };
}

function linkRow(table: string, column: string, topicId: string, entityId: string, index: number) {
  return {
    id: `${table}-${topicId}-${entityId}`,
    user_id: DEMO_USER_ID,
    topic_id: topicId,
    [column]: entityId,
    created_at: new Date(Date.parse(T0) + index * 1000).toISOString(),
  };
}

async function linkPapers(topicId: string, ids: string[]) {
  await insert("topic_papers", ids.map((id, i) => linkRow("topic_papers", "paper_id", topicId, id, i)));
}

async function countsFor(topicId: string): Promise<Counts> {
  const count = async (table: string) =>
    (await demoSupabase.from(table).select("id", { count: "exact", head: true }).eq("topic_id", topicId)).count ?? 0;
  return {
    note_count: await count("topic_notes"),
    paper_count: await count("topic_papers"),
    idea_count: await count("topic_ideas"),
  };
}

async function makeTopic(id: string, name: string): Promise<TopicWithCounts> {
  await insert("topics", [{ id, user_id: DEMO_USER_ID, name, description: null, created_at: T0, updated_at: T0 }]);
  return { id, name, description: null, user_id: DEMO_USER_ID, created_at: T0, updated_at: T0, note_count: 0, paper_count: 0, idea_count: 0 } as TopicWithCounts;
}

const baseTopics = (overrides: Partial<ReturnType<typeof useTopicsStub>> = {}) => ({ ...useTopicsStub(), ...overrides });
function useTopicsStub() {
  return {
    quests: [],
    questsLoading: false,
    refreshQuests: vi.fn(),
    advanceQuest: vi.fn(),
    attachTopicToEntity: vi.fn().mockResolvedValue(true),
    detachTopicFromEntity: vi.fn().mockResolvedValue(true),
  };
}

async function renderTopic(topic: TopicWithCounts) {
  const counts = await countsFor(topic.id);
  const view = render(
    <TopicDetailView
      topic={{ ...topic, ...counts }}
      onUpdate={vi.fn().mockResolvedValue(true)}
      onDelete={vi.fn().mockResolvedValue(true)}
    />,
  );
  return view;
}

function category(name: RegExp) {
  return screen.getByRole("heading", { name, level: 4 }).closest("div.px-6") as HTMLElement;
}

describe("TopicDetailView connected work", () => {
  let topicA: TopicWithCounts;

  beforeEach(async () => {
    vi.clearAllMocks();
    resetDemoTablesToSeed();
    hoisted.fromSpy.mockImplementation((table) => demoSupabase.from(table));
    (useTopics as unknown as ReturnType<typeof vi.fn>).mockReturnValue(baseTopics());
    topicA = await makeTopic(TOPIC_A, "Topic A");
  });

  afterEach(() => {
    resetDemoTablesToSeed();
  });

  it("reaches every linked paper and idea from the topic without global search", async () => {
    const papers = Array.from({ length: 6 }, (_, i) => paperRow(`p${i}`, `Paper number ${i}`));
    await insert("papers", papers);
    await linkPapers(TOPIC_A, papers.map((p) => p.id));
    const ideas = Array.from({ length: 6 }, (_, i) => ideaRow(`i${i}`, `Idea number ${i}`));
    await insert("ideas", ideas);
    await insert("topic_ideas", ideas.map((idea, i) => linkRow("topic_ideas", "idea_id", TOPIC_A, idea.id, i)));

    await act(async () => { await renderTopic(topicA); });
    // Readiness and correctness are separate: wait for the first linked list
    // to paint, then assert the exact bounded preview without a timing budget.
    const papersSection = category(/^Papers/);
    const initialPapers = await within(papersSection).findByRole(
      "list", { name: "Linked papers" }, { timeout: 8_000 },
    );
    expect(within(initialPapers).getAllByRole("listitem")).toHaveLength(3);
    expect(within(papersSection).getByText("Paper number 5")).toBeInTheDocument();
    expect(within(papersSection).queryByText("Paper number 0")).not.toBeInTheDocument();

    fireEvent.click(within(papersSection).getByRole("button", { name: "View all 6 papers" }));
    await waitFor(() => expect(within(category(/^Papers/)).getAllByRole("listitem")).toHaveLength(6));
    for (let i = 0; i < 6; i++) expect(screen.getByText(`Paper number ${i}`)).toBeInTheDocument();

    fireEvent.click(within(category(/^Ideas/)).getByRole("button", { name: "View all 6 ideas" }));
    await waitFor(() => expect(within(category(/^Ideas/)).getAllByRole("listitem")).toHaveLength(6));
    fireEvent.click(within(category(/^Ideas/)).getByRole("button", { name: "Show fewer ideas" }));
    expect(within(category(/^Ideas/)).getAllByRole("listitem")).toHaveLength(3);
  }, 15_000);

  it("searches only this topic's linked work, keeps counts, and opens a result in topic context", async () => {
    const papers = [
      paperRow("p0", "Graph neural networks", { authors: ["Zed Quark"] }),
      ...Array.from({ length: 5 }, (_, i) => paperRow(`p${i + 1}`, `Filler paper ${i}`)),
    ];
    await insert("papers", papers);
    await linkPapers(TOPIC_A, papers.map((p) => p.id));
    await insert("papers", [paperRow("outside", "Graph neural networks")]);

    await renderTopic(topicA);
    await screen.findByText("Filler paper 4");
    fireEvent.change(screen.getByLabelText("Search connected work"), { target: { value: "graph neural" } });

    await waitFor(() => {
      const section = category(/^Papers/);
      expect(within(section).getAllByRole("listitem")).toHaveLength(1);
    });
    const section = category(/^Papers/);
    expect(within(section).getByRole("heading", { level: 4 })).toHaveTextContent("Papers (6) · 1 matching");
    expect(screen.queryByText("Filler paper 4")).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Search connected work"), { target: { value: "quark" } });
    await waitFor(() => expect(within(category(/^Papers/)).getAllByRole("listitem")).toHaveLength(1));

    fireEvent.click(within(category(/^Papers/)).getByRole("button", { name: /^Graph neural networks/ }));
    expect(hoisted.navigateToView).toHaveBeenCalledWith("papers", "/papers/p0?fromTopic=topic-a");
  });

  it("paints bounded previews for a 1,000-link topic and can still page to the last row", async () => {
    const papers = Array.from({ length: 1000 }, (_, i) => paperRow(`p${String(i).padStart(4, "0")}`, `Bulk paper ${i}`));
    await insert("papers", papers);
    await linkPapers(TOPIC_A, papers.map((p) => p.id));
    const ranges: Array<[string, number, number]> = [];
    const inSizes: number[] = [];
    hoisted.fromSpy.mockImplementation((table) => {
      const query = demoSupabase.from(table) as unknown as Record<string, (...args: unknown[]) => unknown>;
      const range = query["range"]!.bind(query);
      const inFn = query["in"]!.bind(query);
      query["range"] = (from, to) => { ranges.push([table, from as number, to as number]); return range(from, to); };
      query["in"] = (column, values) => { inSizes.push((values as unknown[]).length); return inFn(column, values); };
      return query;
    });

    await renderTopic(topicA);
    const section = await waitFor(() => {
      const found = category(/^Papers/);
      expect(within(found).getAllByRole("listitem")).toHaveLength(3);
      return found;
    });
    expect(within(section).getByRole("heading", { level: 4 })).toHaveTextContent("Papers (1000)");
    expect(ranges.filter(([table]) => table === "topic_papers")[0]).toEqual(["topic_papers", 0, 2]);
    expect(Math.max(...inSizes)).toBeLessThanOrEqual(50);

    fireEvent.click(within(section).getByRole("button", { name: "View all 1000 papers" }));
    for (let guard = 0; guard < 40 && !screen.queryByText("Showing 1000 of 1000"); guard++) {
      // Text queries: role queries are very slow against a thousand rendered rows.
      fireEvent.click(await screen.findByText(/^Load \d+ more papers$/));
      await waitFor(() => expect(screen.queryByText("Loading papers…")).not.toBeInTheDocument());
    }
    await waitFor(() => expect(screen.getByText("Showing 1000 of 1000")).toBeInTheDocument());
    expect(screen.getByText("Bulk paper 0")).toBeInTheDocument();
    expect(screen.getByText("Bulk paper 999")).toBeInTheDocument();
    expect(Math.max(...inSizes)).toBeLessThanOrEqual(100);
  }, 60_000);

  it("retries only the failed category and keeps the settled sections on screen", async () => {
    await insert("papers", [paperRow("p0", "Retry paper")]);
    await linkPapers(TOPIC_A, ["p0"]);
    await insert("notes", [noteRow("n0", "# Retry note")]);
    await insert("topic_notes", [linkRow("topic_notes", "note_id", TOPIC_A, "n0", 0)]);
    await insert("ideas", [ideaRow("i0", "Retry idea")]);
    await insert("topic_ideas", [linkRow("topic_ideas", "idea_id", TOPIC_A, "i0", 0)]);

    let failPapers = true;
    const requested: string[] = [];
    const pagedTables: string[] = [];
    hoisted.fromSpy.mockImplementation((table) => {
      requested.push(table);
      if (failPapers && table === "topic_papers") {
        const failing: Record<string, unknown> = {};
        const chain = () => failing;
        for (const method of ["select", "eq", "order", "range", "in"]) failing[method] = chain;
        failing["then"] = (resolve: (value: unknown) => void) =>
          resolve({ data: null, count: null, error: { message: "papers unavailable" } });
        return failing;
      }
      const query = demoSupabase.from(table) as unknown as Record<string, (...args: unknown[]) => unknown>;
      const range = query["range"]!.bind(query);
      query["range"] = (from, to) => { pagedTables.push(table); return range(from, to); };
      return query;
    });

    await renderTopic(topicA);
    await screen.findByText("Retry note");
    await screen.findByText("Retry idea");
    const retry = await within(category(/^Papers/)).findByRole("button", { name: "Try again" });
    expect(screen.getByText(/papers unavailable/)).toBeInTheDocument();

    failPapers = false;
    requested.length = 0;
    pagedTables.length = 0;
    const loadingSeen: string[] = [];
    const observer = new MutationObserver(() => {
      for (const name of [/Loading linked notes/, /Loading linked ideas/]) {
        if (screen.queryByRole("status", { name })) loadingSeen.push(String(name));
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
    fireEvent.click(retry);
    await screen.findByText("Retry paper");
    observer.disconnect();

    expect(loadingSeen).toEqual([]);
    expect(requested.filter((table) => table === "topic_ideas" || table === "ideas")).toEqual([]);
    expect(pagedTables).toEqual(["topic_papers"]);
    expect(screen.getByText("Retry note")).toBeInTheDocument();
    expect(screen.getByText("Retry idea")).toBeInTheDocument();
  });

  it("marks papers referenced from this topic's notes and keeps outside notes separate", async () => {
    await insert("papers", [paperRow("pa", "Paper A"), paperRow("pb", "Paper B")]);
    await linkPapers(TOPIC_A, ["pa", "pb"]);
    await insert("notes", [
      noteRow("n-in", "# Inside note\n\nbody", { linked_entity_ids: ["pa"] }),
      noteRow("n-out", "# Outside note\n\nbody", { linked_entity_ids: ["pb"] }),
    ]);
    await insert("topic_notes", [linkRow("topic_notes", "note_id", TOPIC_A, "n-in", 0)]);

    await renderTopic(topicA);
    await screen.findByText("Paper A");
    const rowA = screen.getByText("Paper A").closest("li") as HTMLElement;
    const rowB = screen.getByText("Paper B").closest("li") as HTMLElement;
    await waitFor(() => expect(within(rowA).getByText(/Referenced in this topic by/)).toBeInTheDocument());
    expect(within(rowA).getByRole("link", { name: "Inside note" })).toBeInTheDocument();
    expect(within(rowB).getByText("Not referenced from this topic's notes")).toBeInTheDocument();
    expect(within(rowB).queryByText(/Outside note/)).not.toBeInTheDocument();

    fireEvent.click(within(rowA).getByRole("link", { name: "Inside note" }));
    expect(hoisted.navigateToView).toHaveBeenCalledWith("notes", "/notes/n-in?fromTopic=topic-a");
  });

  it("attaches an existing note found by name from the topic itself", async () => {
    await insert("notes", [noteRow("n-find", "# Findable thought\n\nbody"), noteRow("n-other", "# Something else")]);
    const attach = vi.fn(async (topicId: string, entityId: string) => {
      await insert("topic_notes", [linkRow("topic_notes", "note_id", topicId, entityId, 0)]);
      return true;
    });
    (useTopics as unknown as ReturnType<typeof vi.fn>).mockReturnValue(baseTopics({ attachTopicToEntity: attach }));

    await renderTopic(topicA);
    await within(await waitFor(() => category(/^Notes/))).findByText("No notes linked yet.");
    fireEvent.click(screen.getByRole("button", { name: "Add existing notes" }));
    const dialog = await screen.findByRole("dialog", { name: "Add existing notes" });
    fireEvent.change(within(dialog).getByLabelText("Search existing notes"), { target: { value: "findable" } });
    await within(dialog).findByText("Findable thought");
    await waitFor(() => expect(within(dialog).queryByText("Something else")).not.toBeInTheDocument());

    fireEvent.click(within(dialog).getByRole("button", { name: "Add Findable thought to Topic A" }));
    await within(dialog).findByText("Linked");
    expect(attach).toHaveBeenCalledWith(TOPIC_A, "n-find", "note");
    fireEvent.click(within(dialog).getByRole("button", { name: "Done" }));

    await waitFor(() => expect(within(category(/^Notes/)).getByText("Findable thought")).toBeInTheDocument());
    expect(screen.getByRole("heading", { name: "Topic A" })).toBeInTheDocument();
  });

  it("removes only the topic link and leaves the record and its other topic membership", async () => {
    const topicB = await makeTopic(TOPIC_B, "Topic B");
    await insert("papers", [paperRow("shared", "Shared paper"), paperRow("solo", "Solo paper")]);
    await linkPapers(TOPIC_A, ["shared", "solo"]);
    await linkPapers(TOPIC_B, ["shared"]);
    const detach = vi.fn(async (topicId: string, entityId: string) => {
      await demoSupabase.from("topic_papers").delete().eq("topic_id", topicId).eq("paper_id", entityId);
      return true;
    });
    (useTopics as unknown as ReturnType<typeof vi.fn>).mockReturnValue(baseTopics({ detachTopicFromEntity: detach }));

    await renderTopic(topicA);
    await screen.findByText("Shared paper");
    fireEvent.click(within(screen.getByText("Shared paper").closest("li") as HTMLElement).getByRole("button", { name: "Remove from topic" }));

    await waitFor(() => expect(screen.queryByText("Shared paper")).not.toBeInTheDocument());
    expect(detach).toHaveBeenCalledWith(TOPIC_A, "shared", "paper");
    expect(screen.getByText("Solo paper")).toBeInTheDocument();

    const { data: paper } = await demoSupabase.from("papers").select("id").eq("id", "shared");
    expect(paper).toHaveLength(1);
    const { data: links } = await demoSupabase.from("topic_papers").select("topic_id").eq("paper_id", "shared");
    expect(links).toEqual([{ topic_id: TOPIC_B }]);
    expect(topicB.id).toBe(TOPIC_B);
  });

  it("stores a paper's reading role per topic without touching the paper", async () => {
    const topicB = await makeTopic(TOPIC_B, "Topic B");
    await insert("papers", [paperRow("shared", "Shared paper")]);
    await linkPapers(TOPIC_A, ["shared"]);
    await linkPapers(TOPIC_B, ["shared"]);

    const first = await renderTopic(topicA);
    await screen.findByText("Shared paper");
    fireEvent.change(screen.getByLabelText("Role of Shared paper in this topic"), { target: { value: "starting_point" } });
    await waitFor(async () => {
      const { data } = await demoSupabase.from("topic_papers").select("role").eq("topic_id", TOPIC_A);
      expect(data).toEqual([{ role: "starting_point" }]);
    });
    first.unmount();

    await renderTopic(topicB);
    await screen.findByText("Shared paper");
    expect(screen.getByLabelText("Role of Shared paper in this topic")).toHaveValue("");
    fireEvent.change(screen.getByLabelText("Role of Shared paper in this topic"), { target: { value: "competing_evidence" } });
    await waitFor(async () => {
      const { data } = await demoSupabase.from("topic_papers").select("role").eq("topic_id", TOPIC_B);
      expect(data).toEqual([{ role: "competing_evidence" }]);
    });
    const { data: a } = await demoSupabase.from("topic_papers").select("role").eq("topic_id", TOPIC_A);
    expect(a).toEqual([{ role: "starting_point" }]);
    const { data: paper } = await demoSupabase.from("papers").select("*").eq("id", "shared");
    expect(paper?.[0]).not.toHaveProperty("role");
  });

  it("opens the one starting point, however old, while latest keeps its meaning", async () => {
    const papers = Array.from({ length: 6 }, (_, i) => paperRow(`s${i}`, `Seq paper ${i}`));
    await insert("papers", papers);
    await linkPapers(TOPIC_A, papers.map((p) => p.id));
    await demoSupabase.from("topic_papers").update({ role: "starting_point" }).eq("paper_id", "s0");
    await renderTopic(topicA);

    // s0 is the oldest link, outside the loaded preview.
    fireEvent.click(await screen.findByRole("button", { name: "Open starting point" }, { timeout: 8_000 }));
    expect(hoisted.navigateToView).toHaveBeenLastCalledWith("papers", expect.stringContaining("s0"));
    fireEvent.click(within(category(/^Papers/)).getByRole("button", { name: /Open latest/ }));
    await waitFor(() => expect(hoisted.navigateToView).toHaveBeenLastCalledWith("papers", expect.stringContaining("s5")));

    // Choosing another paper moves the designation, loaded or not.
    fireEvent.change(screen.getByLabelText("Role of Seq paper 4 in this topic"), { target: { value: "starting_point" } });
    await waitFor(async () => {
      const { data } = await demoSupabase.from("topic_papers").select("paper_id").eq("topic_id", TOPIC_A).eq("role", "starting_point");
      expect(data).toEqual([{ paper_id: "s4" }]);
    });
    await waitFor(() => {
      fireEvent.click(screen.getByRole("button", { name: "Open starting point" }));
      expect(hoisted.navigateToView).toHaveBeenLastCalledWith("papers", expect.stringContaining("s4"));
    });
  });

  it("dates research activity from linked work, not from the topic's details", async () => {
    const edited = { ...topicA, updated_at: "2026-06-01T12:00:00.000Z" };
    const first = await renderTopic(edited);
    const card = () => screen.getByText("Last work added").parentElement!;
    await waitFor(() => expect(card()).toHaveTextContent("Nothing linked"));
    first.unmount();

    await insert("papers", [paperRow("late", "Late paper")]);
    const added = "2026-07-15T12:00:00.000Z";
    await insert("topic_papers", [{ ...linkRow("topic_papers", "paper_id", TOPIC_A, "late", 0), created_at: added }]);
    await renderTopic(edited);
    await waitFor(() => expect(card()).toHaveTextContent(new Date(added).toLocaleString()));
    expect(screen.getByText("Details edited").parentElement).toHaveTextContent(new Date(edited.updated_at).toLocaleString());
  });
});
