import type { Locator, Page } from "@playwright/test";

/** The account menu: a row at the foot of the sidebar, an initial in the header below 1024px. */
export function accountButton(page: Page): Locator {
  return page.getByRole("button", { name: /^Account$|, account\b/ }).filter({ visible: true });
}

type AccountItem = "Profile" | "Insights" | "Keyboard shortcuts" | "Data and backup" | "API access" | "Exit demo" | "Sign out";

/** Opens the account menu and picks an item, with the pointer or the keyboard. */
export async function chooseAccount(page: Page, item: AccountItem, { keyboard = false } = {}) {
  const choice = page.getByRole("menuitem", { name: item });
  if (keyboard) {
    await accountButton(page).press("Enter");
    await choice.press("Enter");
  } else {
    await accountButton(page).click();
    await choice.click();
  }
}

/** Opens the command palette, in the sidebar or the mobile header. */
export function searchButton(page: Page): Locator {
  return page.getByRole("button", { name: "Search or jump to" }).filter({ visible: true });
}
