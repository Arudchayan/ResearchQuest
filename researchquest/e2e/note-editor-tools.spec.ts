import { expect, test, type Page } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";
import { noteMenu, writeNote } from "./inspector";

const SNIPPET = "def square(n):\n    return n * n\nprint(square(3))";

async function openNote(page: Page) {
  await gotoDemoView(page, "/notes/note-0006");
  await expect(page.getByRole("textbox", { name: "Note title" })).toHaveValue("Weekly reflection");
  return page.getByRole("textbox", { name: "Note editor" });
}

const layout = (page: Page, name: "Edit" | "Split" | "Preview") => page.getByRole("radio", { name });
const preview = (page: Page) => page.locator(".prose");

test.beforeEach(async ({ context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await enableDemoMode(context);
});

test("find and replace opens from the toolbar and returns focus to the editor", async ({ page }) => {
  const editor = await openNote(page);
  await writeNote(editor, "alpha one\nalpha two\nalpha three");
  await layout(page, "Preview").click();

  await noteMenu(page, "Find and replace");
  const find = page.getByRole("textbox", { name: "Find" });
  await expect(find).toBeFocused();
  await find.pressSequentially("alpha");
  // Still open after the preview has caught up and re-rendered the editor.
  await expect(preview(page)).toContainText("alpha three");
  await find.press("Enter");
  await page.getByRole("textbox", { name: "Replace" }).pressSequentially("omega");
  await page.getByRole("button", { name: "replace", exact: true }).click();
  await expect(editor).toContainText("omega one");
  await expect(editor.locator(".cm-line").filter({ hasText: "alpha" })).toHaveCount(2);

  await page.getByRole("button", { name: "close", exact: true }).click();
  await expect(editor).toBeFocused();
  await editor.press("Control+f");
  await expect(find).toBeFocused();
  await find.press("Escape");
  await expect(editor).toBeFocused();
});

for (const mode of ["Edit", "Split"] as const) {
  test(`rich-text copy right after typing has the current text in ${mode} mode`, async ({ page }) => {
    const editor = await openNote(page);
    await layout(page, mode).click();
    await writeNote(editor, "Fresh **bold** ünï 研究 🧪");
    await noteMenu(page, "Copy or export", "Copy rich text");
    await expect(page.getByText("Rich text copied to clipboard")).toBeVisible();

    const copied = await page.evaluate(async () => {
      const [item] = await navigator.clipboard.read();
      const read = async (type: string) => (await item?.getType(type))?.text();
      return { html: await read("text/html"), text: await read("text/plain") };
    });
    expect(copied.text).toBe("Fresh bold ünï 研究 🧪");
    expect(copied.html).toContain("<strong>bold</strong> ünï 研究 🧪");
  });
}

test("print uses the text typed before the preview caught up", async ({ context, page }) => {
  await context.addInitScript(() => {
    const open = window.open.bind(window);
    window.open = (...args) => {
      const popup = open(...args);
      if (popup) {
        popup.print = () => {
          Object.assign(window, { printed: { title: popup.document.title, body: popup.document.body.innerHTML } });
        };
      }
      return popup;
    };
  });
  const editor = await openNote(page);
  await layout(page, "Edit").click();
  await writeNote(editor, "Printed now: 1 < 2 & **done**\n\n```\ncode\n```");
  await noteMenu(page, "Copy or export", "Print note");

  const printed = () => page.evaluate(() => (window as unknown as { printed?: { title: string; body: string } }).printed);
  await expect.poll(printed).toBeTruthy();
  expect((await printed())?.title).toBe("Weekly reflection");
  expect((await printed())?.body).toContain("Printed now: 1 &lt; 2 &amp; <strong>done</strong>");
  expect((await printed())?.body).not.toMatch(/<button|<script/);
});

test("a citation follows the selected sentence unless replacement is chosen", async ({ page }) => {
  const editor = await openNote(page);
  const insert = async (replace: boolean) => {
    await writeNote(editor, "Keep this full sentence.");
    await editor.press("Control+a");
    await page.getByRole("button", { name: "Cite", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Insert Citation" });
    if (replace) await dialog.getByRole("button", { name: "Replace selected text" }).click();
    await dialog.getByRole("option").first().click();
  };
  const sentence = editor.locator(".cm-line").first();

  await insert(false);
  await expect(sentence).toHaveText(/^Keep this full sentence\. \[\(.+\)\]\(.+\)$/);
  await insert(true);
  await expect(sentence).toHaveText(/^\[\(.+\)\]\(.+\)$/);
});

test("the link dialog keeps brackets and parentheses intact", async ({ page }) => {
  const editor = await openNote(page);
  await writeNote(editor, "");
  await layout(page, "Split").click();
  await noteMenu(page, "Insert link");
  const dialog = page.getByRole("dialog");
  const title = "Set [notation] (draft) \\ *v2*";
  await dialog.getByLabel(/text/i).fill(title);
  await dialog.getByLabel(/url/i).fill("https://en.wikipedia.org/wiki/Set_(mathematics)");
  await dialog.getByRole("button", { name: /insert/i }).click();

  const link = preview(page).getByRole("link");
  await expect(link).toHaveCount(1);
  await expect(link).toHaveText(title);
  await expect(link).toHaveAttribute("href", "https://en.wikipedia.org/wiki/Set_(mathematics)");
});

test("a selected snippet becomes a highlighted block that copies exactly", async ({ page }) => {
  const editor = await openNote(page);
  await layout(page, "Split").click();
  await writeNote(editor, SNIPPET);
  await editor.press("Control+a");
  await noteMenu(page, "Insert code block", "Python");

  await expect(editor).toBeFocused();
  await expect(editor.locator(".cm-line").first()).toHaveText("```python");
  const keyword = preview(page).locator("pre .hljs-keyword").first();
  await expect(keyword).toHaveText("def");
  await expect(keyword).toHaveCSS("color", "rgb(14, 85, 102)");

  await preview(page).getByRole("button", { name: "Copy code" }).click();
  await expect(page.getByText("Code copied to clipboard")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(SNIPPET);
});

test("the More menu on a phone reaches code blocks and find", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const editor = await openNote(page);
  await writeNote(editor, "x = 1");
  await editor.press("Control+a");

  await noteMenu(page, "Insert code block", "Python");
  await expect(editor).toBeFocused();
  await expect(editor.locator(".cm-line").first()).toHaveText("```python");

  await noteMenu(page, "Find and replace");
  await expect(page.getByRole("textbox", { name: "Find" })).toBeFocused();
});

test("dialogs opened from the More menu on a phone keep the focus", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openNote(page);

  await noteMenu(page, "Insert link");
  await expect(page.getByLabel("URL")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await noteMenu(page, "Insert citation");
  const picker = page.getByRole("dialog", { name: "Insert Citation" });
  await expect(picker.getByRole("combobox")).toBeFocused();
  await expect(picker).toBeInViewport();
});
