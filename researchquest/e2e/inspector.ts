import type { Locator, Page } from "@playwright/test";

/**
 * The open record. It sits beside the list or replaces it, depending on the
 * width, and is a region rather than a dialog in both cases. Views stay mounted
 * after you leave them, so only the visible one counts.
 */
export function inspector(page: Page): Locator {
  return page.locator("section", { has: page.locator("[data-inspector]") }).filter({ visible: true });
}

/**
 * Picks from a More menu, following submenus: `chooseMore(page, "Export", "CSV (.csv)")`.
 * `scope` says whose menu it is when both the view and the open record have one.
 */
export async function chooseMore(scope: Page | Locator, ...items: (string | RegExp)[]) {
  const page = "page" in scope ? scope.page() : scope;
  await scope.getByRole("button", { name: /^More($| actions: )/ }).filter({ visible: true }).first().click();
  for (const name of items) await page.getByRole("menuitem", { name }).last().click();
}

/** The open note's page. */
export const notePage = (page: Page): Locator => page.getByRole("region", { name: "Note", exact: true });

/** A command from the open note's More menu. */
export const noteMenu = (page: Page, ...items: (string | RegExp)[]) => chooseMore(notePage(page), ...items);

/**
 * Replace a note's text as a person does. `fill` selects what the editor has
 * drawn so far, which can be only part of the note.
 */
export async function writeNote(editor: Locator, text: string) {
  await editor.click();
  await editor.press("ControlOrMeta+a");
  if (text) await editor.page().keyboard.insertText(text);
  else await editor.press("Delete");
}
