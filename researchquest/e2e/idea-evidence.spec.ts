import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";
import { addEvidence, createIdea, openIdea } from "./ideas";
import { inspector } from "./inspector";

const noteTitle = "RAG design notes";
const paperTitle = "Attention Is All You Need";
const paperLink = "Vaswani 2017";

test.beforeEach(async ({ context, page }) => {
  await enableDemoMode(context);
  await gotoDemoView(page, "/ideas");
});

test("the ledger keeps each source on its side, with its reason, and the rest when one is removed", async ({ page }) => {
  const title = "Evidence linking idea";
  await createIdea(page, title);
  await openIdea(page, title);
  await addEvidence(page, noteTitle, "Supports", "Reproduces the gain");
  await addEvidence(page, paperTitle);

  await page.reload();
  let idea = inspector(page);
  await expect(idea.getByText("1 for, 0 against. 1 not yet judged.", { exact: false })).toBeVisible();
  await expect(idea.getByRole("list", { name: "For" })).toContainText("Reproduces the gain");
  await idea.getByRole("button", { name: `Challenges: ${paperTitle}` }).click();
  const against = idea.getByRole("list", { name: "Against" });
  await expect(against.getByRole("link", { name: paperLink })).toBeVisible();
  await against.getByRole("button", { name: `Add reason: ${paperTitle}` }).click();
  const form = page.getByRole("dialog", { name: "Edit evidence" });
  await form.getByRole("textbox", { name: "Reason" }).fill("Gain vanishes at scale");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(against).toContainText("Gain vanishes at scale");

  await page.reload();
  idea = inspector(page);
  await expect(against).toContainText("Gain vanishes at scale");
  await idea.getByRole("button", { name: `More actions: ${paperTitle}` }).click();
  await page.getByRole("menuitem", { name: "Remove from this idea" }).click();
  await expect(idea.getByRole("link", { name: paperLink })).toHaveCount(0);

  await page.reload();
  await expect(inspector(page).getByRole("link", { name: noteTitle })).toBeVisible();
  await expect(inspector(page).getByRole("link", { name: paperLink })).toHaveCount(0);
});

test("returning from a source restores the idea", async ({ page }) => {
  const title = "Return to idea";
  await createIdea(page, title);
  const idea = await openIdea(page, title);
  await addEvidence(page, noteTitle);
  await addEvidence(page, paperTitle, "Supports");

  for (const [name, address] of [[noteTitle, /\/notes\//], [paperLink, /\/papers\//]] as const) {
    await idea.getByRole("link", { name }).click();
    await expect(page).toHaveURL(address);
    await page.goBack();
    await expect(idea.getByRole("heading", { name: title })).toBeVisible();
    await expect(idea.getByRole("link", { name })).toBeVisible();
  }
});
