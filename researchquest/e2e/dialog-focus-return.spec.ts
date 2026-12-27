import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";
import { accountButton, chooseAccount, searchButton } from "./shell";
import { inspector } from "./inspector";

test.beforeEach(async ({ context, page }) => {
  await context.addInitScript(() => {
    const add = document.addEventListener.bind(document);
    document.addEventListener = (type: string, listener: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions) => {
      if (type === "open-shortcuts-help") document.documentElement?.setAttribute("data-shortcuts-listener-ready", "true");
      add(type, listener, options);
    };
  });
  await enableDemoMode(context);
  await gotoDemoView(page, "/tasks");
  await expect(page.locator("html")).toHaveAttribute("data-shortcuts-listener-ready", "true", { timeout: 20_000 });
});

async function rememberNextTab(page: Page, opener: Locator, key = "Tab") {
  await opener.focus();
  await page.keyboard.press(key);
  await page.evaluate(() => document.activeElement?.setAttribute("data-904-next-tab", ""));
  await opener.focus();
}

async function waitForDialogFocus(dialog: Locator) {
  await expect.poll(() => dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true);
  await dialog.evaluate(() => new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  }));
}

async function expectReturn(page: Page, dialog: Locator, opener: Locator, key = "Tab") {
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
  await page.keyboard.press(key);
  await expect(page.locator("[data-904-next-tab]")).toBeFocused();
}

for (const [label, title, close] of [
  ["New task", "New task", "Cancel"],
] as const) {
  for (const dismiss of ["Escape", "button"] as const) {
    test(`${label} returns focus and next Tab after ${dismiss}`, async ({ page }) => {
      const opener = page.getByRole("button", { name: label, exact: true }).first();
      await rememberNextTab(page, opener);
      await page.keyboard.press("Enter");
      const dialog = page.getByRole("dialog", { name: title });
      await expect(dialog).toBeVisible();
      await waitForDialogFocus(dialog);
      if (dismiss === "Escape") await page.keyboard.press("Escape");
      else await dialog.getByRole("button", { name: close, exact: true }).press("Enter");
      await expectReturn(page, dialog, opener);
    });
  }
}

for (const command of ["Data Management", "Keyboard shortcuts"]) {
  test(`closing ${command} opened from Search returns to the original Search button`, async ({ page }) => {
    const opener = searchButton(page);
    await rememberNextTab(page, opener);
    await page.keyboard.press("Enter");
    const input = page.getByRole("combobox", { name: "Command Menu" });
    await input.fill(command);
    await expect(page.getByRole("option", { name: command === "Data Management" ? /^Data Management\.{3}$/ : /^Keyboard shortcuts$/ })).toHaveAttribute("aria-selected", "true");
    await input.press("Enter");
    const dialog = page.getByRole("dialog", { name: command, exact: true });
    await expect(dialog).toBeVisible();
    await waitForDialogFocus(dialog);
    await expect(input).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expectReturn(page, dialog, opener);
  });
}

for (const [item, title, close] of [
  ["Keyboard shortcuts", /^Keyboard shortcuts$/, "Close dialog"],
  ["Profile", /profile/i, "Close dialog"],
  ["Data and backup", "Data Management", "Close data management"],
] as const) {
  for (const dismiss of ["Escape", "button"] as const) {
    test(`${item} returns to the account menu and next Tab after ${dismiss}`, async ({ page }) => {
      const opener = accountButton(page);
      await rememberNextTab(page, opener);
      await chooseAccount(page, item, { keyboard: true });
      const dialog = page.getByRole("dialog", { name: title });
      await expect(dialog).toBeVisible();
      await waitForDialogFocus(dialog);
      if (dismiss === "Escape") await page.keyboard.press("Escape");
      else await dialog.getByRole("button", { name: close, exact: true }).press("Enter");
      await expectReturn(page, dialog, opener);
    });
  }
}

test("question-mark shortcut returns to the actual focused link", async ({ page }) => {
  const opener = page.getByRole("link", { name: "Today", exact: true });
  await rememberNextTab(page, opener);
  await page.keyboard.press("Shift+?");
  const dialog = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect(dialog).toBeVisible();
  await waitForDialogFocus(dialog);
  await page.keyboard.press("Escape");
  await expectReturn(page, dialog, opener);
});

test.use({ trace: "retain-on-failure" });

test.describe("nested Cite Paper Escape", () => {
  test.use({ viewport: { width: 1363, height: 936 } });

  test("first Escape closes only Cite paper and restores its opener", async ({ page }) => {
    test.setTimeout(120_000);
    for (let attempt = 0; attempt < 16; attempt++) {
      const pointer = attempt % 2 === 0;
      const fast = attempt % 4 < 2;
      await test.step(`attempt ${attempt + 1}: ${pointer ? "pointer" : "keyboard"}, ${fast ? "fast" : "focused"}`, async () => {
        await gotoDemoView(page, "/papers/paper-0007");
        const details = inspector(page);
        await expect(details).toBeVisible();
        const opener = details.getByRole("button", { name: "Cite paper", exact: true });
        await rememberNextTab(page, opener);
        if (pointer) await opener.click();
        else await page.keyboard.press("Enter");
        const cite = page.getByRole("dialog", { name: "Cite paper", exact: true });
        if (!fast) {
          await expect(cite).toBeVisible();
          await waitForDialogFocus(cite);
        } else {
          // Confirm the layer has mounted, without intentionally waiting for autofocus.
          await expect(cite).toBeAttached();
        }
        await page.keyboard.press("Escape");
        try {
          await expect(cite).toBeHidden();
          await expect(details).toBeVisible();
          await expect(opener).toBeFocused();
          await page.keyboard.press("Tab");
          await expect(page.locator("[data-904-next-tab]")).toBeFocused();
        } catch (error) {
          const state = await page.evaluate(() => ({
            path: location.pathname,
            focus: document.activeElement?.getAttribute("aria-label")
              ?? document.activeElement?.textContent?.trim().slice(0, 80),
            dialogs: Array.from(document.querySelectorAll('[role="dialog"]'), el => ({
              title: document.getElementById(el.getAttribute("aria-labelledby") ?? "")?.textContent,
              state: el.getAttribute("data-state"),
            })),
            tooltips: document.querySelectorAll('[role="tooltip"]').length,
          }));
          console.error("904 first Escape failure", JSON.stringify({ attempt: attempt + 1, pointer, fast, ...state }));
          throw error;
        }
      });
    }
  });
});

test("mobile Library Escape returns to Library and preserves the preceding Tab stop", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const opener = page.getByRole("button", { name: "Library", exact: true });
  await opener.focus();
  await page.keyboard.press("Shift+Tab");
  await page.evaluate(() => document.activeElement?.setAttribute("data-904-previous-tab", ""));
  await opener.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Library", exact: true });
  await expect(dialog).toBeVisible();
  await waitForDialogFocus(dialog);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(page.locator("[data-904-previous-tab]")).toBeFocused();
});

test("Cite paper returns focus to its opener", async ({ page }) => {
  await gotoDemoView(page, "/papers/paper-0007");
  const opener = page.getByRole("button", { name: "Cite paper", exact: true });
  await rememberNextTab(page, opener);
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Cite paper" });
  await expect(dialog).toBeVisible();
  await waitForDialogFocus(dialog);
  await dialog.getByRole("button", { name: "Close dialog" }).press("Enter");
  await expectReturn(page, dialog, opener);
});

test("Escape dismisses Keyboard Shortcuts before the underlying profile", async ({ page }) => {
  const opener = accountButton(page);
  await chooseAccount(page, "Profile", { keyboard: true });
  const profile = page.getByRole("dialog", { name: /profile/i });
  await expect(profile).toBeVisible();
  await waitForDialogFocus(profile);

  const profileClose = profile.getByRole("button", { name: "Close dialog" });
  await profileClose.focus();
  await page.keyboard.press("Shift+?");
  const shortcuts = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect(shortcuts).toBeVisible();
  await waitForDialogFocus(shortcuts);

  await page.keyboard.press("Escape");
  await expect(shortcuts).toBeHidden();
  await expect(profile).toBeVisible();
  await expect(profileClose).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(profile).toBeHidden();
  await expect(opener).toBeFocused();
});

for (const dismiss of ["Escape", "Close", "Back to papers"] as const) {
  test(`An open paper returns focus to its row and tab order after ${dismiss}`, async ({ page }) => {
    await page.setViewportSize(dismiss === "Back to papers"
      ? { width: 390, height: 844 }
      : { width: 1363, height: 936 });
    await gotoDemoView(page, "/papers");
    const opener = page.getByRole("button", { name: /^Open paper: ReAct:/ });
    const dialog = inspector(page);
    await expect(opener).toBeVisible();
    // The list is one tab stop and the last on the page, so its neighbour is behind it.
    await rememberNextTab(page, opener, "Shift+Tab");
    await opener.press("Enter");
    await expect(dialog).toBeVisible();
    await waitForDialogFocus(dialog);
    if (dismiss === "Back to papers") {
      // A role locator normally excludes hidden content; inspect the mounted button directly.
      const hiddenOpener = page.locator('button[aria-label^="Open paper: ReAct:"]');
      await expect(hiddenOpener).toBeAttached();
      await expect(hiddenOpener).toBeHidden();
      await hiddenOpener.evaluate((button: HTMLButtonElement) => button.focus());
      await expect(hiddenOpener).not.toBeFocused();
    }
    if (dismiss === "Escape") await page.keyboard.press("Escape");
    else await dialog.getByRole("button", { name: dismiss, exact: true }).press("Enter");
    await expectReturn(page, dialog, opener, "Shift+Tab");
  });
}
