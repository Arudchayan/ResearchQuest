import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

const source = "# Étude – 研究 🧪\n\n- first item\n- second item\n\n```python\nprint('héllo')\n```\n";

test.beforeEach(async ({ context }) => {
  await enableDemoMode(context);
});

test("imports a Markdown file through a preview that writes nothing until confirmed", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 844 });
  await gotoDemoView(page, "/notes");
  const cards = page.locator("[data-note-card]");
  await expect(cards.first()).toBeVisible();
  const before = await cards.count();

  const choose = () => page.getByTestId("markdown-import-input").setInputFiles({
    name: "étude.md",
    mimeType: "text/markdown",
    buffer: Buffer.from(source, "utf-8"),
  });
  const body = page.getByRole("textbox", { name: "Content (Markdown)" });

  await choose();
  await expect(body).toHaveValue(source);
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(cards).toHaveCount(before);

  await choose();
  await expect(body).toHaveValue(source);
  await page.getByRole("button", { name: "Create note", exact: true }).click();
  await page.waitForURL((url) => /^\/notes\/[^/]+$/.test(url.pathname));
  await expect(page.getByRole("textbox", { name: "Note title" })).toHaveValue("Étude – 研究 🧪");
  const id = new URL(page.url()).pathname.split("/").pop();
  const stored = await page.evaluate((noteId) => {
    const tables = JSON.parse(localStorage.getItem("rq_demo_tables_v1") ?? "{}") as { notes?: { id: string; markdown_body: string }[] };
    return tables.notes?.find((note) => note.id === noteId)?.markdown_body;
  }, id);
  expect(stored).toBe(source);
});
