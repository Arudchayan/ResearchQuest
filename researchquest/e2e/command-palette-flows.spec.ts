import { expect, test, type Locator, type Page } from "@playwright/test";
import { buildDemoTables } from "../src/lib/demoData";
import { enableDemoMode, gotoDemoView } from "./a11y";

async function openPalette(page: Page, isMobile: boolean) {
  await page.getByRole("button", {
    name: isMobile ? "Open search" : "Search or type a command",
    exact: true,
  }).click();
  const input = page.getByRole("combobox", { name: "Command Menu" });
  await expect(input).toBeFocused();
  return input;
}

/** The option the focused combobox points at. */
async function activeOption(page: Page, input: Locator) {
  await expect(input).toHaveAttribute("aria-activedescendant", /.+/);
  const id = await input.getAttribute("aria-activedescendant");
  return page.locator(`[role="option"][id="${id}"]`);
}

test("extended results, the active option and opt-in recents", async ({ page, context, isMobile }) => {
  const tables = buildDemoTables();
  const note = tables.notes[0];
  tables.notes.push(
    ...Array.from({ length: 70 }, (_, index) => ({
      ...note, id: `flow-note-${index}`, title: `zqflow note ${index}`, markdown_body: "",
    })),
  );
  await enableDemoMode(context);
  await context.addInitScript((seed) => {
    if (!localStorage.getItem("rq_demo_tables_v1")) localStorage.setItem("rq_demo_tables_v1", seed);
  }, JSON.stringify(tables));
  await gotoDemoView(page, "/tasks");

  let input = await openPalette(page, isMobile);
  await input.fill("zqflow");
  const results = page.getByRole("option", { name: /^zqflow note/ });
  await expect(page.getByRole("status").filter({ hasText: "70 results, showing 20." })).toBeVisible();
  await expect(results).toHaveCount(20);
  await expect(await activeOption(page, input)).toHaveAttribute("aria-selected", "true");
  const first = await input.getAttribute("aria-activedescendant");
  await input.press("ArrowDown");
  await expect(input).not.toHaveAttribute("aria-activedescendant", first!);
  await expect(await activeOption(page, input)).toHaveAttribute("aria-selected", "true");

  await page.getByRole("option", { name: "Show all 70 results" }).click();
  await expect(results).toHaveCount(70);
  await expect(input).toHaveValue("zqflow");

  // Opt in, then open three results.
  await input.fill("");
  await page.getByRole("option", { name: "Remember recent results" }).click();
  await page.keyboard.press("Escape");
  const titles = ["RAG design notes", "zqflow note 7", "zqflow note 42"];
  for (const title of titles) {
    input = await openPalette(page, isMobile);
    await input.fill(title);
    await page.getByRole("option", { name: new RegExp(`^${title}`) }).first().click();
    await expect(page.getByRole("textbox", { name: "Note title" })).toHaveValue(title);
  }

  await page.reload();
  input = await openPalette(page, isMobile);
  const recent = page.getByRole("group", { name: "Recent" }).getByRole("option");
  await expect(recent).toHaveText([/^zqflow note 42/, /^zqflow note 7/, /^RAG design notes/, "Clear recent results"]);
  await recent.last().click();
  await expect(page.getByRole("group", { name: "Recent" })).toHaveCount(0);
});

test("composing text with an input method never activates a result", async ({ page, context, isMobile }) => {
  await enableDemoMode(context);
  await gotoDemoView(page, "/tasks");
  const input = await openPalette(page, isMobile);
  const composingKey = (key: string) =>
    input.dispatchEvent("keydown", { key, isComposing: true, keyCode: 229, bubbles: true, cancelable: true });

  await input.dispatchEvent("compositionstart");
  await input.fill("jointly");
  const result = page.getByRole("option", { name: /RAG design notes/ });
  await expect(result).toHaveAttribute("aria-selected", "true");
  await composingKey("ArrowDown");
  await composingKey("Enter");
  await expect(result).toHaveAttribute("aria-selected", "true");
  await input.dispatchEvent("compositionend", { data: "jointly" });
  // Safari reports the confirming Enter after compositionend, still as key code 229.
  await input.dispatchEvent("keydown", { key: "Enter", keyCode: 229, bubbles: true, cancelable: true });
  await expect(input).toBeFocused();
  await expect(page).toHaveURL(/\/tasks$/);

  const entries = await page.evaluate(() => history.length);
  await input.press("Enter");
  await expect(page).toHaveURL(/\/notes\/note-0001$/);
  await expect(input).toHaveCount(0);
  expect(await page.evaluate(() => history.length)).toBe(entries + 1);
});

test("Add Paper opens the composer by keyboard and saves nothing when dismissed", async ({ page, context, isMobile }) => {
  await enableDemoMode(context);
  await gotoDemoView(page, "/notes");
  const savedPapers = () => page.evaluate(() => {
    const stored = localStorage.getItem("rq_demo_tables_v1");
    return stored ? (JSON.parse(stored) as { papers: unknown[] }).papers.length : null;
  });
  const before = await savedPapers();

  const input = await openPalette(page, isMobile);
  await input.fill("add paper");
  const command = page.getByRole("option", { name: "Add Paper…" });
  for (let step = 0; step < 10; step++) {
    if ((await command.getAttribute("aria-selected")) === "true") break;
    await input.press("ArrowDown");
  }
  await expect(command).toHaveAttribute("aria-selected", "true");
  await input.press("Enter");

  const composer = page.getByRole("dialog", { name: "Add New Paper" });
  await expect(composer).toBeVisible();
  await expect(composer.locator(":focus")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(composer).toHaveCount(0);
  expect(await savedPapers()).toBe(before);
});
