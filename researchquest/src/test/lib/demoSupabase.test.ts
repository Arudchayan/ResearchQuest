import { afterEach, describe, expect, it, vi } from "vitest";
import { DEMO_TABLES_STORAGE_KEY } from "../../lib/demo";
import { demoSupabase, reloadDemoTablesFromStorage, resetDemoTablesToSeed, clearPersistedDemoTables, persistDemoTables } from "../../lib/demoSupabase";
import { DEMO_FIRST_RUN_NOTE_ID, DEMO_USER_ID } from "../../lib/demoData";

describe("demoSupabase", () => {
  it("starts with an active demo session (first-run must not require a second sign-in)", async () => {
    const { data } = await demoSupabase.auth.getSession();
    expect(data.session?.user.id).toBe(DEMO_USER_ID);
    expect(data.session?.access_token).toBeTruthy();
  });

  it("signs in with a session and demo user", async () => {
    const { data } = await demoSupabase.auth.signInWithPassword({
      email: "demo@researchquest.app",
      password: "ResearchQuest!2026",
    });

    expect(data.session).toBeTruthy();
    expect(data.session?.user.id).toBe(DEMO_USER_ID);
    expect(data.session?.access_token).toBeTruthy();
  });

  it("queries seeded notes with filters, ordering, and range", async () => {
    const { data, count } = await demoSupabase
      .from("notes")
      .select("id, user_id, title, markdown_body, tags, linked_entity_ids, created_at, updated_at", {
        count: "exact",
      })
      .eq("user_id", DEMO_USER_ID)
      .order("updated_at", { ascending: false })
      .range(0, 2);

    expect(data).toHaveLength(3);
    expect(count).toBe(10);
    expect(data?.[0]).toMatchObject({
      user_id: DEMO_USER_ID,
      title: "RAG design notes",
    });
    expect(data?.[0].id).toBeDefined();
    expect(data?.[0].markdown_body).toBeDefined();
  });

  it("says which registry it checked when a DOI is unknown", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("", { status: 404 })));
    const { data } = await demoSupabase.functions.invoke("fetch-paper", { body: { doi: "10.5281/zenodo.1" } });
    vi.unstubAllGlobals();

    expect((data as { error: { code: string; message: string } }).error).toEqual({
      code: "NOT_IN_DEMO",
      message: expect.stringContaining("checks no other registry"),
    });
  });

  it("counts papers with head queries", async () => {
    const { count, data } = await demoSupabase
      .from("papers")
      .select("id", { count: "exact", head: true })
      .eq("user_id", DEMO_USER_ID);

    expect(count).toBe(14);
    expect(data).toHaveLength(0);
  });

  it("projects topic relationship counts", async () => {
    const { data } = await demoSupabase
      .from("topics")
      .select("*, topic_notes(count), topic_papers(count), topic_ideas(count)")
      .eq("user_id", DEMO_USER_ID)
      .eq("id", "topic-ai-agents")
      .maybeSingle();

    expect(data?.id).toBe("topic-ai-agents");
    expect(data?.topic_notes?.[0]?.count).toBe(4);
    expect(data?.topic_papers?.[0]?.count).toBe(4);
    expect(data?.topic_ideas?.[0]?.count).toBe(2);
  });

  it("creates and reads back a task", async () => {
    const before = (
      await demoSupabase
        .from("tasks")
        .select("id")
        .eq("user_id", DEMO_USER_ID)
    ).count;

    const { data: created } = await demoSupabase
      .from("tasks")
      .insert({
        user_id: DEMO_USER_ID,
        title: "Demo-only test task",
        completed: false,
        priority: "low",
      })
      .select()
      .single();

    expect(created?.id).toBeDefined();
    expect(created?.title).toBe("Demo-only test task");

    const after = (
      await demoSupabase
        .from("tasks")
        .select("id")
        .eq("user_id", DEMO_USER_ID)
        .eq("title", "Demo-only test task")
    ).count;
    expect(after).toBeNull();

    const afterRows = await demoSupabase
      .from("tasks")
      .select("id", { count: "exact" })
      .eq("user_id", DEMO_USER_ID)
      .eq("title", "Demo-only test task");
    expect(afterRows.count).toBe(1);
    expect(afterRows.data?.length).toBe(1);
  });

  it("updates and deletes rows", async () => {
    const { data: created } = await demoSupabase
      .from("tasks")
      .insert({
        user_id: DEMO_USER_ID,
        title: "Demo-only mutable task",
        completed: false,
        priority: "medium",
      })
      .select()
      .single();

    await demoSupabase
      .from("tasks")
      .update({ completed: true })
      .eq("id", created?.id);

    const { data: updated } = await demoSupabase
      .from("tasks")
      .select("completed")
      .eq("id", created?.id)
      .maybeSingle();
    expect(updated?.completed).toBe(true);

    await demoSupabase.from("tasks").delete().eq("id", created?.id);

    const { data: removed } = await demoSupabase
      .from("tasks")
      .select("id")
      .eq("id", created?.id)
      .maybeSingle();
    expect(removed).toBeNull();
  });

  it("supports upsert on conflict", async () => {
    await demoSupabase.from("tasks").upsert(
      {
        id: "upsert-test-task",
        user_id: DEMO_USER_ID,
        title: "Upsert first",
        completed: false,
        priority: "low",
      },
      { onConflict: "id" },
    );
    await demoSupabase.from("tasks").upsert(
      {
        id: "upsert-test-task",
        user_id: DEMO_USER_ID,
        title: "Upsert second",
        completed: true,
        priority: "low",
      },
      { onConflict: "id" },
    );

    const { data } = await demoSupabase
      .from("tasks")
      .select("title, completed")
      .eq("id", "upsert-test-task")
      .maybeSingle();
    expect(data).toMatchObject({ title: "Upsert second", completed: true });
  });

  it("preserves a conflicting row and returns only inserted rows when ignoring duplicates", async () => {
    const existing = { id: "keep-backup-task", user_id: DEMO_USER_ID, title: "Original title" };
    const newTask = { ...existing, id: "add-backup-task", title: "New title" };
    await demoSupabase.from("tasks").insert(existing);

    const { data: inserted, error } = await demoSupabase
      .from("tasks")
      .upsert([{ ...existing, title: "Replacement title" }, newTask], {
        onConflict: "id",
        ignoreDuplicates: true,
      })
      .select("id, title");

    expect(error).toBeNull();
    expect(inserted).toEqual([{ id: newTask.id, title: newTask.title }]);
    const { data: kept } = await demoSupabase
      .from("tasks")
      .select("title")
      .eq("id", existing.id)
      .single();
    expect(kept?.title).toBe(existing.title);
  });

  it("ignores repeat idea promotions without updating the original task", async () => {
    const first = {
      user_id: DEMO_USER_ID,
      source_idea_id: "demo-source-idea",
      title: "First promoted task",
    };
    const conflict = { onConflict: "user_id,source_idea_id", ignoreDuplicates: true };
    const { data: inserted } = await demoSupabase.from("tasks")
      .upsert(first, conflict).select().maybeSingle();
    const repeat = await demoSupabase.from("tasks")
      .upsert({ ...first, title: "Repeat" }, conflict).select().maybeSingle();
    expect(repeat.data).toBeNull();
    const { data: tasks } = await demoSupabase.from("tasks")
      .select("*").eq("source_idea_id", first.source_idea_id);
    expect(tasks).toEqual([expect.objectContaining({ id: inserted?.id, title: first.title })]);
  });

  it("runs the idea transaction RPC", async () => {
    const { data } = await demoSupabase.rpc("save_idea_with_links", {
      p_user_id: DEMO_USER_ID,
      p_idea_id: null,
      p_title: "RPC demo idea",
      p_description: "Created through the demo RPC.",
      p_stage: "Seed",
      p_linked_note_ids: [],
      p_linked_paper_ids: [],
    });

    expect(data?.id).toBeDefined();
    expect(data?.title).toBe("RPC demo idea");
  });

  it("rejects saving an idea that no longer exists instead of recreating it (#1515)", async () => {
    resetDemoTablesToSeed();
    const { data: before } = await demoSupabase.from("ideas").select("id");
    const { data, error } = await demoSupabase.rpc("save_idea_with_links", {
      p_user_id: DEMO_USER_ID,
      p_idea_id: "idea-deleted-elsewhere",
      p_title: "Edited after delete",
      p_description: null,
      p_stage: "Seed",
      p_linked_note_ids: [],
      p_linked_paper_ids: [],
    });
    expect(data).toBeNull();
    expect(error?.message).toContain("not found");
    const { data: after } = await demoSupabase.from("ideas").select("id");
    expect(after).toHaveLength((before as unknown[]).length);
  });

  it("removing a demo row makes a later update affect nothing (#1515)", async () => {
    resetDemoTablesToSeed();
    const { data: created } = await demoSupabase.from("notes")
      .insert({ user_id: DEMO_USER_ID, title: "Gone soon", markdown_body: "" }).select().single();
    await demoSupabase.from("notes").delete().eq("id", created?.id).eq("user_id", DEMO_USER_ID);
    const { data, error } = await demoSupabase.from("notes")
      .update({ title: "Edited" }).eq("id", created?.id).eq("user_id", DEMO_USER_ID).select("id");
    expect(error).toBeNull();
    expect(data).toEqual([]);
  });

  it("keeps edited idea title and linked ids across a demo table rehydrate", async () => {
    clearPersistedDemoTables();
    resetDemoTablesToSeed();

    const { data: created } = await demoSupabase.rpc("save_idea_with_links", {
      p_user_id: DEMO_USER_ID,
      p_idea_id: null,
      p_title: "QA idea 807",
      p_description: "Created through the demo RPC.",
      p_stage: "Seed",
      p_linked_note_ids: [],
      p_linked_paper_ids: [],
    });
    expect(created?.id).toBeDefined();

    const linkedNoteIds = [DEMO_FIRST_RUN_NOTE_ID];
    const linkedPaperIds = ["paper-0001"];
    const { data: edited } = await demoSupabase.rpc("save_idea_with_links", {
      p_user_id: DEMO_USER_ID,
      p_idea_id: created?.id,
      p_title: "QA idea 807 edited",
      p_description: "Edited through the demo RPC.",
      p_stage: "Developing",
      p_linked_note_ids: linkedNoteIds,
      p_linked_paper_ids: linkedPaperIds,
    });
    expect(edited?.title).toBe("QA idea 807 edited");

    resetDemoTablesToSeed();
    const hydrated = reloadDemoTablesFromStorage();
    expect(hydrated).toBe(true);

    const { data: restored } = await demoSupabase
      .from("ideas")
      .select("title, description, stage, linked_note_ids, linked_paper_ids")
      .eq("id", created?.id)
      .maybeSingle();

    expect(restored?.title).toBe("QA idea 807 edited");
    expect(restored?.description).toBe("Edited through the demo RPC.");
    expect(restored?.stage).toBe("Developing");
    expect(restored?.linked_note_ids).toEqual(linkedNoteIds);
    expect(restored?.linked_paper_ids).toEqual(linkedPaperIds);

    resetDemoTablesToSeed();
    clearPersistedDemoTables();
  });

  it("invokes the deep research function", async () => {
    const { data, error } = await demoSupabase.functions.invoke("deep-research", {
      body: { query: "attention mechanisms" },
    });

    expect(error).toBeNull();
    expect(data?.data?.summary).toContain("attention");
    expect(data?.data?.reasoningSteps.length).toBeGreaterThan(0);
    expect(data?.data?.provenance.mode).toBe("demo");
    for (const claim of data?.data?.claims ?? []) {
      expect(claim.text).toContain("simulated");
      expect(claim).not.toHaveProperty("supported");
    }
  });

  it("invokes fetch-paper for DOI and query lookups", async () => {
    const doiResult = await demoSupabase.functions.invoke("fetch-paper", {
      body: { doi: "10.48550/arXiv.2005.11401" },
    });
    expect(doiResult.data?.data?.title).toContain("Retrieval-Augmented");

    const queryResult = await demoSupabase.functions.invoke("fetch-paper", {
      body: { query: "transformer", rows: 2 },
    });
    expect(queryResult.data?.data?.length).toBe(2);
  });

  it("resolves the Attention Is All You Need arXiv DOI instead of the first mock paper", async () => {
    const result = await demoSupabase.functions.invoke("fetch-paper", {
      body: { doi: "https://doi.org/10.48550/arXiv.1706.03762" },
    });
    expect(result.error).toBeNull();
    expect(result.data?.data?.title).toBe("Attention Is All You Need");
    expect(result.data?.data?.doi).toBe("10.48550/arXiv.1706.03762");
    expect(result.data?.data?.title).not.toContain("Retrieval-Augmented");
  });

  it("applies year bounds and offsets to the demo keyword search", async () => {
    const search = async (body: Record<string, unknown>) =>
      (await demoSupabase.functions.invoke("fetch-paper", {
        body: { query: "transformer", rows: 1, ...body },
      })).data;

    const first = await search({ fromYear: 2018, toYear: 2023 });
    expect(first?.data).toMatchObject([{ publicationDate: 2020 }]);
    expect(first?.nextOffset).toBe(1);
    const second = await search({ fromYear: 2018, toYear: 2023, offset: 1 });
    expect(second?.data).toMatchObject([{ publicationDate: 2023 }]);
    expect(second?.nextOffset).toBeNull();
  });

  describe("fetch-paper Crossref fallback", () => {
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it("resolves a Crossref-registered DOI via api.crossref.org/works/{doi}", async () => {
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          status: "ok",
          message: {
            DOI: "10.1038/nature14539",
            title: ["Deep learning"],
            author: [
              { given: "Yann", family: "LeCun" },
              { given: "Yoshua", family: "Bengio" },
              { given: "Geoffrey", family: "Hinton" },
            ],
            published: { "date-parts": [[2015, 5, 27]] },
            URL: "https://doi.org/10.1038/nature14539",
            "container-title": ["Nature"],
            publisher: "Springer Nature",
            type: "journal-article",
          },
        }),
      });
      vi.stubGlobal("fetch", fetchMock);

      const result = await demoSupabase.functions.invoke("fetch-paper", {
        body: { doi: "10.1038/nature14539" },
      });

      expect(result.error).toBeNull();
      expect(result.data?.error).toBeNull();
      expect(result.data?.data).toMatchObject({
        doi: "10.1038/nature14539",
        title: "Deep learning",
        authors: ["Yann LeCun", "Yoshua Bengio", "Geoffrey Hinton"],
        publicationDate: 2015,
        containerTitle: "Nature",
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
        "https://api.crossref.org/works/10.1038%2Fnature14539",
      );
    });

    it("keeps a seeded arXiv DOI on the local catalog without calling Crossref", async () => {
      const fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);

      const result = await demoSupabase.functions.invoke("fetch-paper", {
        body: { doi: "10.48550/arXiv.2210.03629" },
      });

      expect(result.error).toBeNull();
      expect(result.data?.data?.title).toBe(
        "ReAct: Synergizing Reasoning and Acting in Language Models",
      );
      expect(result.data?.data?.doi).toBe("10.48550/arXiv.2210.03629");
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  it("subscribes and emits realtime channel events", async () => {
    let received: string | null = null;
    const channel = demoSupabase
      .channel("test_channel")
      .on(
        "postgres_changes",
        { schema: "public", table: "tasks", filter: `user_id=eq.${DEMO_USER_ID}` },
        (payload) => {
          received = payload.eventType;
        },
      )
      .subscribe();

    await demoSupabase.from("tasks").insert({
      user_id: DEMO_USER_ID,
      title: "Realtime demo task",
      completed: false,
      priority: "low",
    });

    expect(received).toBe("INSERT");
    channel.unsubscribe();
  });

  it("keeps note-first-run title across a demo seed reload", async () => {
    await demoSupabase
      .from("notes")
      .update({
        title: "Demo research synthesis",
        markdown_body: "# Demo research synthesis\n\nBody",
      })
      .eq("id", DEMO_FIRST_RUN_NOTE_ID);

    resetDemoTablesToSeed();
    const seeded = await demoSupabase
      .from("notes")
      .select("title")
      .eq("id", DEMO_FIRST_RUN_NOTE_ID)
      .maybeSingle();
    expect(seeded.data?.title).toBe("");

    reloadDemoTablesFromStorage();
    const restored = await demoSupabase
      .from("notes")
      .select("title, markdown_body")
      .eq("id", DEMO_FIRST_RUN_NOTE_ID)
      .maybeSingle();
    expect(restored.data?.title).toBe("Demo research synthesis");
    expect(String(restored.data?.markdown_body)).toContain("Demo research synthesis");

    resetDemoTablesToSeed();
    clearPersistedDemoTables();
  });

  it("supports PostgREST or() filters used by Load older and older-than", async () => {
    resetDemoTablesToSeed();
    // The seeded sample leads would share these pages.
    await demoSupabase.from("feed_items").delete().eq("user_id", DEMO_USER_ID);

    const newer = await demoSupabase.from("feed_items").insert({
      user_id: DEMO_USER_ID,
      type: "paper",
      title: "Newer",
      payload: {},
      status: "new",
      published_at: "2026-09-20T12:00:00.000Z",
      created_at: "2026-09-21T12:00:00.000Z",
    }).select("id").single();
    const older = await demoSupabase.from("feed_items").insert({
      user_id: DEMO_USER_ID,
      type: "paper",
      title: "Older",
      payload: {},
      status: "new",
      published_at: "2026-01-01T00:00:00.000Z",
      created_at: "2026-01-02T00:00:00.000Z",
    }).select("id").single();
    const nullPublished = await demoSupabase.from("feed_items").insert({
      user_id: DEMO_USER_ID,
      type: "paper",
      title: "Null published",
      payload: {},
      status: "new",
      published_at: null,
      created_at: "2026-01-03T00:00:00.000Z",
    }).select("id").single();

    const keyset = await demoSupabase
      .from("feed_items")
      .select("id, title")
      .eq("user_id", DEMO_USER_ID)
      .or(
        [
          'published_at.lt."2026-09-20T12:00:00.000Z"',
          'and(published_at.eq."2026-09-20T12:00:00.000Z",created_at.lt."2026-09-21T12:00:00.000Z")',
          `and(published_at.eq."2026-09-20T12:00:00.000Z",created_at.eq."2026-09-21T12:00:00.000Z",id.lt."${String(newer.data?.id)}")`,
          "published_at.is.null",
        ].join(","),
      )
      .order("published_at", { ascending: false, nullsFirst: false })
      .order("created_at", { ascending: false });

    expect(keyset.error).toBeNull();
    const titles = (keyset.data as Array<{ title: string }>).map((row) => row.title);
    expect(titles).toEqual(["Older", "Null published"]);
    expect(titles).not.toContain("Newer");

    const olderThan = await demoSupabase
      .from("feed_items")
      .select("id, title")
      .or(
        'published_at.lt."2026-02-01T00:00:00.000Z",and(published_at.is.null,created_at.lt."2026-02-01T00:00:00.000Z")',
      );
    const olderTitles = (olderThan.data as Array<{ title: string }>).map(
      (row) => row.title,
    );
    expect(olderTitles).toContain("Older");
    expect(olderTitles).toContain("Null published");
    expect(olderTitles).not.toContain("Newer");
    void older.data;
    void nullPublished.data;

    resetDemoTablesToSeed();
    clearPersistedDemoTables();
  });

  it.each(["insert", "update", "delete"] as const)(
    "preserves another tab's project edits during a demo milestone %s",
    async (operation) => {
      clearPersistedDemoTables();
      resetDemoTablesToSeed();
      try {
        const project = await demoSupabase.from("research_projects")
          .select("id").eq("user_id", DEMO_USER_ID).single();
        const projectId = (project.data as { id: string }).id;
        const milestones = await demoSupabase.from("research_milestones")
          .select("id").eq("project_id", projectId);
        const [{ id: milestoneId }] = milestones.data as Array<{ id: string }>;

        persistDemoTables();
        const snapshot = JSON.parse(localStorage.getItem(DEMO_TABLES_STORAGE_KEY)!);
        const newer = { status: "completed", start_date: "2027-02-22", target_date: "2027-03-08" };
        snapshot.research_projects = snapshot.research_projects.map((row: { id: string }) =>
          row.id === projectId ? { ...row, ...newer } : row);
        localStorage.setItem(DEMO_TABLES_STORAGE_KEY, JSON.stringify(snapshot));

        const table = demoSupabase.from("research_milestones");
        const result = await (operation === "insert"
          ? table.insert({ user_id: DEMO_USER_ID, project_id: projectId, title: "New milestone" }).select("title").single()
          : operation === "update"
            ? table.update({ completed: true }).eq("id", milestoneId).select("completed").single()
            : table.delete().eq("id", milestoneId));
        expect(result.error).toBeNull();
        expect(reloadDemoTablesFromStorage()).toBe(true);
        const saved = await demoSupabase.from("research_projects").select("*").eq("id", projectId).single();
        expect(saved.data).toMatchObject(newer);

        const savedMilestones = await demoSupabase.from("research_milestones")
          .select("*").eq("project_id", projectId);
        const expectedRow = {
          insert: { title: "New milestone" },
          update: { id: milestoneId, completed: true },
          delete: { id: milestoneId },
        }[operation];
        const matches = (savedMilestones.data as Array<Record<string, unknown>>).some((row) =>
          Object.entries(expectedRow).every(([key, value]) => row[key] === value));
        expect(matches).toBe(operation !== "delete");
      } finally {
        clearPersistedDemoTables();
        resetDemoTablesToSeed();
      }
    },
  );

  it("orders project names as text, including mixed case and date-like names", async () => {
    clearPersistedDemoTables();
    resetDemoTablesToSeed();
    try {
      const names = ["Équipe", "apple", "Zebra", "March 2027", "April 2027"];
      const inserted = await demoSupabase.from("research_projects")
        .insert(names.map((name) => ({ user_id: DEMO_USER_ID, name })));
      expect(inserted.error).toBeNull();
      expect(reloadDemoTablesFromStorage()).toBe(true);
      const { data, error } = await demoSupabase.from("research_projects")
        .select("name").eq("user_id", DEMO_USER_ID).order("name").order("id");
      expect(error).toBeNull();
      expect((data as { name: string }[]).map(({ name }) => name).filter((name) => names.includes(name)))
        .toEqual(["April 2027", "March 2027", "Zebra", "apple", "Équipe"]);
    } finally {
      clearPersistedDemoTables();
      resetDemoTablesToSeed();
    }
  });

  it("rejects duplicate milestone IDs atomically without changing stored rows", async () => {
    clearPersistedDemoTables();
    resetDemoTablesToSeed();
    try {
      const { data: project } = await demoSupabase.from("research_projects")
        .select("id").eq("user_id", DEMO_USER_ID).single();
      const projectId = (project as { id: string }).id;
      const table = () => demoSupabase.from("research_milestones");
      const { data: before } = await table().select("*").eq("project_id", projectId);
      const [existing] = before as Array<{ id: string }>;
      const newRow = { id: "new-milestone", user_id: DEMO_USER_ID, project_id: projectId, title: "Fresh" };
      const conflict = { ...newRow, id: existing.id, title: "Do not overwrite" };
      expect((await table().insert([newRow, conflict])).error?.code).toBe("23505");
      expect((await table().insert([newRow, newRow])).error?.code).toBe("23505");
      expect((await table().select("*").eq("project_id", projectId)).data).toEqual(before);
    } finally {
      clearPersistedDemoTables();
      resetDemoTablesToSeed();
    }
  });

  it("mirrors the milestone project FK: same-owner parent required, cascade on project delete", async () => {
    resetDemoTablesToSeed();
    const { data: project } = await demoSupabase.from("research_projects")
      .select("id").eq("user_id", DEMO_USER_ID).single();
    const projectId = (project as { id: string }).id;
    const seeded = await demoSupabase.from("research_milestones").select("id").eq("project_id", projectId);
    expect(seeded.data).toHaveLength(2);

    const orphan = await demoSupabase.from("research_milestones")
      .insert({ user_id: DEMO_USER_ID, project_id: "missing-project", title: "Orphan" });
    expect(orphan.error?.code).toBe("23503");
    const foreign = await demoSupabase.from("research_milestones")
      .insert({ user_id: "someone-else", project_id: projectId, title: "Foreign" });
    expect(foreign.error?.code).toBe("23503");

    await demoSupabase.from("research_projects").delete().eq("id", projectId).eq("user_id", DEMO_USER_ID);
    const left = await demoSupabase.from("research_milestones").select("id").eq("project_id", projectId);
    expect(left.data).toEqual([]);
    resetDemoTablesToSeed();
    clearPersistedDemoTables();
  });
});

describe("demo restore_workspace_backup", () => {
  const owned = (rows: Record<string, unknown>[]) => rows.map((row) => ({ user_id: DEMO_USER_ID, ...row }));

  it("restores every collection, skips existing IDs and unique link pairs", async () => {
    resetDemoTablesToSeed();
    const payload = {
      topics: owned([{ id: "rb-topic", name: "Restored topic" }]),
      notes: owned([{ id: "rb-note", title: "Restored", markdown_body: "x" }]),
      topic_notes: owned([{ id: "rb-link", topic_id: "rb-topic", note_id: "rb-note" }]),
    };
    expect((await demoSupabase.rpc("restore_workspace_backup", { p_data: payload })).data).toEqual({ imported: 3, skipped: 0, notRestored: 0, tables: expect.any(Object) });
    // Same pair under a different link ID is skipped, not a late insert error.
    const again = { ...payload, topic_notes: owned([{ id: "rb-link-2", topic_id: "rb-topic", note_id: "rb-note" }]) };
    expect((await demoSupabase.rpc("restore_workspace_backup", { p_data: again })).data).toEqual({ imported: 0, skipped: 3, notRestored: 0, tables: expect.any(Object) });
    const links = await demoSupabase.from("topic_notes").select("*").eq("note_id", "rb-note");
    expect(links.data).toHaveLength(1);
  });

  it("keeps archived_at on a restored note and when a note is archived and restored", async () => {
    resetDemoTablesToSeed();
    const archivedAt = "2026-12-03T00:00:00.000Z";
    await demoSupabase.rpc("restore_workspace_backup", { p_data: {
      notes: owned([{ id: "rb-archived", title: "Shelved", markdown_body: "x", archived_at: archivedAt }]),
    } });
    const restored = await demoSupabase.from("notes").select("*").eq("id", "rb-archived").single();
    expect(restored.data).toMatchObject({ id: "rb-archived", title: "Shelved", archived_at: archivedAt });

    await demoSupabase.from("notes").update({ archived_at: null }).eq("id", "rb-archived").eq("user_id", DEMO_USER_ID);
    const active = await demoSupabase.from("notes").select("*").eq("id", "rb-archived").single();
    expect(active.data).toMatchObject({ id: "rb-archived", title: "Shelved", archived_at: null });
    await demoSupabase.from("notes").update({ archived_at: archivedAt }).eq("id", "rb-archived").eq("user_id", DEMO_USER_ID);
    const again = await demoSupabase.from("notes").select("*").eq("id", "rb-archived").single();
    expect(again.data).toMatchObject({ archived_at: archivedAt });
  });

  it("rolls back every earlier insert when the final link insert fails", async () => {
    resetDemoTablesToSeed();
    const before = (await demoSupabase.from("notes").select("id", { count: "exact" })).count;
    const { data, error } = await demoSupabase.rpc("restore_workspace_backup", { p_data: {
      topics: owned([{ id: "rb-t2", name: "T" }]),
      notes: owned([{ id: "rb-n2", title: "N", markdown_body: "" }]),
      topic_notes: owned([{ id: "rb-l2", topic_id: "rb-t2", note_id: "missing-note" }]),
    } });
    expect(data).toBeNull();
    expect(error).toMatchObject({ code: "23503" });
    expect((await demoSupabase.from("notes").select("id", { count: "exact" })).count).toBe(before);
    expect((await demoSupabase.from("topics").select("id").eq("id", "rb-t2")).data).toEqual([]);
  });
});

describe("demo promote_feed_item", () => {
  const seedLead = async (id: string) => {
    await demoSupabase.from("feed_items").insert({
      id, user_id: DEMO_USER_ID, source_id: null, status: "new", type: "paper", title: "Lead", payload: { keep: true },
    });
  };
  const promote = (id: string, row: Record<string, unknown>, target = "task") =>
    demoSupabase.rpc("promote_feed_item", { p_user_id: DEMO_USER_ID, p_item_id: id, p_target: target, p_row: row });

  it("creates one destination and confirms the item together, then reports a repeat", async () => {
    resetDemoTablesToSeed();
    await seedLead("lead-1");
    const first = await promote("lead-1", { title: "Promoted", user_id: "someone-else" });
    expect(first.data).toMatchObject({
      outcome: "promoted",
      entity: { title: "Promoted", user_id: DEMO_USER_ID },
      item: { status: "promoted", payload: { keep: true, promotion: { target: "task" } } },
    });
    const entityId = (first.data as { entity: { id: string } }).entity.id;
    expect((await demoSupabase.from("tasks").select("id").eq("id", entityId)).data).toHaveLength(1);
    expect((await promote("lead-1", { title: "Again" })).data).toEqual({ outcome: "already_promoted" });
    expect((await demoSupabase.from("tasks").select("id").eq("title", "Again")).data).toEqual([]);
    expect((await promote("missing", { title: "x" })).data).toEqual({ outcome: "not_found" });
    resetDemoTablesToSeed();
    clearPersistedDemoTables();
  });

  it("rejects a bad row or target without touching the lead", async () => {
    resetDemoTablesToSeed();
    await seedLead("lead-2");
    expect((await promote("lead-2", { title: "" })).error).toMatchObject({ code: "22023" });
    expect((await promote("lead-2", { title: "x" }, "widget")).error).toMatchObject({ code: "22023" });
    expect((await demoSupabase.from("feed_items").select("status").eq("id", "lead-2")).data).toEqual([{ status: "new" }]);
    const other = await demoSupabase.rpc("promote_feed_item", { p_user_id: "other", p_item_id: "lead-2", p_target: "task", p_row: { title: "x" } });
    expect(other.error).toMatchObject({ code: "42501" });
    resetDemoTablesToSeed();
    clearPersistedDemoTables();
  });
});
