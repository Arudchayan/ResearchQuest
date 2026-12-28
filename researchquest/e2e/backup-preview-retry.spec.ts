import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";
import { chooseAccount } from "./shell";

const backup = {
  metadata: { appName: "ResearchQuest", version: "1.0" },
  notes: [{ id: "fixture-note" }],
  papers: [{ id: "existing-paper", title: "Existing" }, { id: "new-paper", title: "New" }],
  ideas: [], tasks: [], topics: [],
};

for (const outcome of ["request error", "missing count", "numeric zero", "focus moves"] as const) {
  test(`keeps import preview safe when the paper lookup returns ${outcome}`, async ({ page, context }) => {
    await enableDemoMode(context);
    // Use the normal signed-out UI and route its exact conflict HEADs through
    // the real Supabase client at an intercepted, reserved .invalid origin.
    await context.route("**/src/lib/supabase.ts", async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, body: `${await response.text()}
        const live = createClient("https://missing-supabase-config.invalid", "missing-supabase-anon-key");
        void import("/src/lib/demoSupabase.ts").then(({ demoSupabase }) => {
          const demoFrom = demoSupabase.from.bind(demoSupabase);
          demoSupabase.from = (table) => {
            const query = demoFrom(table);
            const select = query.select.bind(query);
            query.select = (columns, options) =>
              ["notes", "papers"].includes(table) && columns === "id" && options?.head && options?.count === "exact"
                ? live.from(table).select(columns, options)
                : select(columns, options);
            return query;
          };
        });
      ` });
    });

    const requests: string[] = [];
    const unexpected: string[] = [];
    let recovered = false;
    let waitForRecovery: Promise<void> | undefined;
    let releaseRecovery: (() => void) | undefined;
    await context.route("https://missing-supabase-config.invalid/**", async route => {
      const request = route.request();
      const url = new URL(request.url());
      const table = url.pathname.split("/").at(-1)!;
      const cors = {
        "access-control-allow-origin": "*",
        "access-control-allow-methods": "HEAD, OPTIONS",
        "access-control-allow-headers": "*",
        "access-control-expose-headers": "Content-Range, Retry-After",
      };
      if (request.method() === "OPTIONS") {
        await route.fulfill({ status: 204, headers: cors });
        return;
      }
      if (request.method() !== "HEAD" || !["notes", "papers"].includes(table) || !url.searchParams.has("id")) {
        unexpected.push(`${request.method()} ${url.pathname}`);
        await route.abort();
        return;
      }
      requests.push(table);
      if (table === "papers" && recovered) await waitForRecovery;
      if (table === "papers" && !recovered && outcome !== "numeric zero") {
        await route.fulfill({ status: outcome === "request error" ? 503 : 200, headers: { ...cors, "retry-after": "0" } });
        return;
      }
      await route.fulfill({ status: 200, headers: { ...cors, "content-range": recovered && table === "papers" ? "0-0/1" : "*/0" } });
    });

    await gotoDemoView(page, "/");
    await chooseAccount(page, "Data and backup");
    const dialog = page.getByRole("dialog", { name: "Data Management" });
    await dialog.getByRole("tab", { name: "Import Data" }).click();
    const marked = outcome === "numeric zero";
    const uploaded = marked
      ? { ...backup, metadata: { ...backup.metadata, consistency: "unverified" } }
      : backup;
    await dialog.getByLabel("Select a ResearchQuest JSON backup").setInputFiles({
      name: "synthetic-backup.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(uploaded)),
    });

    await expect(dialog.getByRole("heading", { name: "synthetic-backup.json" })).toBeVisible();
    const warning = dialog.getByText("This backup may be incomplete. You can restore the records it contains.");
    if (marked) await expect(warning).toBeVisible();
    else await expect(warning).toHaveCount(0);
    const notes = dialog.getByRole("checkbox", { name: /Notes/ });
    const papers = dialog.getByRole("checkbox", { name: /Papers/ });
    const importAction = dialog.getByRole("button", { name: /^Import/ });
    const retry = dialog.getByRole("button", { name: "Retry Papers check" });
    await expect(notes).toBeChecked();
    await expect(papers).toBeChecked();

    if (outcome === "numeric zero") {
      await expect(dialog.getByText(/0 matching-ID records will be skipped/)).toBeVisible();
      await expect(importAction).toHaveText("Import 3 new records");
      await expect(importAction).toBeEnabled();
      await expect(retry).toHaveCount(0);
    } else {
      await expect(retry).toBeVisible();
      await expect(dialog.getByText(/matching-ID records will be skipped/)).toHaveCount(0);
      await expect(importAction).toHaveCount(0);
      await papers.uncheck();
      await expect(importAction).toHaveText("Import 1 new record");
      await papers.check();
      await expect(importAction).toHaveCount(0);
      await notes.uncheck();

      if (outcome === "missing count") {
        await retry.focus();
        await retry.press("Enter");
        await expect(retry).toBeFocused();
        await expect(retry).not.toHaveAttribute("aria-disabled", "true");
      }
      recovered = true;
      if (outcome === "focus moves") {
        waitForRecovery = new Promise(resolve => { releaseRecovery = resolve; });
      }
      await retry.focus();
      await retry.press("Enter");
      if (outcome === "focus moves") {
        try {
          await expect(dialog.getByText("Checking the backup for matching records…")).toBeVisible();
          await expect(retry).toBeFocused();
          await page.keyboard.press("Shift+Tab");
          await expect(papers).toBeFocused();
        } finally {
          releaseRecovery?.();
        }
      }
      await expect(dialog.getByRole("heading", { name: "synthetic-backup.json" })).toBeVisible();
      await expect(notes).not.toBeChecked();
      await expect(papers).toBeChecked();
      await expect(dialog.getByText(/1 matching-ID record will be skipped/)).toBeVisible();
      await expect(importAction).toHaveText("Import 1 new record");
      await expect(importAction).toBeEnabled();
      await expect(outcome === "focus moves" ? papers : importAction).toBeFocused();
    }
    expect(requests.filter(table => table === "notes")).toHaveLength(1);
    // The real client makes three automatic retries on a 503 before the UI can retry.
    const expectedPaperRequests = { "request error": 5, "missing count": 3, "numeric zero": 1, "focus moves": 2 };
    expect(requests.filter(table => table === "papers")).toHaveLength(expectedPaperRequests[outcome]);
    expect(unexpected).toEqual([]);
  });
}
