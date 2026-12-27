import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

test("renaming preserves the abstract and clearing persists after reopening and reload", async ({
  context,
  page,
}) => {
  await enableDemoMode(context);
  const path = "/papers/paper-0001";
  await gotoDemoView(page, path);
  const paper = page.getByRole("dialog", { name: "Paper Details" });
  const edit = paper.getByRole("button", { name: "Edit paper" });
  const save = paper.getByRole("button", { name: "Save changes" });
  const abstract = paper.getByPlaceholder("Enter or paste the paper's abstract...");
  // The demo seeds no abstracts, so record one first.
  const original = "An abstract the reader pasted in.";
  await edit.click();
  await abstract.fill(original);
  await save.click();
  await edit.click();
  await expect(abstract).toHaveValue(original);
  await paper.getByRole("textbox", { name: "Paper title" }).fill("Renamed paper");
  await save.click();
  await expect(paper.getByRole("heading", { name: "Renamed paper" })).toBeVisible();
  await page.reload();
  await expect(paper.getByText(original, { exact: true })).toBeVisible();

  await edit.click();
  await abstract.fill("");
  await save.click();
  await expect(edit).toBeVisible();
  await paper.getByRole("button", { name: "Close details" }).click();
  await page.getByRole("button", { name: "Open paper: Renamed paper" }).click();
  await expect(edit).toBeVisible();
  await expect(paper.getByRole("heading", { name: "Abstract" })).toHaveCount(0);
  await edit.click();
  await expect(abstract).toHaveValue("");
  await page.reload();
  await edit.click();
  await expect(abstract).toHaveValue("");
});
