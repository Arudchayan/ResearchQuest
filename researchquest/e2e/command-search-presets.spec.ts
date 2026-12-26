import { expect, test } from "./demoNetwork";
import { buildDemoTables } from "../src/lib/demoData";
import { enableDemoMode, gotoDemoView } from "./a11y";

test("saved Methods review reruns current scoped data after reload and can be deleted", async ({ page, context, isMobile }) => {
  const tables = buildDemoTables();
  tables.papers.unshift({
    ...tables.papers[0], id: "preset-paper", title: "Methods initial paper", publication_date: "2021-01-01",
    abstract: "", doi: null,
  });
  tables.notes.unshift({ ...tables.notes[0], id: "preset-note", title: "Methods unrelated note", markdown_body: "" });
  await enableDemoMode(context);
  await context.addInitScript(seed => {
    if (!localStorage.getItem("rq_demo_tables_v1")) localStorage.setItem("rq_demo_tables_v1", seed);
  }, JSON.stringify(tables));
  await gotoDemoView(page, "/tasks");

  const open = async (target = page) => {
    await target.getByRole("button", { name: isMobile ? "Open search" : "Search or type a command" }).click();
    const input = target.getByRole("combobox", { name: "Command Menu" });
    const dialog = target.getByRole("dialog").filter({ has: input });
    await expect(input).toBeVisible();
    return { input, dialog };
  };
  let { input, dialog } = await open();
  await input.fill("Methods");
  await dialog.getByRole("combobox", { name: "Search scope type" }).selectOption("paper");
  await dialog.getByRole("textbox", { name: "Published from year" }).fill("2020");
  await expect(dialog.getByRole("option", { name: /Methods initial paper/ })).toBeVisible();
  await expect(dialog.getByRole("option", { name: /Methods unrelated note/ })).toHaveCount(0);
  await dialog.getByText("Saved searches", { exact: true }).click();
  await dialog.getByRole("textbox", { name: "New saved search name" }).fill("Methods review");
  await dialog.getByRole("button", { name: "Save search" }).click();
  await expect(dialog.getByText("Search saved.")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  await page.evaluate(() => {
    const data = JSON.parse(localStorage.getItem("rq_demo_tables_v1") ?? "{}");
    const paper = data.papers.find((row: { id: string }) => row.id === "preset-paper");
    paper.title = "Methods updated paper";
    localStorage.setItem("rq_demo_tables_v1", JSON.stringify(data));
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.locator("#main-content")).toBeVisible();
  ({ input, dialog } = await open());
  await dialog.getByText("Saved searches", { exact: true }).click();
  await dialog.getByRole("combobox", { name: "Saved search" }).selectOption({ label: "Methods review" });
  await dialog.getByRole("button", { name: "Run", exact: true }).click();
  await expect(input).toHaveValue("Methods");
  await expect(dialog.getByRole("combobox", { name: "Search scope type" })).toHaveValue("paper");
  await expect(dialog.getByRole("textbox", { name: "Published from year" })).toHaveValue("2020");
  await expect(dialog.getByRole("option", { name: /Methods updated paper/ })).toBeVisible();
  await expect(dialog.getByRole("option", { name: /Methods initial paper|Methods unrelated note/ })).toHaveCount(0);
  // Tab B replaces the chosen preset's label. A must not silently retarget
  // an earlier selection to the new object, even after both storage events.
  const second = await context.newPage();
  await gotoDemoView(second, "/tasks");
  const b = await open(second);
  await b.dialog.getByText("Saved searches", { exact: true }).click();
  await b.dialog.getByRole("combobox", { name: "Saved search" }).selectOption({ label: "Methods review" });
  await b.dialog.getByRole("button", { name: "Delete", exact: true }).click();
  await b.input.fill("replacement query");
  await b.dialog.getByRole("textbox", { name: "New saved search name" }).fill("Methods review");
  await b.dialog.getByRole("button", { name: "Save search" }).click();
  await expect(dialog.locator("select[aria-label='Saved search'] option", { hasText: "Methods review" })).toHaveCount(1);
  await expect(dialog.getByRole("combobox", { name: "Saved search" })).toHaveValue("");
  await expect(dialog.getByRole("button", { name: "Run", exact: true })).toBeDisabled();
  await expect(dialog.getByRole("button", { name: "Delete", exact: true })).toBeDisabled();
  await dialog.getByRole("combobox", { name: "Saved search" }).selectOption({ label: "Methods review" });
  await dialog.getByRole("button", { name: "Run", exact: true }).click();
  await expect(input).toHaveValue("replacement query");
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(dialog.getByText("Saved search deleted.")).toBeVisible();
  await expect(dialog.getByRole("combobox", { name: "Saved search" }).locator("option")).toHaveCount(1);
  await second.close();
});
