import { expect, test, type Page } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

const start = (page: Page) => page.getByLabel("Start date", { exact: true });
const target = (page: Page) => page.getByLabel("Target date", { exact: true });
const save = (page: Page) => page.getByRole("button", { name: "Save dates" });
const open = async (page: Page) => {
  await page.getByText("Projects", { exact: true }).click();
  await page.getByLabel("Research project").selectOption({ label: "Date test project" });
};

test("demo project dates validate, persist, clear explicitly and reject a stale tab", async ({ page, context }) => {
  await enableDemoMode(context);
  await context.route("**/*", (route) => new URL(route.request().url()).hostname === "127.0.0.1"
    ? route.continue() : route.abort());
  await gotoDemoView(page, "/topics");
  await page.getByText("Projects", { exact: true }).click();
  await page.getByRole("textbox", { name: "New project" }).fill("Date test project");
  await page.getByRole("button", { name: "Add project" }).click();
  await expect(save(page)).toBeDisabled();

  await start(page).fill("2027-02-01");
  await target(page).fill("2027-01-31");
  await save(page).press("Enter");
  await expect(page.getByRole("alert")).toHaveText("Target date can’t be before the start date.");
  await target(page).fill("2027-02-28");
  await save(page).press("Enter");
  await expect(page.getByText("Project dates saved.")).toBeVisible();
  await expect(start(page)).toBeFocused();

  const stale = await context.newPage();
  await gotoDemoView(stale, "/topics");
  await open(stale);
  await expect(start(stale)).toHaveValue("2027-02-01");
  await expect(target(stale)).toHaveValue("2027-02-28");
  await target(stale).fill("2027-03-15");

  await target(page).fill("");
  await save(page).press("Enter");
  await expect(page.getByText("Project dates saved.")).toBeVisible();
  await save(stale).press("Enter");
  await expect(stale.getByRole("alert")).toHaveText(/project changed/);
  await expect(stale.getByText("Project dates saved.")).toHaveCount(0);

  await stale.reload();
  await open(stale);
  await expect(start(stale)).toHaveValue("2027-02-01");
  await expect(target(stale)).toHaveValue("");
});
