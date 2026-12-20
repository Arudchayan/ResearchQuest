import { expect, test, type Page } from "@playwright/test";
import { buildDemoTables } from "../src/lib/demoData";
import { enableDemoMode, gotoDemoView } from "./a11y";

// The signed-in list window loads 100 rows; the logical list is still much longer than the mounted slice.
const COUNT = 100;
const title = (index: number) => `Fixture note ${String(index + 1).padStart(3, "0")}`;

test.beforeEach(async ({ context }) => {
  await enableDemoMode(context);
  const tables = buildDemoTables();
  const seed = tables.notes?.[0];
  if (!seed) throw new Error("The notes list regression needs a seeded note");
  // Newest first: fixture note 001 is the top row of the default sort.
  tables.notes = Array.from({ length: COUNT }, (_, i) => ({
    ...seed,
    id: `virtual-fixture-${i}`,
    title: title(i),
    markdown_body: `Body ${i}`,
    tags: [],
    updated_at: new Date(Date.UTC(2027, 0, 1) - i * 60_000).toISOString(),
    created_at: new Date(Date.UTC(2027, 0, 1) - i * 60_000).toISOString(),
  }));
  await context.addInitScript((json) => {
    if (!sessionStorage.getItem("virtual-fixture")) {
      sessionStorage.setItem("virtual-fixture", "1");
      localStorage.setItem("rq_demo_tables_v1", json);
    }
  }, JSON.stringify(tables));
});

const focusedNote = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset["noteCard"] ?? null);

test("arrow keys move through note rows across virtual ranges and announce the position", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await gotoDemoView(page, "/notes");
  const first = page.getByRole("button", { name: `Open note: ${title(0)}` });
  await expect(first).toBeVisible();
  await first.focus();

  for (let step = 1; step <= 40; step++) {
    await page.keyboard.press("ArrowDown");
    await expect.poll(() => focusedNote(page)).toBe(`virtual-fixture-${step}`);
  }
  await expect(page.getByTestId("note-position-announcement")).toHaveText(`Note 41 of ${COUNT}: ${title(40)}`);
  await expect(page.getByRole("listitem").filter({ has: page.getByRole("button", { name: `Open note: ${title(40)}` }) })).toHaveAttribute("aria-posinset", "41");

  await page.keyboard.press("ArrowUp");
  await expect.poll(() => focusedNote(page)).toBe("virtual-fixture-39");
  await page.keyboard.press("End");
  await expect.poll(() => focusedNote(page)).toBe(`virtual-fixture-${COUNT - 1}`);
  await expect(page.getByTestId("note-position-announcement")).toHaveText(`Note ${COUNT} of ${COUNT}: ${title(COUNT - 1)}`);
});

test("mobile Back restores focus to a note outside the mounted window", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoDemoView(page, "/notes");
  const first = page.getByRole("button", { name: `Open note: ${title(0)}` });
  await expect(first).toBeVisible();
  await first.focus();
  for (let step = 1; step <= 60; step++) await page.keyboard.press("ArrowDown");
  await expect.poll(() => focusedNote(page)).toBe("virtual-fixture-60");
  await page.keyboard.press("Enter");

  const editor = page.getByRole("region", { name: "Note editor" });
  await expect(editor.getByRole("textbox", { name: "Note title" })).toHaveValue(title(60));
  // Scroll the list far away while the editor is open, then go back.
  await page.getByRole("button", { name: "Back to notes list" }).click();
  const original = page.getByRole("button", { name: `Open note: ${title(60)}` });
  await expect(original).toBeFocused();
  await expect(original).toBeInViewport();
});

test("keyboard movement follows the selected title sort across virtual rows", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await gotoDemoView(page, "/notes");
  await page.getByLabel("Sort notes").selectOption("title_desc");
  const first = page.getByRole("button", { name: `Open note: ${title(COUNT - 1)}` });
  await expect(first).toBeVisible();
  await first.focus();
  await page.keyboard.press("ArrowDown");
  await expect.poll(() => focusedNote(page)).toBe(`virtual-fixture-${COUNT - 2}`);
  await expect(page.getByTestId("note-position-announcement")).toHaveText(`Note 2 of ${COUNT}: ${title(COUNT - 2)}`);
  await page.keyboard.press("End");
  await expect.poll(() => focusedNote(page)).toBe("virtual-fixture-0");
  await expect(page.getByTestId("note-position-announcement")).toHaveText(`Note ${COUNT} of ${COUNT}: ${title(0)}`);
});
