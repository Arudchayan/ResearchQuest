import { expect, type Locator, type Page } from "@playwright/test";
import { inspector } from "./inspector";

/** The row of an idea in the list, which opens it. */
export const ideaRow = (page: Page, title: string) =>
  page.getByRole("button", { name: `Open idea: ${title}`, exact: true });

export async function createIdea(page: Page, title: string, stage?: string) {
  await page.getByRole("button", { name: "New idea", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "New idea" });
  await dialog.getByRole("textbox", { name: "Idea", exact: true }).fill(title);
  if (stage) await dialog.getByRole("combobox", { name: "Stage" }).selectOption(stage);
  await dialog.getByRole("button", { name: "Create idea" }).click();
  await expect(dialog).toBeHidden();
}

export async function openIdea(page: Page, title: string): Promise<Locator> {
  await ideaRow(page, title).click();
  const idea = inspector(page);
  await expect(idea.getByRole("heading", { name: title, exact: true })).toBeVisible();
  return idea;
}

/** Picks from the "…" menu of an idea's row: `rowMenu(page, title, "Move to", "Seed")`. */
export async function rowMenu(page: Page, title: string, ...items: string[]) {
  // An open idea has the same menu; the list comes first.
  await page.getByRole("button", { name: `More actions: ${title}`, exact: true }).first().click();
  for (const name of items) await page.getByRole("menuitem", { name, exact: true }).or(page.getByRole("menuitemradio", { name, exact: true })).click();
}

/** Records a paper or note in the open idea, unjudged unless a side is given. */
export async function addEvidence(page: Page, source: string, side?: "Supports" | "Challenges", reason?: string) {
  await inspector(page).getByRole("button", { name: "Add evidence" }).click();
  const form = page.getByRole("dialog", { name: "Add evidence" });
  await form.getByRole("combobox", { name: "Paper or note" }).fill(source);
  await form.getByRole("option", { name: source }).first().click();
  if (side) await form.getByRole("radio", { name: side }).check();
  if (reason) await form.getByRole("textbox", { name: "Reason" }).fill(reason);
  await form.getByRole("button", { name: "Add evidence" }).click();
  await expect(form).toBeHidden();
}

/** On a phone the order is in the filter sheet. */
export async function sortIdeas(page: Page, label: string) {
  const sheet = page.viewportSize()!.width < 768;
  if (sheet) await page.getByRole("button", { name: /^Filter/ }).click();
  await page.getByRole("combobox", { name: "Sort ideas" }).filter({ visible: true }).selectOption({ label });
  if (sheet) await page.getByRole("button", { name: "Done" }).click();
}
