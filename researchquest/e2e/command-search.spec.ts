import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

test("finds a note by a phrase inside its body and opens it from search", async ({ page, context, isMobile }) => {
  await enableDemoMode(context);
  let releaseSearch!: () => void;
  const waitForFirstClick = new Promise<void>((resolve) => { releaseSearch = resolve; });
  await page.route("**/src/components/layout/CommandPaletteIndex.tsx", async (route) => {
    await waitForFirstClick;
    await route.continue();
  });
  await gotoDemoView(page, "/tasks");
  await expect(page.getByRole("heading", { name: "Task Manager" })).toBeVisible();
  const search = page.getByRole("button", {
    name: isMobile ? "Open search" : "Search or type a command",
    exact: true,
  });
  try {
    await search.click();
    await expect(page.getByText("Opening search…")).toBeVisible();
  } finally {
    releaseSearch();
  }
  const input = page.getByRole("combobox", { name: "Command Menu" });
  await input.fill("jointly");

  const result = page.getByRole("option", { name: /RAG design notes.*jointly/i });
  await expect(result).toBeVisible();
  if (isMobile) {
    await result.tap();
  } else {
    await input.press("End");
    await expect(result).toHaveAttribute("aria-selected", "true");
    await input.press("Enter");
  }
  await expect(page).toHaveURL(/\/notes\/note-0001$/);
  await expect(page.getByRole("textbox", { name: "Note title" })).toHaveValue("RAG design notes");
});
