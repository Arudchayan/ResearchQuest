// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { DEMO_FIRST_RUN_PATH, DEMO_FIRST_RUN_TOPIC_ID } from "../../lib/demo";
import { buildDemoTables, DEMO_FIRST_RUN_NOTE_ID } from "../../lib/demoData";

describe("demo first-run seed and entry", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
  });

  it("seeds the first-run topic with an idea that has papers on both sides, and an empty note", () => {
    const tables = buildDemoTables();
    const topicId = DEMO_FIRST_RUN_TOPIC_ID;

    const paperIds = tables.topic_papers
      .filter((row) => row.topic_id === topicId)
      .map((row) => row.paper_id);
    expect(paperIds.length).toBeLessThanOrEqual(4);

    const ideaIds = tables.topic_ideas.filter((row) => row.topic_id === topicId).map((row) => row.idea_id);
    const stances = tables.ideas
      .filter((row) => ideaIds.includes(row.id))
      .map((idea) => Object.entries((idea.evidence_annotations ?? {}) as Record<string, { stance: string }>)
        .filter(([paperId]) => paperIds.includes(paperId))
        .map(([, evidence]) => evidence.stance));
    expect(stances).toContainEqual(expect.arrayContaining(["supports", "challenges"]));

    const noteIds = tables.topic_notes
      .filter((row) => row.topic_id === topicId)
      .map((row) => row.note_id);
    expect(noteIds).toContain(DEMO_FIRST_RUN_NOTE_ID);

    const emptyNote = tables.notes.find((row) => row.id === DEMO_FIRST_RUN_NOTE_ID);
    expect(emptyNote).toBeDefined();
    expect(String(emptyNote?.markdown_body ?? "").trim()).toBe("");
  });

  it("enters demo mode and lands on the seeded topic path (not dashboard)", async () => {
    const supabase = await vi.importActual<typeof import("../../lib/supabase")>(
      "../../lib/supabase",
    );

    const assign = vi.fn();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { assign, reload: vi.fn(), pathname: "/", href: "http://localhost/" },
    });

    supabase.enableDemoModeAndReload();

    expect(localStorage.getItem(supabase.DEMO_MODE_STORAGE_KEY)).toBe("1");
    expect(assign).toHaveBeenCalledWith(DEMO_FIRST_RUN_PATH);
    expect(DEMO_FIRST_RUN_PATH).toBe(`/topics/${DEMO_FIRST_RUN_TOPIC_ID}`);
    expect(DEMO_FIRST_RUN_PATH).not.toBe("/");
  });

  it("aborts entry when unsaved changes are rejected (data-loss guard)", async () => {
    const supabase = await vi.importActual<typeof import("../../lib/supabase")>(
      "../../lib/supabase",
    );

    const assign = vi.fn();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { assign, reload: vi.fn(), pathname: "/", href: "http://localhost/" },
    });
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);

    const entered = supabase.enableDemoModeAndReload({
      hasUnsavedChanges: true,
    });

    expect(entered).toBe(false);
    expect(confirm).toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
    expect(localStorage.getItem(supabase.DEMO_MODE_STORAGE_KEY)).not.toBe("1");
  });

  it("exits demo mode to the full workspace (no dead-end loop)", async () => {
    const supabase = await vi.importActual<typeof import("../../lib/supabase")>(
      "../../lib/supabase",
    );

    localStorage.setItem(supabase.DEMO_MODE_STORAGE_KEY, "1");
    const assign = vi.fn();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: {
        assign,
        reload: vi.fn(),
        pathname: DEMO_FIRST_RUN_PATH,
        href: `http://localhost${DEMO_FIRST_RUN_PATH}`,
      },
    });

    supabase.disableDemoModeAndReload("/");

    expect(localStorage.getItem(supabase.DEMO_MODE_STORAGE_KEY)).toBeNull();
    expect(assign).toHaveBeenCalledWith("/");
  });
});
