import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

test.beforeEach(async ({ context }) => {
  await enableDemoMode(context);
});

test("Related follows topic changes on the open paper and links each shared topic", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await gotoDemoView(page, "/papers/paper-0003");
  await page.getByRole("button", { name: "Open context panel" }).click();
  const related = page.getByRole("list", { name: /^Topics shared with/ });
  await expect(related.first()).toBeVisible();
  await expect(related.first().getByRole("link", { name: "Reproducible Science" })).toBeVisible();

  await page.getByRole("button", { name: "Remove Reproducible Science" }).click();
  await expect(related).toHaveCount(0);
  await expect(page.getByText("No related items found. Add topics to discover connections.")).toBeVisible();

  await page.getByRole("combobox", { name: "Add an existing topic" }).fill("Reproducible Science");
  await page.keyboard.press("Enter");
  await expect(related.first()).toBeVisible();
  await expect(page).toHaveURL(/\/papers\/paper-0003$/);

  await related.first().getByRole("link", { name: "Reproducible Science" }).click();
  await expect(page).toHaveURL(/\/topics\/topic-repro$/);
  await expect(page.getByRole("heading", { name: "Reproducible Science" }).first()).toBeVisible();
});
