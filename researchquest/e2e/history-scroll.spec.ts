import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

test("Back and Forward restore the main scroll position of each history entry", async ({ page, context }) => {
  await page.setViewportSize({ width: 1280, height: 560 });
  await enableDemoMode(context);
  await context.route("**/*", (route) => new URL(route.request().url()).hostname === "127.0.0.1"
    ? route.continue() : route.abort());
  await gotoDemoView(page, "/feeds");
  const main = page.locator("#main-content");
  const navigation = page.getByRole("navigation", { name: "Primary" });

  const read = () => main.evaluate(node => Math.round(node.scrollTop));
  const scroll = async (top: number) => {
    await expect.poll(() => main.evaluate(node => node.scrollHeight - node.clientHeight)).toBeGreaterThan(top);
    await main.evaluate((node, offset) => { node.scrollTop = offset; }, top);
    await expect.poll(read).toBe(top);
  };

  await expect(main.getByRole("heading", { name: "Feeds", exact: true })).toBeVisible();
  await scroll(170);
  await navigation.getByRole("link", { name: "Today", exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect.poll(read).toBe(0);
  await scroll(110);

  await navigation.getByRole("link", { name: "Feeds", exact: true }).click();
  await expect(main.getByRole("heading", { name: "Feeds", exact: true })).toBeVisible();
  await expect.poll(read).toBe(0);
  await scroll(250);

  await page.goBack();
  await expect.poll(read).toBe(110);
  await page.goBack();
  await expect.poll(read).toBe(170);
  await page.goForward();
  await expect.poll(read).toBe(110);
  await page.goForward();
  await expect.poll(read).toBe(250);
});
