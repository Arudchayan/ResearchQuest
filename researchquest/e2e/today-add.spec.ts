import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

// The first Add must reach the button, wherever it has scrolled to: `addY` puts
// its centre just above the tab bar on a phone and near the edge on a desktop.
for (const [width, height, addY] of [[448, 600, 476], [1280, 400, 319]] as const) {
  for (const activation of ["pointer", "keyboard"] as const) {
    test(`first Add creates one Today task at ${width}px by ${activation}`, async ({ page, context }) => {
      await enableDemoMode(context);
      await page.setViewportSize({ width, height });
      await gotoDemoView(page, "/tasks");
      await page
        .getByRole("navigation", { name: "Primary" })
        .getByRole("link", { name: "Today", exact: true })
        .click();

      const today = page.getByRole("region", { name: "Today" });
      const add = today.getByRole("button", { name: "Add", exact: true });
      const title = `First task ${width} ${activation}`;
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
