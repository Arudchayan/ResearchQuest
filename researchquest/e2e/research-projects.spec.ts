import { expect, test } from "@playwright/test";
import { enableDemoMode, expectNoAxeViolations, gotoDemoView } from "./a11y";

test("Topics opens the demo project and edits its milestone checklist with the keyboard", async ({ context, page }) => {
  await enableDemoMode(context);
  await gotoDemoView(page, "/topics");
  const disclosure = page.getByText("Projects", { exact: true });
  await expect(page.getByLabel("Research project")).toHaveCount(0);
  await disclosure.focus();
  await page.keyboard.press("Enter");
  const project = page.getByLabel("Research project");
  await expect(project).toBeVisible();
  await project.focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("heading", { name: "Literature review" })).toBeVisible();
  await expect(page.getByText("1 of 2 milestones complete")).toBeVisible();

  const screening = page.getByRole("checkbox", { name: "Screen candidate papers" });
  await expect(screening).not.toBeChecked();
  await expect(page.getByRole("checkbox", { name: "Define the research question" })).toBeChecked();
  await screening.focus();
  await page.keyboard.press("Space");
  await expect(screening).toBeChecked();
  await expect(page.getByText("2 of 2 milestones complete")).toBeVisible();
  await expectNoAxeViolations(page);

  const draft = page.getByRole("textbox", { name: "New milestone" });
  await draft.focus();
  await page.keyboard.type("Write the related-work section");
  await page.keyboard.press("Enter");
  const added = page.getByRole("checkbox", { name: "Write the related-work section" });
  await expect(added).toBeVisible();
  await expect(page.getByText("2 of 3 milestones complete")).toBeVisible();

  await page.getByRole("button", { name: "Delete milestone Write the related-work section" }).press("Enter");
  await expect(added).toHaveCount(0);
  await expect(draft).toBeFocused();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(added).toBeVisible();

  // The checklist survives a reload of the demo workspace.
  await page.reload();
  await page.getByText("Projects", { exact: true }).click();
  await page.getByLabel("Research project").selectOption({ label: "Literature review" });
  await expect(page.getByRole("checkbox", { name: "Screen candidate papers" })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "Write the related-work section" })).not.toBeChecked();
});

test("deleting a project removes its milestones and undo brings both back", async ({ context, page }) => {
  await enableDemoMode(context);
  await gotoDemoView(page, "/topics");
  await page.getByText("Projects", { exact: true }).click();
  const newProject = page.getByRole("textbox", { name: "New project" });
  await newProject.fill("Grant proposal");
  await page.getByRole("button", { name: "Add project" }).click();
  await expect(page.getByRole("heading", { name: "Grant proposal" })).toBeVisible();
  await page.getByRole("textbox", { name: "New milestone" }).fill("Budget draft");
  await page.getByRole("button", { name: "Add milestone" }).click();
  await expect(page.getByRole("checkbox", { name: "Budget draft" })).toBeVisible();

  await page.getByRole("button", { name: "Delete project" }).click();
  await expect(page.getByRole("heading", { name: "Grant proposal" })).toHaveCount(0);
  await expect(page.getByRole("option", { name: "Grant proposal" })).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("heading", { name: "Grant proposal" })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Budget draft" })).toBeVisible();
});

test("another session never sees this session's projects", async ({ browser }) => {
  const name = `E2E Private Project ${Date.now()}`;
  const contextA = await browser.newContext();
  await enableDemoMode(contextA);
  const pageA = await contextA.newPage();
  await gotoDemoView(pageA, "/topics");
  await pageA.getByText("Projects", { exact: true }).click();
  await pageA.getByRole("textbox", { name: "New project" }).fill(name);
  await pageA.getByRole("button", { name: "Add project" }).click();
  await expect(pageA.getByRole("heading", { name })).toBeVisible();

  const contextB = await browser.newContext();
  await enableDemoMode(contextB);
  const pageB = await contextB.newPage();
  await gotoDemoView(pageB, "/topics");
  await pageB.getByText("Projects", { exact: true }).click();
  await expect(pageB.getByRole("option", { name: "Literature review" })).toBeAttached();
  await expect(pageB.getByRole("option", { name })).toHaveCount(0);
  await contextA.close();
  await contextB.close();
});
