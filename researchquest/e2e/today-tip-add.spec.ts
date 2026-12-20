import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

// #880: the Plan Today tip used to float over Today's Add button on narrow
// screens, so the first Add click hit the tip and created nothing.
// Each case scrolls Add's centre to `addY`, inside the band the floating
// shell tip used to cover (above the mobile tab bar on narrow screens).
for (const [width, height, addY] of [[448, 600, 476], [1280, 400, 319]] as const) {
  for (const activation of ["pointer", "keyboard"] as const) {
    test(`first Add creates one Today task with the tip visible at ${width}px by ${activation}`, async ({ page, context }) => {
      await enableDemoMode(context);
      await page.setViewportSize({ width, height });
      await gotoDemoView(page, "/tasks");
      await page
        .getByRole("navigation", { name: "Primary" })
        .getByRole("link", { name: "Today", exact: true })
        .click();

      const today = page.getByRole("region", { name: "Today" });
      const tip = page.getByRole("region", { name: "Workspace tip" });
      await expect(tip).toHaveCount(1);
      await expect(tip.getByText("Plan Today")).toBeVisible();

      const add = today.getByRole("button", { name: "Add", exact: true });
      const title = `Tip-safe task ${width} ${activation}`;
      await today.getByLabel("Add what you will do today").fill(title);
      const start = (await add.boundingBox())!;
      const delta = start.y + start.height / 2 - addY;
      if (delta > 0) {
        await page.mouse.move(start.x - 40, start.y + start.height / 2);
        await page.mouse.wheel(0, delta);
        await expect
          .poll(async () => Math.round((await add.boundingBox())!.y + start.height / 2))
          .toBeLessThanOrEqual(addY + 1);
      }
      const addBox = (await add.boundingBox())!;
      const hit = await page.evaluate(
        ({ x, y }) => document.elementFromPoint(x, y)?.closest("button")?.textContent?.trim() ?? null,
        { x: addBox.x + addBox.width / 2, y: addBox.y + addBox.height / 2 },
      );
      expect(hit).toBe("Add");
      if (await tip.isVisible()) {
        const tipBox = (await tip.boundingBox())!;
        const overlaps =
          tipBox.x < addBox.x + addBox.width &&
          addBox.x < tipBox.x + tipBox.width &&
          tipBox.y < addBox.y + addBox.height &&
          addBox.y < tipBox.y + tipBox.height;
        expect(overlaps).toBe(false);
      }

      if (activation === "pointer") {
        await page.mouse.click(addBox.x + addBox.width / 2, addBox.y + addBox.height / 2);
      } else {
        await add.focus();
        await page.keyboard.press("Enter");
      }

      await expect(today.getByRole("button", { name: `Open task: ${title}` })).toHaveCount(1);
      await expect(today.getByLabel("Add what you will do today")).toHaveValue("");
    });
  }
}

test("the Plan Today tip stays dismissible and does not float in the shell", async ({ page, context }) => {
  await enableDemoMode(context);
  await page.setViewportSize({ width: 448, height: 800 });
  await gotoDemoView(page, "/tasks");
  await page
    .getByRole("navigation", { name: "Primary" })
    .getByRole("link", { name: "Today", exact: true })
    .click();

  const tip = page.getByRole("region", { name: "Workspace tip" });
  await expect(tip).toHaveCount(1);
  await expect(page.getByRole("region", { name: "Today" }).getByRole("region", { name: "Workspace tip" })).toHaveCount(1);
  await tip.getByRole("button", { name: "Dismiss workspace tip" }).click();
  await expect(tip).toHaveCount(0);
});
