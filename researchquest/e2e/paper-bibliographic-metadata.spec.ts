import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

test.use({ viewport: { width: 1363, height: 936 } });
test.beforeEach(async ({ context, page }) => {
  await enableDemoMode(context);
  await gotoDemoView(page, "/papers");
});

async function openManualEntry(page: Page) {
  await page.getByRole("button", { name: "Add Paper" }).first().click();
  const add = page.getByRole("dialog", { name: "Add New Paper" });
  await add.getByRole("tab", { name: "Manual Entry" }).click();
  return add;
}

test("a manually captured 2019 proceedings paper keeps its year and venue after reload", async ({
  page,
}) => {
  const add = await openManualEntry(page);
  await add.getByLabel("Title", { exact: false }).first().fill("Workshop on Examples");
  await add.getByLabel("Authors").fill("Ada Lovelace");
  await add.getByLabel("Type").selectOption("proceedings-article");
  await add.getByLabel("Publication year").fill("2019");
  await add.getByLabel("Venue").fill("Proceedings of the Example Symposium");
  await add.getByRole("button", { name: "Add Paper" }).click();

  const details = page.getByRole("dialog", { name: "Paper Details" });
  await expect(details.getByRole("heading", { name: "Workshop on Examples" })).toBeVisible();
  await page.reload();
  await expect(details.getByRole("heading", { name: "Workshop on Examples" })).toBeVisible();
  await details.getByRole("button", { name: "Close details" }).click();

  // Library year sort and card year use the stored 2019.
  await page.getByLabel("Sort papers").selectOption("year_asc");
  const card = page.getByRole("button", { name: "Open paper: Workshop on Examples" });
  await expect(card).toBeVisible();
  await expect(page.getByText("Lovelace 2019")).toBeVisible();

  await card.click();
  await details.getByRole("button", { name: "Cite paper", exact: true }).first().click();
  const citation = page.getByRole("dialog", { name: "Cite Paper", exact: true });
  await expect(citation.locator("pre")).toContainText("@inproceedings{Lovelace2019Workshop");
  await expect(citation.locator("pre")).toContainText("booktitle = {Proceedings of the Example Symposium}");
  await citation.getByRole("tab", { name: "APA" }).click();
  await expect(citation.locator("pre")).toContainText("(2019)");
  await expect(citation.locator("pre")).toContainText("Proceedings of the Example Symposium.");
});
