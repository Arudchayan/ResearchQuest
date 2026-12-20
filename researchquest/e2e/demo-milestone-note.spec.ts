import { expect, test, type Page } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

const name = "Draft methods";
const project = "Thesis notes";
const note = (page: Page) => page.getByRole("textbox", { name: "Milestone note (optional)" });
const openNote = (page: Page) => page.getByLabel(`Milestone note for ${name}`).click();
const save = async (page: Page, text: string) => {
  await note(page).fill(text);
  await page.getByRole("button", { name: "Save note", exact: true }).press("Enter");
  await expect(page.getByText("Milestone note saved.")).toBeVisible();
};
const select = async (page: Page) => {
  await page.getByText("Projects", { exact: true }).click();
  await page.getByLabel("Research project").selectOption({ label: project });
};

test("a milestone note survives reload and stale edits or deletes cannot erase it", async ({ page, context }) => {
  await enableDemoMode(context);
  await context.route("**/*", route => new URL(route.request().url()).hostname === "127.0.0.1"
    ? route.continue() : route.abort());
  await gotoDemoView(page, "/topics");
  await page.getByText("Projects", { exact: true }).click();
  await page.getByRole("textbox", { name: "New project" }).fill(project);
  await page.getByRole("button", { name: "Add project" }).click();
  await page.getByRole("textbox", { name: "New milestone" }).fill(name);
  await page.getByRole("button", { name: "Add milestone" }).click();
  await openNote(page);
  await save(page, "  Read the baseline.  ");
  await expect(note(page)).toBeFocused();

  const stale = await context.newPage();
  await gotoDemoView(stale, "/topics");
  await select(stale);
  await openNote(stale);
  await expect(note(stale)).toHaveValue("Read the baseline.");
  await save(page, "Use the newer baseline.");
  await page.getByRole("checkbox", { name }).check();
  await expect(page.getByText("1 of 1 milestones complete")).toBeVisible();

  await note(stale).fill("Stale draft");
  await stale.getByRole("button", { name: "Save note", exact: true }).press("Enter");
  await expect(stale.getByRole("alert")).toHaveText(/milestone changed/);
  await expect(stale.getByText("Milestone note saved.")).toHaveCount(0);
  await stale.getByRole("button", { name: `Delete milestone ${name}` }).click();
  await expect(stale.getByRole("alert").filter({ hasText: /milestone changed/ })).toHaveCount(2);
  await expect(stale.getByRole("checkbox", { name })).toBeVisible();
  await expect(stale.getByRole("button", { name: "Undo", exact: true })).toHaveCount(0);

  await stale.getByRole("button", { name: "Delete project", exact: true }).click();
  await expect(stale.getByRole("heading", { name: project })).toHaveCount(0);
  await stale.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(stale.getByRole("checkbox", { name })).toBeChecked();
  await openNote(stale);
  await expect(note(stale)).toHaveValue("Use the newer baseline.");
  await save(stale, "");
  await stale.reload();
  await select(stale);
  await openNote(stale);
  await expect(note(stale)).toHaveValue("");
  await expect(stale.getByRole("checkbox", { name })).toBeChecked();
});
