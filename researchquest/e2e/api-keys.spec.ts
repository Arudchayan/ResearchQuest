import { expect, test } from "@playwright/test";
import { DEMO_USER_ID } from "../src/lib/demo";
import { buildDemoTables } from "../src/lib/demoData";
import { accountButton, chooseAccount } from "./shell";

test("signed-in Settings creates, forgets, and revokes an API key", async ({ context, page }) => {
  const id = "00000000-0000-4000-8000-000000001572";
  const user = { id, email: "synthetic@example.test", aud: "authenticated", role: "authenticated",
    app_metadata: { provider: "email" }, user_metadata: {}, created_at: "2026-12-10T12:00:00Z" };
  const token = "eyJhbGciOiJub25lIn0." + Buffer.from(JSON.stringify({
    sub: id, exp: Math.floor(Date.now() / 1000) + 3600,
  })).toString("base64url") + ".";
  const key = "rq_" + "b".repeat(64);
  const keyId = "00000000-0000-4000-8000-000000001573";
  const tables = buildDemoTables();
  let created = 0;
  let revoked = 0;
  let captured: { name?: string; scopes?: string[]; expires_at?: string } = {};
  let authHeader = "";
  await context.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.hostname === "127.0.0.1") return route.continue();
    if (url.hostname !== "example.supabase.co") return route.abort();
    if (url.pathname === "/auth/v1/token" && req.method() === "POST") {
      return route.fulfill({ json: { access_token: token, refresh_token: "synthetic", token_type: "bearer", expires_in: 3600, user } });
    }
    if (url.pathname === "/auth/v1/user") return route.fulfill({ json: user });
    const metadata = () => ({
      id: keyId, name: captured.name, key_prefix: key.slice(0, 11), scopes: captured.scopes,
      expires_at: captured.expires_at, created_at: new Date().toISOString(), last_used_at: null,
      revoked_at: revoked ? new Date().toISOString() : null,
    });
    if (url.pathname === "/functions/v1/api/v1/keys") {
      authHeader = req.headers().authorization ?? "";
      if (req.method() === "POST") {
        captured = req.postDataJSON();
        created += 1;
        return route.fulfill({ status: 201, headers: { "cache-control": "no-store" }, json: { key, api_key: metadata() } });
      }
      if (req.method() === "GET") return route.fulfill({ json: { data: created ? [metadata()] : [] } });
    }
    if (url.pathname === `/functions/v1/api/v1/keys/${keyId}` && req.method() === "DELETE") {
      revoked += 1;
      return route.fulfill({ status: 204 });
    }
    if (!["GET", "HEAD"].includes(req.method())) return route.fulfill({ status: 500, json: { message: "Unexpected synthetic write" } });
    const name = url.pathname.split("/").at(-1) ?? "";
    const rows = (tables[name] ?? []).map((row) => ({
      ...row, ...(row.user_id === DEMO_USER_ID ? { user_id: id } : {}),
      ...(name === "user_profiles" ? { id } : {}),
    }));
    return route.fulfill({
      headers: { "access-control-expose-headers": "content-range", "content-range": rows.length ? `0-${rows.length - 1}/${rows.length}` : "*/0" },
      json: req.headers().accept?.includes("vnd.pgrst.object") ? (rows[0] ?? null) : rows,
    });
  });
  await page.goto("/");
  await page.getByLabel(/^Email$/).fill(user.email);
  await page.getByLabel(/^Password$/).fill("Synthetic-only-1!");
  await page.getByRole("button", { name: /^Sign In$/i }).click();
  const item = page.getByRole("menuitem", { name: "API access" });
  if (process.env.VITE_ENABLE_API_KEY_SETTINGS === "false") {
    await accountButton(page).click();
    await expect(page.getByRole("menuitem", { name: "Data and backup" })).toBeVisible();
    await expect(item).toHaveCount(0);
    expect(authHeader).toBe("");
    expect(created).toBe(0);
    return;
  }
  const dialog = page.getByRole("dialog", { name: "API access" });
  await chooseAccount(page, "API access", { keyboard: true });
  await expect(dialog.getByText("No API keys yet.")).toBeVisible();
  await dialog.getByLabel("Key name").fill("Notebook integration");
  await dialog.getByRole("checkbox", { name: "notes:read", exact: true }).check();
  await dialog.getByRole("combobox", { name: "Expires after" }).selectOption("30");
  await dialog.getByRole("button", { name: "Create key" }).click();
  await expect(dialog.getByText(key, { exact: true })).toBeVisible();
  expect(authHeader).toBe(`Bearer ${token}`);
  expect(captured).toMatchObject({ name: "Notebook integration", scopes: ["notes:read"] });
  expect(Math.round((Date.parse(captured.expires_at!) - Date.now()) / 86_400_000)).toBe(30);

  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(accountButton(page)).toBeFocused();
  await page.reload();
  await chooseAccount(page, "API access");
  await expect(dialog.getByRole("heading", { name: /Notebook integration/ })).toBeVisible();
  await expect(dialog.getByText(key, { exact: true })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Revoke Notebook integration" }).click();
  expect(revoked).toBe(0);
  await dialog.getByRole("button", { name: "Confirm revoke" }).click();
  await expect(dialog.getByRole("button", { name: "Revoke Notebook integration" })).toHaveCount(0);
  expect(created).toBe(1);
  expect(revoked).toBe(1);
});
