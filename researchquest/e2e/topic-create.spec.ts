import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

test("a topic is created with its objective, and a near-duplicate is offered without blocking", async ({ context, page }) => {
  await enableDemoMode(context);
  await context.addInitScript(() => sessionStorage.setItem("rq_demo_workspace_entered", "1"));
  await gotoDemoView(page, "/topics");

  const create = async (name: string, objective: string, submit: string) => {
    await page.getByRole("button", { name: "New Topic" }).click();
    await page.getByRole("textbox", { name: "Topic name" }).fill(name);
    await page.getByRole("textbox", { name: "Topic description" }).fill(objective);
    await page.getByRole("button", { name: submit, exact: true }).click();
    await expect(page.getByRole("heading", { level: 2, name: name.trim() }).first()).toBeVisible();
  };

  await create("Sparse Retrieval", "Compare rankers.\nPick a baseline.", "Add");
  await expect(page.getByText("Compare rankers. Pick a baseline.").first()).toBeVisible();
  await page.reload();
  await expect(page.getByText("Compare rankers. Pick a baseline.").first()).toBeVisible();

  await page.getByRole("button", { name: "New Topic" }).click();
  await page.getByRole("textbox", { name: "Topic name" }).fill("sparse  retrieval");
  await expect(page.getByRole("button", { name: "Open “Sparse Retrieval”" })).toBeVisible();
  await page.getByRole("button", { name: "Create anyway" }).click();
  await expect(page.getByRole("button", { name: /^Open topic: sparse\s+retrieval$/i })).toHaveCount(2);
});
