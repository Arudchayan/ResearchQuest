import { expect, test, type Locator } from "@playwright/test";

import { enableDemoMode, gotoDemoView } from "./a11y";
import { inspector } from "./inspector";

test.use({ viewport: { width: 390, height: 700 }, hasTouch: true });

test("on a phone a message leaves Save, Cancel and the tabs uncovered", async ({ context, page }) => {
  await enableDemoMode(context);
  await gotoDemoView(page, "/papers/paper-0001");
  const paper = inspector(page);
  await paper.getByRole("button", { name: "Edit paper" }).click();
  await paper.getByRole("textbox", { name: "Title" }).fill("A new title");
  await paper.getByRole("button", { name: "Save changes" }).click();
  const message = page.locator("[data-sonner-toast]").filter({ hasText: "Paper saved" });
  await expect(message).toBeVisible();
  await message.hover();
  await paper.getByRole("button", { name: "Edit paper" }).click();

  const covered = async (control: Locator) => {
    const [a, b] = [(await message.boundingBox())!, (await control.boundingBox())!];
    return a.y < b.y + b.height && b.y < a.y + a.height;
  };
  for (const control of [
    paper.getByRole("button", { name: "Save changes" }),
    paper.getByRole("button", { name: "Cancel" }),
    page.getByRole("navigation", { name: "Primary" }),
  ]) await expect.poll(() => covered(control)).toBe(false);
});
