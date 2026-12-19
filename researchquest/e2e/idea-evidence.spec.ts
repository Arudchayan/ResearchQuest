import { expect, test, type Page } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

const noteTitle = "RAG design notes";
const paperTitle = "Attention Is All You Need";

test.beforeEach(async ({ context }) => {
  await enableDemoMode(context);
});

async function createIdea(page: Page, title: string) {
  await page.getByRole("button", { name: "Create a new idea" }).click();
  const dialog = page.getByRole("dialog", { name: "Capture New Idea" });
  await dialog.getByLabel("Title").fill(title);
  await dialog.getByRole("button", { name: "Create Idea" }).click();
  await expect(dialog).toBeHidden();
}

async function openIdea(page: Page, title: string) {
  await page.getByRole("button", { name: `Open idea: ${title}`, exact: true }).click();
  return page.getByRole("dialog", { name: "Idea Details" });
}

test("an idea links existing evidence, opens it, and keeps the other link after removal", async ({
  page,
}) => {
  await gotoDemoView(page, "/ideas");
  const title = "Evidence linking idea";
  await createIdea(page, title);
  const details = await openIdea(page, title);

  await details.getByRole("combobox", { name: "Link an existing note" }).selectOption({ label: noteTitle });
  await details.getByRole("combobox", { name: "Link an existing paper" }).selectOption({ label: paperTitle });
  await expect(details.getByRole("link", { name: noteTitle })).toBeVisible();
  await expect(details.getByRole("link", { name: paperTitle })).toBeVisible();

  // Reopen after a reload, then remove only the paper.
  await page.reload();
  const reopened = await openIdea(page, title);
  await expect(reopened.getByRole("link", { name: noteTitle })).toBeVisible();
  await reopened.getByRole("button", { name: `Remove ${paperTitle} from idea` }).click();
  await expect(reopened.getByRole("link", { name: paperTitle })).toHaveCount(0);

  await page.reload();
  const again = await openIdea(page, title);
  await expect(again.getByRole("link", { name: noteTitle })).toBeVisible();
  await expect(again.getByRole("link", { name: paperTitle })).toHaveCount(0);
});

test("returning from a linked note or paper restores the idea", async ({ page }) => {
  await gotoDemoView(page, "/ideas");
  const title = "Return to idea";
  await createIdea(page, title);
  let details = await openIdea(page, title);
  await details.getByRole("combobox", { name: "Link an existing note" }).selectOption({ label: noteTitle });
  await details.getByRole("combobox", { name: "Link an existing paper" }).selectOption({ label: paperTitle });

  for (const [linkName, urlPart] of [
    [noteTitle, /\/notes\//],
    [paperTitle, /\/papers\//],
  ] as const) {
    await details.getByRole("link", { name: linkName }).click();
    await expect(page).toHaveURL(urlPart);
    await page.goBack();
    details = page.getByRole("dialog", { name: "Idea Details" });
    await expect(details.getByRole("heading", { name: title })).toBeVisible();
    await expect(details.getByRole("link", { name: linkName })).toBeVisible();
  }
});
