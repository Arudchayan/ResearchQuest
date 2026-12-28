import type { Page } from "@playwright/test";
import { expect, test } from "./demoNetwork";
import { enableDemoMode, gotoDemoView } from "./a11y";

const invalidPath = "/topics/fixture/extra";
const main = (page: Page) => page.locator("#main-content");
const recovery = (page: Page) => main(page).getByRole("heading", { name: "Page Not Found" });

async function invalidLink(page: Page) {
  await page.evaluate((path) => {
    const link = document.createElement("a");
    link.href = path;
    link.textContent = "Malformed route fixture";
    link.dataset.testid = "malformed-route-fixture";
    document.getElementById("main-content")?.append(link);
  }, invalidPath);
  await page.getByTestId("malformed-route-fixture").focus();
  await page.keyboard.press("Enter");
  await expect(recovery(page)).toBeVisible();
  await expect(page).toHaveURL(/\/topics\/fixture\/extra$/);
  await expect(main(page)).toBeFocused();
}

async function chooseFromSidebar(page: Page, name: string, mobile: boolean) {
  if (mobile) await page.getByRole("button", { name: "Library", exact: true }).click();
  const nav = mobile ? page.getByRole("dialog", { name: "Library" }) : page.getByRole("complementary", { name: "Sidebar" });
  await nav.getByRole("link", { name, exact: true }).click();
}

for (const [name, viewport] of [
  ["desktop", { width: 1280, height: 800 }],
  ["phone", { width: 390, height: 844 }],
] as const) {
  test.describe(name, () => {
    test.use({ viewport });
    test("malformed workspace route preserves chrome, address and same document across recovery", async ({ page, context }) => {
      await enableDemoMode(context);
      await gotoDemoView(page, "/tasks");
      await expect(main(page).getByRole("heading", { name: "Task Manager", exact: true })).toBeVisible();
      await page.getByTestId("app-shell").evaluate(el => { el.setAttribute("data-recovery-fixture", "same-shell"); });
      await invalidLink(page);
      await expect(page).toHaveTitle(/Page not found \| ResearchQuest/);
      await expect(main(page)).toContainText(invalidPath);
      await expect(main(page).getByRole("heading", { name: "Task Manager", exact: true })).toHaveCount(0);
      await expect(page.getByTestId("right-panel")).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Quick add" })).toHaveCount(0);
      await expect(page.locator('nav[aria-label="Primary"] [aria-current="page"]')).toHaveCount(0);
      await expect(page.getByTestId("app-shell")).toHaveAttribute("data-recovery-fixture", "same-shell");

      await chooseFromSidebar(page, "Papers", name === "phone");
      await expect(page).toHaveURL(/\/papers$/);
      await expect(recovery(page)).toHaveCount(0);
      await expect(page.getByTestId("app-shell")).toHaveAttribute("data-recovery-fixture", "same-shell");
      await expect(page).toHaveTitle(/Papers \| ResearchQuest/);

      await page.goBack();
      await expect(recovery(page)).toBeVisible();
      await expect(page).toHaveURL(/\/topics\/fixture\/extra$/);
      await expect(page.locator('nav[aria-label="Primary"] [aria-current="page"]')).toHaveCount(0);
      await page.goBack();
      await expect(main(page).getByRole("heading", { name: "Task Manager", exact: true })).toBeVisible();
      await page.goForward();
      await expect(recovery(page)).toBeVisible();
      await page.goForward();
      await expect(page).toHaveURL(/\/papers$/);
      await expect(recovery(page)).toHaveCount(0);
      await expect(page.getByTestId("app-shell")).toHaveAttribute("data-recovery-fixture", "same-shell");
    });

    test("Back to a malformed route cancels the stale discard portal without deleting the draft", async ({ page, context }) => {
      await enableDemoMode(context);
      await gotoDemoView(page, invalidPath);
      await expect(recovery(page)).toBeVisible();
      await chooseFromSidebar(page, "Notes", name === "phone");
      await page.getByRole("button", { name: "New note", exact: true }).first().click();
      const draft = page.getByRole("form", { name: "New note draft" });
      const title = draft.getByLabel("Title", { exact: true });
      await title.fill("Synthetic unsaved draft");
      await draft.getByLabel("Content (Markdown)").fill("Keep these draft bytes.");
      await draft.getByRole("button", { name: "Cancel", exact: true }).click();
      const confirm = page.getByRole("alertdialog", { name: "Discard draft" });
      await expect(confirm).toBeVisible();
      await page.goBack();
      await expect(page).toHaveURL(/\/topics\/fixture\/extra$/);
      await expect(confirm).toHaveCount(0);
      await expect(recovery(page)).toBeVisible();
      await expect.poll(() => page.evaluate(() => document.body.style.pointerEvents)).not.toBe("none");
      await expect(page.getByRole("button", { name: "Go to Today" })).toBeEnabled();
      await page.goForward();
      await expect(page).toHaveURL(/\/notes$/);
      await expect(confirm).toHaveCount(0);
      await expect(title).toHaveValue("Synthetic unsaved draft");
      await expect(draft.getByLabel("Content (Markdown)")).toHaveValue("Keep these draft bytes.");
    });

    test("running workspace state survives recovery: paused Focus remains mounted and resumes its view on Back", async ({ page, context }) => {
      await enableDemoMode(context);
      await gotoDemoView(page, "/tasks");
      await page.getByRole("button", { name: "Open in Focus: Read RAG paper and capture three takeaways" }).click();
      await page.getByRole("button", { name: "Start focus", exact: true }).click();
      await page.getByRole("button", { name: "Pause", exact: true }).click();
      const resume = page.getByRole("button", { name: "Continue", exact: true });
      await expect(resume).toBeVisible();
      await resume.evaluate(el => { el.setAttribute("data-focus-recovery-fixture", "same-paused-control"); });
      await invalidLink(page);
      const marker = page.locator("[data-focus-recovery-fixture]");
      await expect(marker).toHaveCount(1);
      await expect(marker).toBeHidden();
      expect(await marker.evaluate(el => Boolean(el.closest("[hidden][inert]")))).toBeTruthy();
      await page.goBack();
      await expect(page).toHaveURL(/\/focus$/);
      await expect(resume).toBeVisible();
      await expect(resume).toHaveAttribute("data-focus-recovery-fixture", "same-paused-control");
    });

    test("direct invalid URL recovers and already-mounted Notes remain hidden, inert and retained", async ({ page, context }) => {
      await enableDemoMode(context);
      await gotoDemoView(page, invalidPath);
      await expect(recovery(page)).toBeVisible();
      await expect(page).toHaveURL(/\/topics\/fixture\/extra$/);
      await chooseFromSidebar(page, "Notes", name === "phone");
      await expect(page).toHaveURL(/\/notes$/);
      const notes = main(page).getByRole("heading", { name: "Notes", exact: true });
      await expect(notes).toBeAttached();
      await notes.evaluate(el => { el.setAttribute("data-notes-recovery-fixture", "retained"); });
      await invalidLink(page);
      const marker = page.locator("[data-notes-recovery-fixture]");
      await expect(marker).toHaveCount(1);
      await expect(marker).toBeHidden();
      expect(await marker.evaluate(el => Boolean(el.closest("[hidden][inert]")))).toBeTruthy();
      await page.goBack();
      await expect(page).toHaveURL(/\/notes$/);
      await expect(marker).toHaveCount(1);
      // The address changes first; the view follows once it is ready to show.
      await expect.poll(() => marker.evaluate(el => Boolean(el.closest("[hidden][inert]")))).toBe(false);
      await expect(recovery(page)).toHaveCount(0);
    });
  });
}

test("an unauthenticated malformed route does not expose workspace chrome", async ({ page }) => {
  await page.goto(invalidPath, { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("link", { name: "Use demo workspace" })).toBeVisible();
  await expect(page.getByTestId("app-shell")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Page Not Found" })).toHaveCount(0);
});
