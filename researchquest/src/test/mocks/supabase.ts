import { vi } from "vitest";

export const mockSupabaseClient = {
  auth: {
    getSession: vi.fn().mockResolvedValue({
      data: { session: null },
      error: null,
    }),
    getUser: vi.fn().mockResolvedValue({
      data: { user: null },
      error: null,
    }),
    onAuthStateChange: vi.fn((_callback) => {
      return {
        data: { subscription: { unsubscribe: vi.fn() } },
      };
    }),
    signInWithPassword: vi.fn(),
    signUp: vi.fn(),
    signOut: vi.fn(),
  },
  from: vi.fn(() => {
    const builder: any = { __count: 0 };
    builder.select = vi
      .fn()
      .mockImplementation(
        (_columns: string, _options?: { count?: string | null }) => builder,
      );
    builder.insert = vi.fn().mockReturnValue(builder);
    // An update reports the row it matched by id (an existing row), so the
    // affected-row check in useEntityCrud sees a successful save by default.
    builder.update = vi.fn().mockImplementation(() => {
      builder.__updating = true;
      return builder;
    });
    builder.upsert = vi.fn().mockReturnValue(builder);
    builder.delete = vi.fn().mockReturnValue(builder);
    builder.eq = vi.fn().mockImplementation((column: string, value: unknown) => {
      if (column === "id") builder.__matchedId = value;
      return builder;
    });
    builder.gte = vi.fn().mockReturnValue(builder);
    builder.neq = vi.fn().mockReturnValue(builder);
    builder.in = vi.fn().mockReturnValue(builder);
    builder.order = vi.fn().mockReturnValue(builder);
    builder.lte = vi.fn().mockReturnValue(builder);
    builder.not = vi.fn().mockReturnValue(builder);
    builder.or = vi.fn().mockReturnValue(builder);
    builder.is = vi.fn().mockReturnValue(builder);
    builder.limit = vi.fn().mockReturnValue(builder);
    builder.single = vi.fn().mockResolvedValue({ data: null, error: null });
    builder.maybeSingle = vi
      .fn()
      .mockResolvedValue({ data: null, error: null });
    builder.then = ((onFulfilled?: (value: any) => any) => {
      const data =
        builder.__updating && builder.__matchedId !== undefined
          ? [{ id: builder.__matchedId }]
          : null;
      const result = { data, error: null, count: builder.__count };
      return Promise.resolve(result).then(onFulfilled);
    }) as any;
    return builder;
  }),
  channel: vi.fn((_channelName) => ({
    on: vi.fn().mockReturnThis(),
    subscribe: vi.fn((callback) => {
      if (typeof callback === "function") {
        callback("SUBSCRIBED");
      }
      return {
        unsubscribe: vi.fn(),
      };
    }),
    unsubscribe: vi.fn(),
  })),
  functions: {
    invoke: vi.fn(),
  },
  rpc: vi.fn().mockResolvedValue({ data: null, error: null }),
};

vi.mock("../../lib/supabase", () => ({
  supabase: mockSupabaseClient,
  isDemoMode: false,
  hasSupabaseConfig: true,
  supabaseConfigErrorMessage: "Missing Supabase environment variables",
  DEMO_MODE_STORAGE_KEY: "rq_demo_mode",
  enableDemoModeAndReload: vi.fn(),
  disableDemoModeAndReload: vi.fn(),
}));

export const mockPaper = {
  id: "test-paper-id",
  user_id: "test-user-id",
  title: "Test Paper Title",
  authors: ["Author One", "Author Two"],
  doi: "10.1234/test.doi",
  source_url: "https://example.com/paper",
  abstract: "This is a test abstract",
  status: "To Read" as const,
  publication_date: "2024-01-01",
  notes: "Test notes",
  tags: ["tag1", "tag2"],
  created_at: "2024-01-01T00:00:00Z",
  updated_at: "2024-01-01T00:00:00Z",
};

export const mockIdea = {
  id: "test-idea-id",
  user_id: "test-user-id",
  title: "Test Idea",
  description: "Test idea description",
  stage: "Seed" as const,
  created_at: "2024-01-01T00:00:00Z",
  updated_at: "2024-01-01T00:00:00Z",
};

export const mockNote = {
  id: "test-note-id",
  user_id: "test-user-id",
  title: "Test Note",
  markdown_body: "# Test Note\n\nThis is a test note",
  tags: ["test"],
  created_at: "2024-01-01T00:00:00Z",
  updated_at: "2024-01-01T00:00:00Z",
};

export const mockTopic = {
  id: "test-topic-id",
  user_id: "test-user-id",
  name: "Test Topic",
  description: "Test topic description",
  note_count: 1,
  paper_count: 0,
  idea_count: 0,
  created_at: "2024-01-01T00:00:00Z",
  updated_at: "2024-01-01T00:00:00Z",
};
