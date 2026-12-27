import { expect, test, type Page } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";
import { startWithEmptyInbox } from "./demoSeed";

async function openFeeds(page: Page, titles: string[]) {
  await gotoDemoView(page, "/tasks");
  await expect(page.getByRole("heading", { name: "Tasks", exact: true })).toBeVisible();
  await page.evaluate(async ({ modulePath, titles }) => {
    const { demoSupabase } = await import(modulePath);
    const { error } = await demoSupabase.from("feed_items").insert(
      titles.map((title) => ({
        id: title, user_id: "demo-user-0001", source_id: null, status: "new", type: "paper",
        title, payload: { submitted_via: "api" },
      })),
    );
    if (error) throw new Error(error.message);
  }, { modulePath: "/src/lib/demoSupabase.ts", titles });
  const library = page.getByRole("button", { name: "Library", exact: true });
  if (await library.isVisible()) await library.click();
  await page.getByRole("link", { name: "Feeds", exact: true }).click();
}

for (const viewport of [{ width: 1280, height: 800 }, { width: 360, height: 740 }]) {
  test(`Feeds pins, snoozes and dismisses with a reason at ${viewport.width}px`, async ({ page, context }) => {
    await page.setViewportSize(viewport);
    await enableDemoMode(context);
    await startWithEmptyInbox(context);
    await openFeeds(page, ["Pinned lead", "Later lead", "Dismissed lead"]);
    const inbox = page.getByRole("region", { name: "Feed items", exact: true });
    const card = (title: string) => inbox.getByRole("article", { name: title });
    await expect(card("Later lead")).toContainText("Sent through the API");

    // Keyboard: the pin keeps focus, because the card stays.
    const pin = inbox.getByRole("button", { name: "Pin Pinned lead" });
    await pin.focus();
    await page.keyboard.press("Enter");
    await expect(pin).toHaveAttribute("aria-pressed", "true");
    await expect(pin).toBeFocused();

    await inbox.getByRole("button", { name: "Triage details for Later lead" }).click();
    const dialog = page.getByRole("dialog", { name: "Triage details" });
    await dialog.getByLabel("Snooze until").fill("2999-01-01");
    await dialog.getByLabel("My note").fill("Wait for the camera-ready");
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await expect(card("Later lead")).toHaveCount(0);

    await inbox.getByRole("button", { name: "Triage details for Dismissed lead" }).click();
    await dialog.getByLabel("Reason for dismissing").selectOption("outside_scope");
    await dialog.getByRole("button", { name: "Archive with reason" }).click();
    await expect(card("Dismissed lead")).toHaveCount(0);

    const snoozed = page.getByRole("button", { name: "Snoozed", exact: true });
    await snoozed.focus();
    await page.keyboard.press("Enter");
    await expect(snoozed).toBeFocused();
    await expect(card("Later lead")).toContainText("Snoozed until");
    await expect(card("Later lead")).toContainText("My note: Wait for the camera-ready");

    await page.getByRole("button", { name: "Pinned", exact: true }).click();
    await expect(card("Pinned lead")).toBeVisible();
    await expect(inbox.getByRole("article")).toHaveCount(1);
    await page.getByRole("button", { name: "Pinned", exact: true }).click();

    await page.getByRole("group", { name: "Status" }).getByRole("button", { name: /^Archived/ }).click();
    await expect(card("Dismissed lead")).toContainText("Dismissed: Outside scope");
    await inbox.getByRole("button", { name: "Triage details for Dismissed lead" }).click();
    await dialog.getByLabel("Reason for dismissing").selectOption("already_considered");
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await expect(card("Dismissed lead")).toContainText("Dismissed: Already considered");

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `${process.env.RQ_SHOTS ?? "test-results"}/feeds-triage-${viewport.width}.png`, fullPage: true });
  });
}
