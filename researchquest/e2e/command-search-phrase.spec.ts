import { expect, test } from "@playwright/test";
import { buildDemoTables } from "../src/lib/demoData";
import { enableDemoMode, gotoDemoView } from "./a11y";

test("quoted workspace search waits for closing quotes and matches whole words", async ({ page, context, isMobile }) => {
  const tables = buildDemoTables();
  const note = tables.notes[0];
  tables.notes.unshift(
    { ...note, id: "phrase-exact", title: "Observation log", markdown_body: "The (field note) is filed." },
    { ...note, id: "phrase-embedded", title: "battlefield notebook", markdown_body: "" },
    { ...note, id: "phrase-hyphen", title: "Follow-up memo", markdown_body: "The field-note is filed." },
  );
  await enableDemoMode(context);
  await context.addInitScript((seed) => localStorage.setItem("rq_demo_tables_v1", seed), JSON.stringify(tables));
  await gotoDemoView(page, "/tasks");

  await page.getByRole("button", { name: isMobile ? "Open search" : "Search or type a command" }).click();
  const input = page.getByRole("combobox", { name: "Command Menu" });
  const dialog = page.getByRole("dialog").filter({ has: input });
  await input.fill('"field note');
  await expect(input).toHaveAttribute("aria-invalid", "true");
  await expect(dialog.getByText("Close the quotation mark to search for an exact phrase.")).toBeVisible();
  await expect(dialog.getByText("No results found.")).toHaveCount(0);

  await input.fill('"field note"');
  await expect(dialog.getByRole("option", { name: /Observation log/ })).toBeVisible();
  await expect(dialog.getByText("Searching your workspace…")).toHaveCount(0);
  await expect(dialog.getByRole("option", { name: /battlefield notebook|Follow-up memo/ })).toHaveCount(0);

  await input.fill('"field-note"');
  await expect(dialog.getByRole("option", { name: /Follow-up memo/ })).toBeVisible();
  await expect(dialog.getByText("Searching your workspace…")).toHaveCount(0);
  await expect(dialog.getByRole("option", { name: /Observation log/ })).toHaveCount(0);
});
