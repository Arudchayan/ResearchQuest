import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Session, User } from "@supabase/supabase-js";
import App from "../../App";
import { useAppStore } from "../../store/appStore";
import { mockSupabaseClient } from "../mocks/supabase";

const shellMounts = vi.fn();
const syncCalls = vi.fn();

vi.mock("../../components/layout/v2/AppShell", () => ({
  AppShell: () => {
    const [draft, setDraft] = useState("");
    return (
      <div data-testid="shell">
        <MountProbe />
        <input aria-label="Draft" value={draft} onChange={(e) => setDraft(e.target.value)} />
      </div>
    );
  },
}));
function MountProbe() {
  useState(() => {
    shellMounts();
    return null;
  });
  return null;
}
vi.mock("../../components/layout/CommandPalette", () => ({ CommandPalette: () => null }));
vi.mock("../../components/layout/StaleBanner", () => ({ StaleBanner: () => null }));
vi.mock("../../components/layout/KeepAlivePanes", () => ({ KeepAlivePanes: () => null }));
vi.mock("../../hooks/useDataSync", () => ({
  useDataSync: (userId?: string) => syncCalls(userId),
}));
vi.mock("../../hooks/useTopics", () => ({ useTopics: () => ({}) }));
vi.mock("../../hooks/useTasks", () => ({ useTasks: () => ({}) }));

type AuthCallback = (event: string, session: Session | null) => void;

const userA = { id: "user-a", email: "a@example.com" } as User;
const userB = { id: "user-b", email: "b@example.com" } as User;
const sessionOf = (user: User) => ({ user }) as Session;

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

let authCallback: AuthCallback;
let profileReads: string[];
let profileResponder: (id: string) => Promise<{ data: unknown; error: unknown }>;

function profileOf(id: string) {
  return { id, display_name: id, total_xp: 0, current_level: 1 };
}

function installClient() {
  mockSupabaseClient.auth.onAuthStateChange.mockImplementation((cb: AuthCallback) => {
    authCallback = cb;
    return { data: { subscription: { unsubscribe: vi.fn() } } };
  });
  const baseFrom = mockSupabaseClient.from.getMockImplementation()!;
  mockSupabaseClient.from.mockImplementation((table: string) => {
    if (table !== "user_profiles") return baseFrom(table);
    let id = "";
    const builder: Record<string, unknown> = {};
    builder.select = () => builder;
    builder.eq = (_c: string, value: string) => {
      id = value;
      return builder;
    };
    builder.single = () => {
      profileReads.push(id);
      return profileResponder(id);
    };
    return builder;
  });
}

const storedProfileId = () =>
  (useAppStore.getState().user as { id?: string } | null)?.id ?? null;

describe("account bootstrap and auth events", () => {
  let baseFrom: ReturnType<typeof mockSupabaseClient.from.getMockImplementation>;

  // The workspace is a chunk of its own; the first test should not pay for loading it.
  beforeAll(async () => { await import("../../Workspace"); }, 30_000);
  beforeEach(() => {
    vi.clearAllMocks();
    baseFrom = mockSupabaseClient.from.getMockImplementation();
    profileReads = [];
    profileResponder = async (id) => ({ data: profileOf(id), error: null });
    window.history.replaceState({}, "", "/");
    useAppStore.getState().setUser(null);
    installClient();
  });

  afterEach(() => {
    if (baseFrom) mockSupabaseClient.from.mockImplementation(baseFrom);
  });

  it("lets a later auth event win over a slow initial session lookup", async () => {
    const lookup = deferred<{ data: { session: Session | null }; error: null }>();
    mockSupabaseClient.auth.getSession.mockReturnValueOnce(lookup.promise);
    render(<App />);
    await act(async () => authCallback("SIGNED_IN", sessionOf(userB)));
    await screen.findByTestId("shell");
    await act(async () => lookup.resolve({ data: { session: sessionOf(userA) }, error: null }));
    await waitFor(() => expect(storedProfileId()).toBe("user-b"));
    expect(syncCalls).toHaveBeenLastCalledWith("user-b");
    expect(profileReads).toEqual(["user-b"]);
  });

  it("uses the bootstrap session when no event arrives first", async () => {
    mockSupabaseClient.auth.getSession.mockResolvedValueOnce({
      data: { session: sessionOf(userA) },
      error: null,
    });
    render(<App />);
    await screen.findByTestId("shell");
    expect(syncCalls).toHaveBeenLastCalledWith("user-a");
  });

  it("stays signed out when sign-out arrives during bootstrap", async () => {
    const lookup = deferred<{ data: { session: Session | null }; error: null }>();
    mockSupabaseClient.auth.getSession.mockReturnValueOnce(lookup.promise);
    render(<App />);
    await act(async () => authCallback("SIGNED_OUT", null));
    await act(async () => lookup.resolve({ data: { session: sessionOf(userA) }, error: null }));
    expect(screen.queryByTestId("shell")).not.toBeInTheDocument();
    expect(await screen.findByRole("button", { name: /^Sign In$/i })).toBeInTheDocument();
    expect(profileReads).toEqual([]);
  });

  it("keeps the mounted workspace when the same account is announced again", async () => {
    mockSupabaseClient.auth.getSession.mockResolvedValueOnce({
      data: { session: sessionOf(userA) },
      error: null,
    });
    render(<App />);
    const draft = await screen.findByLabelText("Draft");
    fireEvent.change(draft, { target: { value: "unsaved thoughts" } });
    window.history.pushState({}, "", "/notes");
    expect(shellMounts).toHaveBeenCalledTimes(1);
    await act(async () => authCallback("SIGNED_IN", sessionOf({ ...userA })));
    await act(async () => authCallback("TOKEN_REFRESHED", sessionOf({ ...userA })));
    expect(screen.getByLabelText("Draft")).toHaveValue("unsaved thoughts");
    expect(shellMounts).toHaveBeenCalledTimes(1);
    expect(profileReads).toEqual(["user-a"]);
  });

  it("starts a fresh workspace for a different account", async () => {
    mockSupabaseClient.auth.getSession.mockResolvedValueOnce({
      data: { session: sessionOf(userA) },
      error: null,
    });
    render(<App />);
    fireEvent.change(await screen.findByLabelText("Draft"), { target: { value: "a's draft" } });
    await act(async () => authCallback("SIGNED_IN", sessionOf(userB)));
    await waitFor(() => expect(storedProfileId()).toBe("user-b"));
    expect(await screen.findByLabelText("Draft")).toHaveValue("");
    expect(shellMounts).toHaveBeenCalledTimes(2);
    expect(profileReads).toEqual(["user-a", "user-b"]);
  });

  it("ignores a stale profile that resolves after an account switch", async () => {
    const holdA = deferred<{ data: unknown; error: null }>();
    profileResponder = (id) =>
      id === "user-a" ? holdA.promise : Promise.resolve({ data: profileOf(id), error: null });
    mockSupabaseClient.auth.getSession.mockResolvedValueOnce({
      data: { session: sessionOf(userA) },
      error: null,
    });
    render(<App />);
    await waitFor(() => expect(profileReads).toEqual(["user-a"]));
    await act(async () => authCallback("SIGNED_IN", sessionOf(userB)));
    await waitFor(() => expect(storedProfileId()).toBe("user-b"));
    await screen.findByTestId("shell");
    await act(async () => holdA.resolve({ data: profileOf("user-a"), error: null }));
    expect(storedProfileId()).toBe("user-b");
    expect(syncCalls).toHaveBeenLastCalledWith("user-b");
  });

  it("ignores a profile that resolves after sign-out", async () => {
    const holdA = deferred<{ data: unknown; error: null }>();
    profileResponder = () => holdA.promise;
    mockSupabaseClient.auth.getSession.mockResolvedValueOnce({
      data: { session: sessionOf(userA) },
      error: null,
    });
    render(<App />);
    await waitFor(() => expect(profileReads).toEqual(["user-a"]));
    await act(async () => authCallback("SIGNED_OUT", null));
    await act(async () => holdA.resolve({ data: profileOf("user-a"), error: null }));
    expect(storedProfileId()).toBeNull();
    expect(screen.queryByTestId("shell")).not.toBeInTheDocument();
  });
});

describe("profile startup recovery", () => {
  let baseFrom: ReturnType<typeof mockSupabaseClient.from.getMockImplementation>;
  beforeEach(() => {
    vi.clearAllMocks();
    baseFrom = mockSupabaseClient.from.getMockImplementation();
    profileReads = [];
    window.history.replaceState({}, "", "/");
    installClient();
    mockSupabaseClient.auth.getSession.mockResolvedValue({
      data: { session: sessionOf(userA) },
      error: null,
    });
  });
  afterEach(() => {
    if (baseFrom) mockSupabaseClient.from.mockImplementation(baseFrom);
  });

  it("explains a missing profile separately from a read failure", async () => {
    profileResponder = async () => ({
      data: null,
      error: { code: "PGRST116", message: "0 rows" },
    });
    render(<App />);
    expect(await screen.findByTestId("profile-startup-missing")).toHaveTextContent(
      /hasn't been provisioned/i,
    );
    expect(screen.queryByTestId("shell")).not.toBeInTheDocument();
  });

  it("retries a failed profile read in place without another sign-in", async () => {
    let attempts = 0;
    profileResponder = async (id) => {
      attempts += 1;
      if (attempts === 1) return { data: null, error: { code: "500", message: "boom" } };
      return { data: profileOf(id), error: null };
    };
    render(<App />);
    const alert = await screen.findByTestId("profile-startup-error");
    expect(alert).toHaveTextContent(/still signed in/i);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByTestId("shell");
    expect(profileReads).toEqual(["user-a", "user-a"]);
    expect(mockSupabaseClient.auth.signInWithPassword).not.toHaveBeenCalled();
    expect(mockSupabaseClient.auth.getSession).toHaveBeenCalledTimes(1);
  });

  it("treats a rejected read as a temporary failure", async () => {
    profileResponder = () => Promise.reject(new Error("offline"));
    render(<App />);
    expect(await screen.findByTestId("profile-startup-error")).toBeInTheDocument();
  });
});
