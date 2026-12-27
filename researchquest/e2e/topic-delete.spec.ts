import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

test("topic deletion states what is unlinked, says records stay, and can be undone", async ({ context, page }) => {
  await enableDemoMode(context);
  await context.addInitScript(() => sessionStorage.setItem("rq_demo_workspace_entered", "1"));
  await gotoDemoView(page, "/topics/topic-ai-agents");

  await page.getByRole("button", { name: "Delete", exact: true }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("links to 3 notes, 3 papers and 3 ideas");
  await expect(dialog).toContainText("The notes, papers and ideas themselves are kept.");
  await dialog.getByRole("button", { name: "Delete" }).click();

  const card = page.getByRole("button", { name: "Open topic: AI Agents for Research" });
  await expect(card).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(card).toBeVisible();
  await page.reload();
  await expect(card).toBeVisible();
});
