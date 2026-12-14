import { expect, test, type Page } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

async function selectPaper(page: Page) {
  await page.getByRole("button", { name: /Insert Citation/ }).click();
  const picker = page.getByRole("dialog", { name: "Insert Citation" });
  await picker.getByRole("button", { name: "Capture evidence clip" }).click();
  await picker.getByRole("option", { name: /Retrieval-Augmented Generation/ }).click();
  await expect(picker.getByRole("textbox", { name: "Excerpt" })).toBeFocused();
  return picker;
}

test("two clips keep their original version, exact locators and source links across reload", async ({ page, context }) => {
  await enableDemoMode(context);
  await gotoDemoView(page, "/notes/note-0001");
  await expect(page.getByRole("textbox", { name: "Note title" })).toHaveValue("RAG design notes");
  const source = "https://example.invalid/paper(v1).pdf";
  for (const [locator, excerpt, anchor] of [
    ["Page 4", "The original result was four points.", "#page=4"],
    ["Figure 2", "The figure is from the original revision.", "#figure-2"],
  ]) {
    const picker = await selectPaper(page);
    await picker.getByRole("textbox", { name: "Excerpt" }).fill(excerpt ?? "");
    await picker.getByRole("textbox", { name: "Locator" }).fill(locator ?? "");
    await picker.getByRole("textbox", { name: "Source version" }).fill("preprint v1");
    await picker.getByRole("textbox", { name: "Source URL" }).fill(source + anchor);
    await picker.getByRole("button", { name: "Add clip to note" }).click();
    await expect(picker).toBeHidden();
  }
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await gotoDemoView(page, "/papers/paper-0001");
  const paper = page.getByRole("dialog", { name: "Paper Details" });
  await paper.getByRole("button", { name: "Edit paper" }).click();
  await paper.getByRole("textbox", { name: "Paper title" }).fill("Revised source title");
  await paper.getByRole("button", { name: "Save changes" }).click();
  await expect(paper.getByRole("heading", { name: "Revised source title" })).toBeVisible();

  await gotoDemoView(page, "/notes/note-0001");
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  await expect(page.getByText("#page", { exact: true })).toHaveCount(0);
  await expect(page.getByText("#figure", { exact: true })).toHaveCount(0);
  const clipSource = page.getByRole("link", { name: /Retrieval-Augmented Generation/ });
  await expect(clipSource).toHaveCount(2);
  await expect(clipSource.nth(0)).toHaveAttribute("href", source + "#page=4");
  await expect(clipSource.nth(1)).toHaveAttribute("href", source + "#figure-2");
  await expect(page.locator(".prose").getByText(/Locator: Page 4 · Captured version: preprint v1/)).toBeVisible();
  await expect(page.locator(".prose").getByText(/Locator: Figure 2 · Captured version: preprint v1/)).toBeVisible();
  await expect(page.locator("blockquote").filter({ hasText: "The original result was four points." })).toHaveCount(1);
  await context.route("https://example.invalid/**", (route) =>
    route.fulfill({ contentType: "text/plain", body: "Synthetic source fixture" }));
  await clipSource.nth(1).click();
  await expect(page).toHaveURL(source + "#figure-2");
});
