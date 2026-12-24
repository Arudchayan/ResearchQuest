import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

declare global {
  interface Window {
    liveText: string[];
  }
}

test("a short Focus run with every alert off is announced once, without ticks", async ({ page, context }) => {
  await enableDemoMode(context);
  await page.clock.install({ time: new Date("2026-06-15T12:00:00") });
  await gotoDemoView(page, "/focus");
  await page.getByLabel("Focus without an entity").fill("Read one paper");
  await page.getByRole("button", { name: "Use", exact: true }).click();
  await page.getByText("Timer preferences").click();
  await page.getByRole("button", { name: "Sound on" }).click();
  await page.getByRole("button", { name: "Notifications on" }).click();
  await page.getByRole("textbox", { name: "Custom duration" }).fill("1");
  await page.getByRole("button", { name: "Apply" }).click();

  // Record every change a screen reader would be offered.
  await page.evaluate(() => {
    window.liveText = [];
    new MutationObserver((records) => {
      for (const { target, addedNodes } of records) {
        const element = target instanceof Element ? target : target.parentElement;
        if (!element?.closest("[aria-live], [role=status], [role=alert]")) continue;
        const nodes = addedNodes.length ? [...addedNodes] : [target];
        window.liveText.push(nodes.map((node) => node.textContent).join(" "));
      }
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  const spoken = () => page.evaluate(() => window.liveText);

  await page.getByRole("button", { name: "Start focus", exact: true }).click();
  await page.clock.runFor(10_000);
  expect((await spoken()).join("|")).not.toMatch(/\d\d:\d\d/);
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await expect.poll(async () => (await spoken()).join("|")).toContain("Focus session paused");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.clock.runFor(51_000);

  await expect(page.getByText("Session recorded")).toBeVisible();
  await expect(page.getByText("Focus session complete!")).toHaveCount(1);
  const all = await spoken();
  expect(all.filter((text) => text.includes("Focus session complete!"))).toHaveLength(1);
  expect(all.join("|")).not.toMatch(/\d\d:\d\d/);
});
