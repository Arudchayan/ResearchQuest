import { expect, test, type Page } from "@playwright/test";

import { enableDemoMode, gotoDemoView } from "./a11y";
import { chooseMore, inspector } from "./inspector";

const row = (page: Page, title: RegExp) => page.getByRole("button", { name: title }).filter({ visible: true });
const REACT = /^Open paper: ReAct/;
const RAG = /^Open paper: Retrieval-Augmented/;

test.beforeEach(async ({ context, page }) => {
  await enableDemoMode(context);
  await gotoDemoView(page, "/papers");
});

test("the address follows the open paper through Back, Forward and a reload", async ({ page }) => {
  await row(page, REACT).click();
  await expect(page).toHaveURL(/\/papers\/paper-/);
  const address = page.url();
  await page.reload();
  await expect(inspector(page).getByRole("heading", { name: /^ReAct/ })).toBeVisible();
  expect(page.url()).toBe(address);

  await page.goBack();
  await expect(page).toHaveURL(/\/papers$/);
  await expect(inspector(page)).toHaveCount(0);
  await page.goForward();
  await expect(inspector(page).getByRole("heading", { name: /^ReAct/ })).toBeVisible();
});

test("Back from a paper puts keyboard focus on its row", async ({ page }) => {
  await row(page, REACT).press("Enter");
  await expect(inspector(page).getByRole("heading", { name: /^ReAct/ })).toBeFocused();
  await page.goBack();
  await expect(row(page, REACT)).toBeFocused();
});

test("a deleted paper leaves no address behind", async ({ page }) => {
  await row(page, REACT).click();
  await chooseMore(inspector(page), "Delete paper");
  await expect(row(page, REACT)).toHaveCount(0);
  await expect(page).toHaveURL(/\/papers$/);
  await page.goForward().catch(() => null);
  await expect(page).toHaveURL(/\/papers$/);
  await page.reload();
  await expect(page.getByRole("list", { name: "Papers" })).toBeVisible();
  await expect(page.getByText(/no longer|unavailable/i)).toHaveCount(0);
});

test("an unsaved edit stops another row, a link and Back until it is settled", async ({ page }) => {
  const title = page.getByRole("textbox", { name: "Title" });
  const question = page.getByRole("alertdialog", { name: "Save your changes?" });
  await row(page, REACT).click();
  const address = page.url();
  await page.getByRole("button", { name: "Edit paper" }).click();
  await title.fill("ReAct, revised");

  for (const leave of [
    () => row(page, RAG).click(),
    () => page.getByRole("link", { name: "Notes", exact: true }).click(),
    () => page.evaluate(() => window.history.back()),
    () => page.getByRole("button", { name: "Close", exact: true }).click(),
  ]) {
    await leave();
    await expect(question).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(question).toHaveCount(0);
    await expect(title).toHaveValue("ReAct, revised");
    expect(page.url()).toBe(address);
  }

  await page.evaluate(() => window.history.back());
  await question.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/\/papers$/);
  await expect(row(page, /^Open paper: ReAct, revised/)).toBeVisible();
});

for (const [view, name, edit] of [["papers", REACT, "Edit paper"], ["ideas", /^Open idea: Retrieving more passages/, "Edit idea"]] as const) {
  test(`the question about unsaved text in ${view} gives focus back`, async ({ page }) => {
    await gotoDemoView(page, `/${view}`);
    await row(page, name).click();
    await inspector(page).getByRole("button", { name: edit }).click();
    const field = inspector(page).getByRole("textbox", { name: view === "papers" ? "Title" : "Idea", exact: true });
    await field.fill("Changed");
    const question = page.getByRole("alertdialog", { name: "Save your changes?" });
    const cancel = inspector(page).getByRole("button", { name: "Cancel" });

    for (const answer of ["Keep editing", "Escape"]) {
      await cancel.press("Enter");
      await expect(question.getByRole("button", { name: "Save" })).toBeFocused();
      if (answer === "Escape") await page.keyboard.press("Escape");
      else await question.getByRole("button", { name: answer }).press("Enter");
      await expect(question).toHaveCount(0);
      await expect(cancel).toBeFocused();
      await expect(field).toHaveValue("Changed");
    }

    // Giving it up closes the record, and its row in the list has the focus again.
    await inspector(page).getByRole("button", { name: "Close", exact: true }).press("Enter");
    await question.getByRole("button", { name: "Discard" }).press("Enter");
    await expect(field).toHaveCount(0);
    await expect(row(page, name)).toBeFocused();
  });
}

test("closing Add paper asks about a paper typed in by hand", async ({ page }) => {
  await page.getByRole("button", { name: "Add paper" }).click();
  const dialog = page.getByRole("dialog", { name: "Add paper" });
  await expect(dialog.getByRole("textbox").first()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  await page.getByRole("button", { name: "Add paper" }).click();
  await dialog.getByRole("tab", { name: "By hand" }).click();
  await dialog.getByRole("textbox", { name: /^Title/ }).fill("A paper of my own");
  await page.keyboard.press("Escape");
  const question = page.getByRole("alertdialog", { name: "Save your changes?" });
  await expect(question).toContainText("new paper “A paper of my own”");
  await question.getByRole("button", { name: "Keep editing" }).click();
  await expect(dialog.getByRole("textbox", { name: /^Title/ })).toHaveValue("A paper of my own");
  await page.keyboard.press("Escape");
  await question.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(inspector(page).getByRole("heading", { name: "A paper of my own" })).toBeVisible();
});
