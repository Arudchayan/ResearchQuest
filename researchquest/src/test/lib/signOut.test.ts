// @vitest-environment jsdom
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ client: null as unknown, clear: vi.fn() }));
vi.mock("../../lib/supabase", () => ({ get supabase() { return mocks.client; } }));
vi.mock("../../lib/idbCache", async (original) => ({ ...(await original<object>()), clearAccountListCache: mocks.clear }));

import { setSignedOut } from "../../lib/signedOut";
import { signOutOfWorkspace } from "../../lib/signOut";
import { writeComposeDraft, writeNoteDraft } from "../../utils/noteDraft";
import { storedKeys } from "../../utils/storageKeys";

const URL_BASE = "https://project.example.test";
const SESSION = "sb-project-auth-token";
const draft = { title: "T", content: "Text", base: { title: "T", content: "" } };
const now = () => Math.floor(Date.now() / 1000);

let client: SupabaseClient;
const request = vi.fn<(url: string, options?: RequestInit) => Promise<Response>>();
const calls = () => request.mock.calls.map(([url]) => String(url).replace(`${URL_BASE}/auth/v1/`, ""));
const never = () => new Promise<never>(() => undefined);

function storeSession(expiresAt: number) {
  localStorage.setItem(SESSION, JSON.stringify({
    access_token: "header.e30.token", refresh_token: "refresh", token_type: "bearer", expires_in: 3600,
    expires_at: expiresAt, user: { id: "user-1" },
  }));
}

beforeEach(() => {
  localStorage.clear();
  mocks.clear.mockReset().mockResolvedValue(undefined);
  request.mockReset().mockRejectedValue(new TypeError("Failed to fetch"));
  vi.stubGlobal("fetch", request);
  vi.stubEnv("VITE_SUPABASE_URL", URL_BASE);
  vi.stubEnv("VITE_SUPABASE_ANON_KEY", "anon");
  // The real client, so a change to how it stores the session shows here.
  client = createClient(URL_BASE, "anon", { auth: { autoRefreshToken: false } });
  mocks.client = client;
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("signOutOfWorkspace", () => {
  it.each([["valid", 3600], ["expired", -60]])("ends a %s session offline at once and removes this account's text", async (_name, left) => {
    await client.auth.getSession();
    storeSession(now() + left);
    writeNoteDraft("user-1", "note", draft);
    const started = Date.now();
    await signOutOfWorkspace("user-1");
    expect(Date.now() - started).toBeLessThan(1000);
    expect(storedKeys("sb-")).toEqual([]);
    expect(storedKeys("rq:note-draft:")).toEqual([]);
    expect((await client.auth.getSession()).data.session).toBeNull();
  });

  it("has removed everything by the time the sign-in screen shows", async () => {
    storeSession(now() + 3600);
    writeNoteDraft("user-1", "note", draft);
    let cleared = false;
    mocks.clear.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      cleared = true;
    });
    const atSignOut = vi.fn();
    client.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") atSignOut({ cleared, left: [...storedKeys("sb-"), ...storedKeys("rq:note-draft:")] });
    });
    await signOutOfWorkspace("user-1");
    expect(atSignOut).toHaveBeenCalledExactlyOnceWith({ cleared: true, left: [] });
    expect(mocks.clear).toHaveBeenCalledExactlyOnceWith("user-1");
  });

  it("tells the server without waiting for an answer", async () => {
    storeSession(now() + 3600);
    request.mockImplementation(never);
    await signOutOfWorkspace("user-1");
    await vi.waitFor(() => expect(calls()).toEqual(["logout?scope=local"]));
  });

  it("renews an expired session only to revoke it", async () => {
    storeSession(now() - 60);
    request.mockImplementation(async (url) => new Response(JSON.stringify(String(url).includes("/token") ? { access_token: "fresh" } : {})));
    await signOutOfWorkspace("user-1");
    await vi.waitFor(() => expect(calls()).toEqual(["token?grant_type=refresh_token", "logout?scope=local"]));
    expect(new Headers(request.mock.calls[1]![1]?.headers).get("Authorization")).toBe("Bearer fresh");
    expect(storedKeys("sb-")).toEqual([]);
  });

  it("leaves a real session behind the demo workspace alone", async () => {
    storeSession(now() + 3600);
    const signOut = vi.fn().mockResolvedValue({ error: null });
    mocks.client = { auth: { signOut } };
    await signOutOfWorkspace("demo");
    expect(signOut).toHaveBeenCalledOnce();
    expect(storedKeys("sb-")).toEqual([SESSION]);
  });

  it("removes every copy of this account's unsaved text and nobody else's", async () => {
    for (const user of ["user-1", "user-2"]) {
      writeNoteDraft(user, "note", draft);
      writeNoteDraft(user, "compose", draft);
      localStorage.setItem(`rq:unsaved-edit:${user}:key`, "{}");
      localStorage.setItem(`rq:idea-edit:${user}:idea`, "{}");
      localStorage.setItem(`researchquest-today-draft:${user}`, "Task");
      localStorage.setItem(`rq_learning_handoff_draft_${user}`, "{}");
    }
    await signOutOfWorkspace("user-1");
    expect(storedKeys("").filter((key) => key.includes("user-1"))).toEqual([]);
    expect(storedKeys("").filter((key) => key.includes("user-2"))).toHaveLength(6);
  });

  it("keeps text still open elsewhere from being written back until the account returns", async () => {
    await signOutOfWorkspace("user-1");
    const write = () => {
      writeNoteDraft("user-1", "note", draft);
      writeComposeDraft("user-1", { origin: "blank", title: "", body: "Text", baseTitle: "", baseBody: "" });
      return storedKeys("rq:note-draft:user-1").length;
    };
    expect(write()).toBe(0);
    setSignedOut("user-1", false);
    expect(write()).toBe(2);
  });

  it("still signs out when browser storage is unavailable or does not answer", async () => {
    storeSession(now() + 3600);
    vi.spyOn(localStorage, "key").mockImplementation(() => { throw new Error("blocked"); });
    mocks.clear.mockImplementation(never);
    await signOutOfWorkspace("user-1");
    vi.restoreAllMocks();
    expect(storedKeys("sb-")).toEqual([]);
  });
});
