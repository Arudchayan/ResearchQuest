import { expect, test } from "@playwright/test";
import { DEMO_USER_ID } from "../src/lib/demo";
import { buildDemoTables } from "../src/lib/demoData";
import { accountButton, chooseAccount } from "./shell";

test("opening the profile grants earned badges on the server and announces them politely (mock transport)", async ({ context, page }) => {
  const owner = "00000000-0000-4000-8000-000000001569";
  const user = { id: owner, aud: "authenticated", role: "authenticated",
    email: "badge-fixture@example.test", app_metadata: { provider: "email" }, user_metadata: {} };
  const token = "eyJhbGciOiJub25lIn0." + Buffer.from(JSON.stringify({
    sub: owner, exp: Math.floor(Date.now() / 1000) + 3600,
  })).toString("base64url") + ".";
  const tables = buildDemoTables();
  const ownerRows = (name: string) => (tables[name] ?? []).map(row => ({
    ...row, ...(row.user_id === DEMO_USER_ID ? { user_id: owner } : {}), ...(name === "user_profiles" ? { id: owner } : {}),
  }));
  const recorded: Record<string, unknown>[] = [];
  const grants: string[] = [];
  const writes: string[] = [];
  await context.route("**/*", async (route) => {
    const req = route.request(), url = new URL(req.url());
    if (url.hostname === "127.0.0.1") return route.continue();
    if (url.hostname !== "example.supabase.co") return route.abort();
    if (url.pathname === "/auth/v1/token") return route.fulfill({ json: {
      access_token: token, refresh_token: "synthetic", token_type: "bearer", expires_in: 3600, user,
    } });
    if (url.pathname === "/auth/v1/user") return route.fulfill({ json: user });
    if (url.pathname === "/rest/v1/rpc/grant_achievements") {
      expect(req.headers().authorization).toBe(`Bearer ${token}`);
      expect(req.postDataJSON() ?? {}).toEqual({});
      grants.push(url.pathname);
      if (recorded.length) return route.fulfill({ json: [] });
      recorded.push({ user_id: owner, achievement_type: "first_note", earned_at: "2026-12-19T10:00:00Z", xp_awarded: 20 });
      return route.fulfill({ json: [
        { badge_type: "first_note", badge_title: "First Note", badge_xp: 20, total_xp: 1270, current_level: 3 },
      ] });
    }
    if (!["GET", "HEAD"].includes(req.method())) {
      writes.push(`${req.method()} ${url.pathname}`);
      return route.fulfill({ status: 500, json: { message: "Unexpected write" } });
    }
    const name = url.pathname.split("/").at(-1) ?? "";
    const rows = req.method() === "HEAD" ? [] : name === "research_achievements" ? recorded : ownerRows(name);
    return route.fulfill({
      headers: { "access-control-expose-headers": "content-range", "content-range": rows.length ? `0-${rows.length - 1}/${rows.length}` : "*/0" },
      json: req.headers().accept?.includes("vnd.pgrst.object") ? rows[0] ?? null : rows,
    });
  });

  await context.addInitScript(() => {
    const seen = new Set<Element>();
    new MutationObserver(() => {
      for (const el of document.querySelectorAll("[data-sonner-toast]")) {
        if (el.textContent?.includes("Badge unlocked")) seen.add(el);
      }
      (window as unknown as { badgeToasts: number }).badgeToasts = seen.size;
    }).observe(document, { childList: true, subtree: true, characterData: true });
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page.getByLabel(/^Email$/).fill(user.email);
  await page.getByLabel(/^Password$/).fill("Synthetic-only-1!");
  // The seeded active quest makes login read-only after quest readiness
  // settles. Wait for that read, not for an unrelated bootstrap insert.
  expect(ownerRows("topic_quests")).toContainEqual(expect.objectContaining({ user_id: owner, status: "active" }));
  const questRead = page.waitForResponse((response) =>
    response.request().method() === "GET" && response.ok() && new URL(response.url()).pathname === "/rest/v1/topic_quests",
  );
  await page.getByRole("button", { name: /^Sign In$/i }).click();
  await questRead;
  expect(writes).toEqual([]);
  await expect(accountButton(page)).toBeVisible();
  expect(grants).toEqual([]);
  await chooseAccount(page, "Profile");

  const toast = page.locator("[data-sonner-toast]").filter({ hasText: "Badge unlocked: First Note" });
  await expect(toast).toBeVisible();
  await expect(toast).toContainText("+20 XP");
  // Announced through Sonner's always-mounted polite live region.
  const region = page.locator('section[aria-live="polite"]').filter({ has: toast });
  await expect(region).toHaveCount(1);
  await expect(region).toHaveAttribute("aria-relevant", "additions text");
  // Reduced motion: the toast gets no perceptible transition (the global
  // reduced-motion rule clamps it to 0.01ms) and no animation.
  expect(await toast.evaluate((el) => {
    const style = getComputedStyle(el);
    return [style.transitionDuration.split(",").every((d) => parseFloat(d) <= 0.00001), style.animationName];
  })).toEqual([true, "none"]);

  const profile = page.getByRole("dialog", { name: "Researcher profile", exact: true });
  await expect(profile.getByText("1,270 XP")).toBeVisible();
  await profile.getByRole("tab", { name: "Achievements", exact: true }).click();
  const badges = profile.getByRole("region", { name: "Achievements", exact: true });
  await expect(badges.getByRole("article", { name: "First Note - Unlocked" })).toContainText("20 XP awarded");
  const locked = badges.getByRole("article", { name: "Deep Focus - Locked" });
  await expect(locked).toContainText("To unlock: Finish a focus session of 25 minutes or more");
  await expect(badges.getByText(/^\(1 \/ \d+ unlocked\)$/)).toBeVisible();
  expect(grants).toHaveLength(1);

  await page.keyboard.press("Escape");
  await chooseAccount(page, "Profile");
  await expect(profile).toBeVisible();
  await expect.poll(() => grants.length).toBe(2);
  await expect(profile.getByRole("tab", { name: "Overview", exact: true })).toHaveAttribute("aria-selected", "true");
  expect(await page.evaluate(() => (window as unknown as { badgeToasts: number }).badgeToasts)).toBe(1);
  expect(writes).toEqual([]);
});
