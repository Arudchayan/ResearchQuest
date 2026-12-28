import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";
import { noteMenu, writeNote } from "./inspector";

const lines = [
  "# Introduction", "", "Early text. [Second methods](#user-content-methods-1) [Bare second](#methods-1) [Missing section](#missing) [Sentinel](#).", "", "## **Methods**", "", "- [ ] Private task", "", "```md", "# Fake heading", "```", "",
  ...Array.from({ length: 35 }, (_, index) => `Paragraph ${index + 1}: synthetic research reading fixture.\n`),
  "## Methods", "", "Last paragraph.", "", "[Bad link](javascript:alert(1))",
];
const markdown = lines.join("\n");
const targetLine = markdown.split("\n").findIndex(line => line === "## Methods") + 1;

for (const width of [390, 1280]) {
  test(`dedicated reader preserves the current draft and exact duplicate heading handoff at ${width}px`, async ({ context, page }) => {
    await enableDemoMode(context);
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.setViewportSize({ width, height: 844 });
    await gotoDemoView(page, "/notes/note-0006");
    const editor = page.getByRole("textbox", { name: "Note editor" });
    await page.getByRole("radio", { name: "Edit" }).click();
    await writeNote(editor, markdown);
    // Open from Preview, where the CodeMirror view stays mounted but hidden.
    await page.getByRole("radio", { name: "Preview" }).click();
    await expect(page.locator("#user-content-methods-1")).toHaveCount(1);
    const read = page.getByRole("region", { name: "Note", exact: true }).getByRole("button", { name: /^More actions: / });
    await noteMenu(page, "Read note");
    let dialog = page.getByRole("dialog", { name: /Read note: Weekly reflection/ });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Close reader" })).toBeFocused();
    await expect(dialog.getByRole("textbox")).toHaveCount(0);
    await expect(dialog.getByRole("button", { name: "Save now" })).toHaveCount(0);
    const outline = dialog.getByLabel("Jump to section");
    await expect(outline.locator("option")).toHaveCount(4);
    await expect(outline.locator("option")).toHaveText(["Beginning", "Introduction (line 1)", "Methods (line 5)", `Methods (line ${targetLine})`]);
    await expect(dialog.getByRole("checkbox", { name: "Private task" })).toBeDisabled();
    await expect(dialog.getByText("Last paragraph.")).toBeVisible();
    await expect(dialog.getByText("Bad link")).not.toHaveAttribute("href", /javascript:/);
    const second = dialog.getByRole("heading", { name: "Methods" }).last();
    const region = dialog.getByRole("region", { name: "Note reading content" });
    const coveredScroll = () => page.evaluate(() => {
      const preview = document.getElementById("user-content-methods-1");
      if (!preview || preview.closest('[role="dialog"]')) throw new Error("Covered preview heading missing");
      const ancestors: number[] = [];
      for (let el = preview.parentElement; el; el = el.parentElement) ancestors.push(el.scrollTop);
      return { hash: location.hash, windowY: scrollY, ancestors };
    });
    const beforeFragment = await coveredScroll();
    const link = dialog.getByRole("link", { name: "Second methods" });
    await link.focus();
    await page.keyboard.press("Enter");
    await expect(second).toBeFocused();
    await expect.poll(() => region.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
    await expect(outline).toHaveValue("note-reader-user-content-methods-1");
    expect(await coveredScroll()).toEqual(beforeFragment);
    await outline.selectOption({ label: "Beginning" });
    await dialog.getByRole("link", { name: "Missing section" }).click();
    expect(await coveredScroll()).toEqual(beforeFragment);
    await dialog.getByRole("link", { name: "Sentinel" }).click();
    expect(await coveredScroll()).toEqual(beforeFragment);
    await expect(outline).toHaveValue("");
    await dialog.getByRole("link", { name: "Bare second" }).click();
    await expect(second).toBeFocused();
    await expect.poll(() => region.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
    expect(await coveredScroll()).toEqual(beforeFragment);
    await outline.selectOption({ label: "Beginning" });
    await dialog.getByRole("link", { name: "Bare second" }).focus();
    await page.keyboard.press("Enter");
    await expect(second).toBeFocused();
    await expect.poll(() => region.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
    expect(await coveredScroll()).toEqual(beforeFragment);
    await outline.selectOption({ label: "Beginning" });
    await dialog.getByRole("link", { name: "Second methods" }).click();
    await expect(second).toBeFocused();
    await expect.poll(() => region.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
    expect(await coveredScroll()).toEqual(beforeFragment);
    await outline.selectOption({ label: `Methods (line ${targetLine})` });
    await expect(second).toBeInViewport();
    expect(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(read).toBeFocused();
    await expect(page.getByRole("radio", { name: "Preview" })).toHaveAttribute("aria-checked", "true");

    await noteMenu(page, "Read note");
    dialog = page.getByRole("dialog", { name: /Read note:/ });
    await dialog.getByLabel("Jump to section").selectOption({ label: `Methods (line ${targetLine})` });
    await dialog.getByRole("button", { name: "Edit at section" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("radio", { name: "Edit" })).toHaveAttribute("aria-checked", "true");
    await expect(editor).toBeFocused();
    await expect(editor.locator(".cm-line.cm-activeLine")).toHaveText("## Methods");
    // Verify the whole source, including hidden/virtualized lines, via the live editor selection.
    await editor.press("Control+a");
    await editor.press("Control+c");
    const selected = await page.evaluate(() => navigator.clipboard.readText());
    expect(selected.replace(/\r\n?/g, "\n")).toBe(markdown);
    await expect(page.getByRole("textbox", { name: "Note title" })).toHaveValue("Weekly reflection");
  });
}
