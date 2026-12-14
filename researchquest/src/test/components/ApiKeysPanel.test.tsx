import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiAccessDialog } from "../../components/settings/ApiKeysPanel";
import { apiKeyScopes } from "../../components/settings/apiKeyClient";
import { readFileSync } from "node:fs";
import path from "node:path";

const edgeScopes = readFileSync(path.resolve(process.cwd(), "../supabase/functions/api/_shared/http.ts"), "utf8");

const { invoke, getSession } = vi.hoisted(() => ({ invoke: vi.fn(), getSession: vi.fn() }));
vi.mock("../../lib/supabase", () => ({
  isDemoMode: false,
  supabase: { auth: { getSession }, functions: { invoke } },
}));

const key = "rq_" + "a".repeat(64);
const row = {
  id: "1", name: "Research notebook", key_prefix: key.slice(0, 11),
  scopes: ["notes:read"], created_at: "2026-12-13T00:00:00Z",
  revoked_at: null, last_used_at: null, expires_at: "2099-01-01T00:00:00Z",
};
const open = (owner = "owner") => render(<ApiAccessDialog owner={owner} onClose={() => {}} />);
async function fillAndSubmit() {
  const user = userEvent.setup();
  await user.type(await screen.findByLabelText("Key name"), "Research notebook");
  await user.click(screen.getByRole("checkbox", { name: "notes:read", exact: true }));
  await user.click(screen.getByRole("button", { name: "Create key" }));
  return user;
}

describe("API access", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    invoke.mockReset().mockResolvedValue({ data: { data: [] }, error: null });
    getSession.mockReset().mockResolvedValue({ data: { session: { user: { id: "owner" }, access_token: "session-only" } }, error: null });
  });

  it("offers exactly the gateway scopes without granting any by default", async () => {
    const scopes = [...(edgeScopes.split("export const ALL_SCOPES = [")[1]?.split("] as const")[0] ?? "").matchAll(/"([^"]+)"/g)].map((match) => match[1]);
    expect(apiKeyScopes).toEqual(scopes);
    open();
    await screen.findByText("No API keys yet.");
    expect(screen.getAllByRole("checkbox").every((box) => !(box as HTMLInputElement).checked)).toBe(true);
    expect(screen.getByRole("button", { name: "Create key" })).toBeDisabled();
    expect(screen.getByRole("combobox", { name: "Expires after" })).toHaveValue("90");
  });

  it("creates with only selected permissions, copies once, and cannot reload the secret", async () => {
    invoke.mockResolvedValueOnce({ data: { data: [] }, error: null })
      .mockResolvedValueOnce({ data: { key, api_key: row }, error: null })
      .mockResolvedValueOnce({ data: { data: [{ ...row, key }] }, error: null });
    const first = open();
    const user = await fillAndSubmit();
    expect(await screen.findByText(key)).toBeVisible();
    expect(screen.getByRole("heading", { name: "Copy your new API key" })).toHaveFocus();
    const [path, options] = invoke.mock.calls[1];
    expect(path).toBe("api/v1/keys");
    expect(options).toMatchObject({ method: "POST", headers: { Authorization: "Bearer session-only" }, body: { name: row.name, scopes: row.scopes } });
    expect(Math.round((Date.parse(options.body.expires_at) - Date.now()) / 86_400_000)).toBe(90);
    const writeText = vi.spyOn(navigator.clipboard, "writeText");
    await user.click(screen.getByRole("button", { name: "Copy key" }));
    expect(writeText).toHaveBeenCalledWith(key);
    expect(JSON.stringify(localStorage)).not.toContain(key);
    expect(JSON.stringify(sessionStorage)).not.toContain(key);
    first.unmount();
    open();
    await screen.findByRole("heading", { name: /Research notebook/ });
    expect(screen.queryByText(key)).not.toBeInTheDocument();
  });

  it("does not show a pending secret after the dialog is closed", async () => {
    let finish!: (value: unknown) => void;
    invoke.mockResolvedValueOnce({ data: { data: [] }, error: null })
      .mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const first = open();
    await fillAndSubmit();
    const signal = invoke.mock.calls[1][1].signal as AbortSignal;
    first.unmount();
    expect(signal.aborted).toBe(true);
    finish({ data: { key, api_key: row }, error: null });
    open();
    await screen.findByText("No API keys yet.");
    expect(screen.queryByText(key)).not.toBeInTheDocument();
  });

  it("requires confirmation before revoking and immediately marks the row revoked", async () => {
    invoke.mockResolvedValueOnce({ data: { data: [row] }, error: null }).mockResolvedValueOnce({ data: null, error: null });
    open();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Revoke Research notebook" }));
    expect(invoke).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("button", { name: "Confirm revoke" }));
    expect(invoke).toHaveBeenLastCalledWith("api/v1/keys/1", expect.objectContaining({ method: "DELETE" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Revoke Research notebook" })).not.toBeInTheDocument());
  });

  it("does not fetch if the current session belongs to a different owner", async () => {
    open("other");
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn’t load API keys");
    expect(invoke).not.toHaveBeenCalled();
  });

  it("handles the cap without displaying raw response details", async () => {
    invoke.mockResolvedValueOnce({ data: { data: [] }, error: null })
      .mockResolvedValueOnce({ data: null, error: new Error(key), response: { status: 409 } });
    open();
    await fillAndSubmit();
    expect(await screen.findByRole("alert")).toHaveTextContent("10 active keys");
    expect(screen.queryByText(key)).not.toBeInTheDocument();
  });
});
