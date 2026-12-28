import { expect, test, type Page } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";
import { inspector, writeNote } from "./inspector";

async function selectPaper(page: Page) {
  await page.getByRole("button", { name: "Cite", exact: true }).click();
  const picker = page.getByRole("dialog", { name: "Insert Citation" });
  await picker.getByRole("button", { name: "Capture evidence clip" }).click();
  await picker.getByRole("option", { name: /Retrieval-Augmented Generation/ }).click();
  await expect(picker.getByRole("textbox", { name: "Excerpt" })).toBeFocused();
  return picker;
}

test("two clips keep their original version, exact locators and source links across reload", async ({ page, context }) => {
  await enableDemoMode(context);
  await gotoDemoView(page, "/notes/note-0006");
  await expect(page.getByRole("textbox", { name: "Note title" })).toHaveValue("Weekly reflection");
  const source = "https://example.invalid/paper(v1).pdf";
  for (const [locator, excerpt, anchor] of [
    ["Page 4", "The original result was four points.", "#page=4"],
    ["Figure 2", "The figure is from the original revision.", "#figure-2"],
  ]) {
    const picker = await selectPaper(page);
    await picker.getByRole("textbox", { name: "Excerpt" }).fill(excerpt ?? "");
    await picker.getByRole("textbox", { name: "Locator" }).fill(locator ?? "");
    await picker.getByRole("textbox", { name: "Source version" }).fill("preprint v1");
    await picker.getByRole("textbox", { name: "Source URL" }).fill(source + anchor);
    await picker.getByRole("button", { name: "Add clip to note" }).click();
    await expect(picker).toBeHidden();
  }
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await gotoDemoView(page, "/papers/paper-0001");
  const paper = inspector(page);
  await paper.getByRole("button", { name: "Edit paper" }).click();
  await paper.getByRole("textbox", { name: "Title" }).fill("Revised source title");
  await paper.getByRole("button", { name: "Save changes" }).click();
  await expect(paper.getByRole("heading", { name: "Revised source title" })).toBeVisible();

  // The Details editor cannot change source_url; simulate a changed library
  // record in the demo fixture only, before rehydrating the note.
  const newSource = "https://example.invalid/paper(v7).pdf";
  await page.evaluate((url) => {
    const key = "rq_demo_tables_v1";
    const raw = localStorage.getItem(key);
    if (!raw) throw new Error("Persisted demo tables were not found");
    const tables = JSON.parse(raw);
    const record = tables.papers.find((entry: { id: string }) => entry.id === "paper-0001");
    if (!record) throw new Error("Demo paper was not found");
    record.source_url = url;
    localStorage.setItem(key, JSON.stringify(tables));
  }, newSource);
  await gotoDemoView(page, "/papers/paper-0001");
  await expect(paper.getByRole("link", { name: "example.invalid" })).toHaveAttribute("href", newSource);

  await gotoDemoView(page, "/notes/note-0006");
  const linkedIds = await page.evaluate(() => {
    const tables = JSON.parse(localStorage.getItem("rq_demo_tables_v1") ?? "{}");
    return tables.notes.find((note: { id: string }) => note.id === "note-0006")?.linked_entity_ids;
  });
  expect(linkedIds).toEqual(["paper-0001"]);
  await page.getByRole("radio", { name: "Preview", exact: true }).click();
  await expect(page.getByText("#page", { exact: true })).toHaveCount(0);
  await expect(page.getByText("#figure", { exact: true })).toHaveCount(0);
  const clipSource = page.getByRole("link", { name: /Retrieval-Augmented Generation/ });
  await expect(clipSource).toHaveCount(2);
  await expect(page.locator(".prose").getByText(/Link not verified to match this version/)).toHaveCount(2);
  await expect(clipSource.nth(0)).toHaveAttribute("href", source + "#page=4");
  await expect(clipSource.nth(1)).toHaveAttribute("href", source + "#figure-2");
  await expect(page.locator(".prose").getByText(/Locator: Page 4 · Version noted at capture: preprint v1/)).toBeVisible();
  await expect(page.locator(".prose").getByText(/Locator: Figure 2 · Version noted at capture: preprint v1/)).toBeVisible();
  await expect(page.locator("blockquote").filter({ hasText: "The original result was four points." })).toHaveCount(1);
  await context.route("https://example.invalid/**", (route) =>
    route.fulfill({ contentType: "text/plain", body: "Synthetic source fixture" }));
  await clipSource.nth(1).click();
  await expect(page).toHaveURL(source + "#figure-2");
});

test("a clip that exceeds the note limit leaves both the body and paper links unchanged", async ({ page, context }) => {
  await enableDemoMode(context);
  await gotoDemoView(page, "/notes/note-0006");
  await expect(page.getByRole("textbox", { name: "Note title" })).toHaveValue("Weekly reflection");
  await writeNote(page.locator(".cm-content"), ("x".repeat(999) + "\n").repeat(99) + "x".repeat(980));
  await expect.poll(() => page.evaluate(() => {
    const tables = JSON.parse(localStorage.getItem("rq_demo_tables_v1") ?? "{}");
    return tables.notes?.find((entry: { id: string }) => entry.id === "note-0006")?.markdown_body.length;
  })).toBe(99_980);
  const picker = await selectPaper(page);
  await picker.getByRole("textbox", { name: "Excerpt" }).fill("This should not fit.");
  await picker.getByRole("textbox", { name: "Locator" }).fill("Page 4");
  await picker.getByRole("textbox", { name: "Source version" }).fill("v1");
  await picker.getByRole("button", { name: "Add clip to note" }).click();
  await expect(picker.getByRole("alert")).toContainText("This clip does not fit");
  await expect(picker.getByRole("textbox", { name: "Excerpt" })).toHaveValue("This should not fit.");
  await page.reload();
  const persisted = await page.evaluate(() => {
    const tables = JSON.parse(localStorage.getItem("rq_demo_tables_v1") ?? "{}");
    const note = tables.notes.find((entry: { id: string }) => entry.id === "note-0006");
    return { bodyLength: note.markdown_body.length, linked: note.linked_entity_ids };
  });
  expect(persisted).toEqual({ bodyLength: 99_980, linked: [] });
});
