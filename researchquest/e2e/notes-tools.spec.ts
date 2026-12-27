import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";
import { chooseMore, noteMenu } from "./inspector";

const filler = Array.from({ length: 25 }, (_, i) => `Filler paragraph ${i + 1}.`).join("\n\n");

async function importNote(page: Page, name: string, body: string): Promise<string> {
  await gotoDemoView(page, "/notes");
  await page.getByTestId("markdown-import-input").setInputFiles({ name: `${name}.md`, mimeType: "text/markdown", buffer: Buffer.from(body, "utf-8") });
  await page.getByRole("button", { name: "Create note", exact: true }).click();
  await page.waitForURL((url) => /^\/notes\/[^/]+$/.test(url.pathname));
  await page.getByRole("radio", { name: "Split" }).click();
  await expect(page.getByRole("textbox", { name: "Note editor" })).toBeVisible();
  return new URL(page.url()).pathname;
}

/** Opens the outline by keyboard: More, then its submenu. */
async function openOutline(page: Page) {
  await page.getByRole("region", { name: "Note", exact: true }).getByRole("button", { name: "More", exact: true }).press("Enter");
  await page.getByRole("menuitem", { name: "Outline" }).press("ArrowRight");
}

async function jumpToLastHeading(page: Page) {
  await openOutline(page);
  const headings = page.getByRole("menu").last().getByRole("menuitem");
  await expect(headings.first()).toBeFocused();
  await page.keyboard.press("End");
  await expect(headings.last()).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menu")).toHaveCount(0);
}

async function press(page: Page, name: string | RegExp, key = "Enter", role: Parameters<Page["getByRole"]>[0] = "button") {
  await page.getByRole(role, { name }).focus();
  await page.keyboard.press(key);
}

/** The stored Markdown, read through the editor's own export. */
async function body(page: Page): Promise<string> {
  await noteMenu(page, "Copy or export", "Copy Markdown");
  return page.evaluate(() => navigator.clipboard.readText());
}

test.beforeEach(async ({ context }) => {
  await enableDemoMode(context);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
});

test("a ticked preview task edits one marker, undoes in the editor and is saved", async ({ page }) => {
  const source = "# Release review\n\n## First pass\n\n- [ ] Review draft\n\n## Second pass\n\n- [ ] Review draft\n- [ ] Publish note\n\n```markdown\n- [ ] Review draft\n```\n";
  await importNote(page, "tasks", source);
  const boxes = page.getByRole("checkbox", { name: "Review draft" });
  await expect(boxes).toHaveCount(2);
  await boxes.nth(1).focus();
  await page.keyboard.press("Space");
  await expect(boxes.nth(1)).toBeChecked();
  await expect(boxes.nth(1)).toBeFocused();
  const ticked = source.replace("## Second pass\n\n- [ ]", "## Second pass\n\n- [x]");
  expect(await body(page)).toBe(ticked);

  await page.getByRole("textbox", { name: "Note editor" }).focus();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(boxes.nth(1)).not.toBeChecked();
  expect(await body(page)).toBe(source);

  await boxes.nth(1).focus();
  await page.keyboard.press("Space");
  await expect(page.getByRole("button", { name: /^Saved/ }).or(page.getByText("Saved", { exact: true })).first()).toBeVisible();
  await page.waitForTimeout(1500);
  await page.reload();
  await expect(boxes.nth(1)).toBeChecked();
  expect(await body(page)).toBe(ticked);
});

test("the outline lists true headings and jumps without editing, by keyboard", async ({ page }) => {
  const source = `# Study\n\n## Method\n\n${filler}\n\n\`\`\`\n## Fake heading\n\`\`\`\n\n## Results\n\nThe results.\n\n${filler}\n`;
  await importNote(page, "outline", source);
  await openOutline(page);
  await expect(page.getByRole("menu").last().getByRole("menuitem")).toHaveText(["Study", "Method", "Results"]);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await jumpToLastHeading(page);
  await expect(page.getByRole("textbox", { name: "Note editor" })).toBeFocused();
  await expect(page.locator(".cm-line", { hasText: "## Results" })).toBeInViewport();
  expect(await body(page)).toBe(source);

  // Preview only: focus lands on the heading itself.
  await press(page, "Preview", "Enter", "radio");
  await openOutline(page);
  await expect(page.getByRole("menu").last().getByRole("menuitem").first()).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#user-content-study")).toBeFocused();
  await jumpToLastHeading(page);
  await expect(page.locator("#user-content-results")).toBeInViewport();
});

test("a note link picked by title opens the target, and its backlink opens the citing passage", async ({ page }) => {
  const target = await importNote(page, "Sampling plan", "# Sampling plan\n\nTarget body.\n");
  const source = await importNote(page, "Review", `# Review\n\n${filler}\n\n## Two\n\nWe follow this: \n\n${filler}\n`);
  const editor = page.getByRole("textbox", { name: "Note editor" });
  await jumpToLastHeading(page);
  await expect(editor).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("End");
  await page.keyboard.press("ControlOrMeta+Shift+K");
  // The dialog opens on the URL field; one Shift+Tab reaches the note search.
  await expect(page.getByRole("textbox", { name: "URL" })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(page.getByRole("searchbox", { name: "Find a note" })).toBeFocused();
  await page.keyboard.type("Sampling pl");
  await page.keyboard.press("Enter");
  // The shortcut opens the dialog; the line under the cursor is left alone.
  await expect(page.getByRole("status").filter({ hasText: "Links to" })).toContainText("Sampling plan");
  await expect(page.getByRole("button", { name: "Insert link", exact: true })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(editor).toContainText(`[Sampling plan](${target})`);
  await page.waitForTimeout(1500);

  await page.getByRole("link", { name: "Sampling plan", exact: true }).focus();
  await page.keyboard.press("Enter");
  await page.waitForURL((url) => url.pathname === target);

  // Renaming the target and reloading the source leaves the link working.
  const title = page.getByRole("textbox", { name: "Note title" });
  await title.fill("Sampling protocol");
  await page.waitForTimeout(1500);
  await page.goto(source);
  await page.getByRole("link", { name: "Sampling plan", exact: true }).focus();
  await page.keyboard.press("Enter");
  await page.waitForURL((url) => url.pathname === target);
  await expect(title).toHaveValue("Sampling protocol");

  await page.keyboard.press("ControlOrMeta+.");
  const passage = page.getByRole("link", { name: /^Open passage in Review: We follow this/ });
  await passage.focus();
  await page.keyboard.press("Enter");
  await page.waitForURL((url) => url.pathname === source && /^#L\d+$/.test(url.hash));
  await expect(page.locator(".cm-line", { hasText: "We follow this" })).toBeInViewport();
  await expect(editor).toBeFocused();
});

test("a cited paper is listed after reload and unlinked without touching the text", async ({ page }) => {
  const path = await importNote(page, "cites", "# Cites\n\nClaim.\n");
  await page.getByRole("textbox", { name: "Note editor" }).focus();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.press("ControlOrMeta+Shift+R");
  await expect(page.getByRole("option").first()).toBeVisible();
  await page.keyboard.press("Enter");
  const linked = page.getByRole("list", { name: "Linked papers" });
  await page.locator("summary").filter({ hasText: "Details" }).click();
  await expect(linked.getByRole("listitem")).toHaveCount(1);
  await page.waitForTimeout(1500);
  const cited = await body(page);
  await page.goto(path);
  await page.locator("summary").filter({ hasText: "Details" }).press("Enter");
  await page.getByRole("button", { name: /^Remove link to/ }).press("Enter");
  await expect(linked.getByRole("listitem")).toHaveCount(0);
  expect(await body(page)).toBe(cited);
  await page.reload();
  await expect(page.getByRole("textbox", { name: "Note editor" })).toBeVisible();
  await page.locator("summary").filter({ hasText: "Details" }).click();
  await expect(linked).toHaveCount(0);
});

test("picked notes export alone while the view's export takes what is shown", async ({ page }) => {
  await gotoDemoView(page, "/notes");
  const exported = async (open: () => Promise<void>) => {
    const download = page.waitForEvent("download");
    await open();
    return (JSON.parse(await readFile(await (await download).path(), "utf-8")) as { id: string }[]).length;
  };
  expect(await exported(() => chooseMore(page, "Export", "JSON"))).toBeGreaterThan(2);

  await chooseMore(page, "Select notes");
  const boxes = page.getByRole("checkbox", { name: /^Select note: / });
  await boxes.nth(0).press("Space");
  await boxes.nth(1).press("Space");
  expect(await exported(async () => {
    await page.getByRole("button", { name: "Export selected" }).press("Enter");
    await page.getByRole("menuitem", { name: "JSON" }).press("Enter");
  })).toBe(2);
});
