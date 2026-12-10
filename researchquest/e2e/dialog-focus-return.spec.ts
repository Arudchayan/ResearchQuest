import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

test.beforeEach(async ({ context, page }) => {
  await context.addInitScript(() => {
    const add = document.addEventListener.bind(document);
    document.addEventListener = (type, listener, options) => {
      if (type === "open-shortcuts-help") document.documentElement?.setAttribute("data-shortcuts-listener-ready", "true");
      add(type, listener, options);
    };
  });
  await enableDemoMode(context);
  await gotoDemoView(page, "/tasks");
  await expect(page.locator("html")).toHaveAttribute("data-shortcuts-listener-ready", "true", { timeout: 20_000 });
});

async function rememberNextTab(page: Page, opener: Locator) {
  await opener.focus();
  await page.keyboard.press("Tab");
  await page.evaluate(() => document.activeElement?.setAttribute("data-904-next-tab", ""));
  await opener.focus();
}

async function waitForDialogFocus(dialog: Locator) {
  await expect.poll(() => dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true);
  await dialog.evaluate(() => new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  }));
}

async function pressEscape(page: Page, dialog: Locator) {
  const before = await dialog.evaluate((element) => ({
    dialogState: element.getAttribute("data-state"),
    focusInside: element.contains(document.activeElement),
    visibleTooltips: document.querySelectorAll('[role="tooltip"]').length,
  }));
  await page.evaluate(() => {
    window.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      const preventDefault = event.preventDefault.bind(event);
      const calls: string[] = [];
      event.preventDefault = () => {
        calls.push(new Error("Escape preventDefault").stack ?? "");
        preventDefault();
      };
      setTimeout(() => {
        document.documentElement.setAttribute("data-904-escape", JSON.stringify({
          prevented: event.defaultPrevented,
          calls,
        }));
      }, 0);
    }, { capture: true, once: true });
  });
  await page.keyboard.press("Escape");
  const trace = page.locator("html");
  await expect(trace).toHaveAttribute("data-904-escape", /.+/);
  console.log("RQ #904 Escape diagnostic", JSON.stringify({
    before,
    after: await dialog.evaluateAll((elements) => elements[0]?.getAttribute("data-state") ?? "unmounted"),
    event: await trace.getAttribute("data-904-escape"),
  }));
}

async function expectReturn(page: Page, dialog: Locator, opener: Locator) {
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.locator("[data-904-next-tab]")).toBeFocused();
}

for (const [label, title, close] of [
  ["Keyboard Shortcuts", /^Keyboard Shortcuts$/, "Close dialog"],
  ["Learn about XP and Levels", /XP|Level/i, "Close XP explanation"],
  ["User profile", /profile/i, "Close profile"],
  ["Data & Backup", "Data Management", "Close data management"],
  ["New Task", "New Task", "Cancel"],
] as const) {
  for (const dismiss of ["Escape", "button"] as const) {
    test(`${label} returns focus and next Tab after ${dismiss}`, async ({ page }) => {
      const opener = page.getByRole("button", { name: label, exact: true }).first();
      await rememberNextTab(page, opener);
      await page.keyboard.press("Enter");
      const dialog = page.getByRole("dialog", { name: title });
      await expect(dialog).toBeVisible();
      await waitForDialogFocus(dialog);
      if (dismiss === "Escape") await pressEscape(page, dialog);
      else await dialog.getByRole("button", { name: close, exact: true }).press("Enter");
      await expectReturn(page, dialog, opener);
    });
  }
}

for (const command of ["Data Management", "Keyboard Shortcuts"]) {
  test(`closing ${command} opened from Search returns to the original Search button`, async ({ page }) => {
    const opener = page.getByRole("button", { name: "Search or type a command" });
    await rememberNextTab(page, opener);
    await page.keyboard.press("Enter");
    const input = page.getByRole("combobox", { name: "Command Menu" });
    await input.fill(command);
    await expect(page.getByRole("option", { name: command === "Data Management" ? /^Data Management\.{3}$/ : /^Keyboard Shortcuts$/ })).toHaveAttribute("aria-selected", "true");
    await input.press("Enter");
    const dialog = page.getByRole("dialog", { name: command, exact: true });
    await expect(dialog).toBeVisible();
    await waitForDialogFocus(dialog);
    await expect(input).toHaveCount(0);
    await pressEscape(page, dialog);
    await expectReturn(page, dialog, opener);
  });
}

test("question-mark shortcut returns to the actual focused link", async ({ page }) => {
  const opener = page.getByRole("link", { name: "Today", exact: true });
  await rememberNextTab(page, opener);
  await page.keyboard.press("Shift+?");
  const dialog = page.getByRole("dialog", { name: "Keyboard Shortcuts" });
  await expect(dialog).toBeVisible();
  await waitForDialogFocus(dialog);
  await page.keyboard.press("Escape");
  await expectReturn(page, dialog, opener);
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

for (const index of [0, 1]) {
  for (const dismiss of ["Escape", "button"] as const) {
    test(`Cite Paper returns focus to opener ${index + 1} after ${dismiss}`, async ({ page }) => {
      await gotoDemoView(page, "/papers/paper-0007");
      const opener = page.getByRole("button", { name: /cite|citation/i }).nth(index);
      await rememberNextTab(page, opener);
      await page.keyboard.press("Enter");
      const dialog = page.getByRole("dialog", { name: "Cite Paper" });
      await expect(dialog).toBeVisible();
      await waitForDialogFocus(dialog);
      if (dismiss === "Escape") await pressEscape(page, dialog);
      else await dialog.getByRole("button", { name: "Close dialog" }).press("Enter");
      await expectReturn(page, dialog, opener);
    });
  }
}
