import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

test.beforeEach(async ({ context, page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await enableDemoMode(context);
  await gotoDemoView(page, "/tasks");
});

async function createTask(page: import("@playwright/test").Page, title: string, description?: string) {
  await page.getByRole("button", { name: "New Task", exact: true }).first().click();
  const dialog = page.getByRole("dialog", { name: "New Task" });
  await dialog.getByRole("textbox", { name: "Title", exact: true }).fill(title);
  if (description) await dialog.getByRole("textbox", { name: "Description (Optional)" }).fill(description);
  await dialog.getByRole("button", { name: "Create", exact: true }).click();
  await expect(dialog).toBeHidden();
}

test("an uncategorized task lands in Inbox and leaves it once a category is assigned", async ({ page }) => {
  await createTask(page, "Inbox capture fixture", "Keep this description");
  await page.getByLabel("Filter by category").selectOption("inbox");
  const heading = page.getByRole("heading", { name: "Inbox capture fixture" });
  await expect(heading).toBeVisible();

  await page.getByLabel("Assign category for Inbox capture fixture").selectOption("Writing");
  await expect(heading).toBeHidden();
  await page.getByLabel("Filter by category").selectOption("Writing");
  const card = page.getByRole("heading", { name: "Inbox capture fixture" }).locator("../../..");
  await expect(card.getByText("Keep this description")).toBeVisible();
});

test("authored line breaks stay visible and highlights survive search", async ({ page }) => {
  await createTask(page, "Multi-line fixture", "First paragraph\n\nStep one\nStep two\nStep three\n\nSecond paragraph zebra phrase");
  await page.getByLabel("Search tasks").fill("zebra");
  const description = page.getByText("First paragraph", { exact: false });
  await expect(description.locator("mark")).toHaveText("zebra");
  expect(await description.evaluate((el) => getComputedStyle(el).whiteSpace)).toBe("pre-line");
  const lineCount = await description.evaluate((el) => Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)));
  expect(lineCount).toBeGreaterThanOrEqual(7);
});

test("the compact layout toggle keeps its name and reports its state", async ({ page }) => {
  const toggle = page.getByRole("button", { name: "Compact layout" });
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
});

test("a dirty draft offers Keep editing and an untouched editor closes", async ({ page }) => {
  await page.getByRole("button", { name: "New Task", exact: true }).first().click();
  const dialog = page.getByRole("dialog", { name: "New Task" });
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  await page.getByRole("button", { name: "New Task", exact: true }).first().click();
  const description = dialog.getByRole("textbox", { name: "Description (Optional)" });
  await description.fill("Unsaved thoughts");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("alertdialog", { name: "Discard changes?" })).toBeVisible();
  await page.getByRole("button", { name: "Keep editing" }).click();
  await expect(description).toHaveValue("Unsaved thoughts");
});

test("an overlong title is reported on the title field and clears on correction", async ({ page }) => {
  await page.getByRole("button", { name: "New Task", exact: true }).first().click();
  const dialog = page.getByRole("dialog", { name: "New Task" });
  const title = dialog.getByRole("textbox", { name: "Title", exact: true });
  await title.fill("x".repeat(256));
  await dialog.getByRole("button", { name: "Create", exact: true }).click();
  await expect(title).toHaveAttribute("aria-invalid", "true");
  await expect(title).toHaveAccessibleDescription(/255 characters or fewer/);
  await title.fill("Short");
  await expect(title).not.toHaveAttribute("aria-invalid", "true");
});

test("projects are chosen by name", async ({ page }) => {
  await page.getByRole("button", { name: "New Task", exact: true }).first().click();
  const dialog = page.getByRole("dialog", { name: "New Task" });
  const project = dialog.getByRole("combobox", { name: "Project (Optional)" });
  const options = await project.locator("option").allTextContents();
  expect(options[0]).toBe("No project");
  for (const label of options) expect(label).not.toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-/i);
});
