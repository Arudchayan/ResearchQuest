import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

const filler = Array.from({ length: 25 }, (_, i) => `Filler paragraph ${i + 1}.`).join("\n\n");

async function importNote(page: Page, name: string, body: string): Promise<string> {
  await gotoDemoView(page, "/notes");
  await page.getByTestId("markdown-import-input").setInputFiles({ name: `${name}.md`, mimeType: "text/markdown", buffer: Buffer.from(body, "utf-8") });
  await page.getByRole("button", { name: "Create note", exact: true }).click();
  await page.waitForURL((url) => /^\/notes\/[^/]+$/.test(url.pathname));
  await expect(page.getByRole("textbox", { name: "Note editor" })).toBeVisible();
  return new URL(page.url()).pathname;
}

/** Opens the outline and picks its last heading, waiting for the menu to take focus. */
async function jumpToLastHeading(page: Page) {
  await press(page, "Outline");
  await expect(page.getByRole("menuitem").first()).toBeFocused();
  await page.keyboard.press("End");
  await expect(page.getByRole("menuitem").last()).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menu")).toHaveCount(0);
}

async function press(page: Page, name: string | RegExp, key = "Enter", role: Parameters<Page["getByRole"]>[0] = "button") {
  await page.getByRole(role, { name }).focus();
  await page.keyboard.press(key);
}

/** The stored Markdown, read through the editor's own export. */
async function body(page: Page): Promise<string> {
  await page.getByRole("button", { name: "Copy Markdown" }).click();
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
  await press(page, "Outline");
  await expect(page.getByRole("menuitem")).toHaveText(["Study", "Method", "Results"]);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await jumpToLastHeading(page);
  await expect(page.getByRole("textbox", { name: "Note editor" })).toBeFocused();
  await expect(page.locator(".cm-line", { hasText: "## Results" })).toBeInViewport();
  expect(await body(page)).toBe(source);

  // Preview only: focus lands on the heading itself.
  await press(page, "Preview", "Enter", "radio");
  await press(page, "Outline");
  await expect(page.getByRole("menuitem").first()).toBeFocused();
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

  await press(page, "Open context panel");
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
  await expect(page.getByText("Linked papers (1)")).toBeVisible();
  await page.waitForTimeout(1500);
  const cited = await body(page);
  await page.goto(path);
  await page.getByText("Linked papers (1)").focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: /^Remove link to/ }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Linked papers (0)")).toBeFocused();
  expect(await body(page)).toBe(cited);
  await page.reload();
  await expect(page.getByRole("textbox", { name: "Note editor" })).toBeVisible();
  await expect(page.getByText(/^Linked papers/)).toHaveCount(0);
});

test("two selected notes export alone while current results stay the default", async ({ page }) => {
  await gotoDemoView(page, "/notes");
  const boxes = page.getByRole("checkbox", { name: / for export$/ });
  await boxes.nth(0).focus();
  await page.keyboard.press("Space");
  await boxes.nth(1).focus();
  await page.keyboard.press("Space");
  await page.getByText("2 notes selected for export").press("Enter");
  await expect(page.getByRole("list", { name: "Selected notes" }).getByRole("listitem")).toHaveCount(2);

  const exported = async (selected: boolean) => {
    await press(page, "Export notes");
    if (selected) await page.getByRole("menuitemradio", { name: "Selected: 2 notes" }).press("Enter");
    const download = page.waitForEvent("download");
    await page.getByRole("menuitem", { name: "JSON (.json)" }).press("Enter");
    return (JSON.parse(await readFile(await (await download).path(), "utf-8")) as { id: string }[]).length;
  };
  expect(await exported(true)).toBe(2);
  expect(await exported(false)).toBeGreaterThan(2);
});
