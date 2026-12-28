import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

const filler = Array.from({ length: 40 }, (_, i) => `Paragraph ${i + 1} of filler text.`).join("\n\n");
const source = `# Study\n\n## Findings\n\n${filler}\n\n## Findings\n\nThe second occurrence.\n\n${filler}\n`;

test.beforeEach(async ({ context }) => {
  await enableDemoMode(context);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
});

test("a copied link to the second of two equal headings reopens the note at that heading", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 844 });
  await gotoDemoView(page, "/notes");
  await page.getByTestId("markdown-import-input").setInputFiles({
    name: "study.md",
    mimeType: "text/markdown",
    buffer: Buffer.from(source, "utf-8"),
  });
  await page.getByRole("button", { name: "Create note", exact: true }).click();
  await page.waitForURL((url) => /^\/notes\/[^/]+$/.test(url.pathname));
  const path = new URL(page.url()).pathname;

  await page.getByRole("radio", { name: "Split" }).click();
  const findings = page.getByRole("heading", { name: "Findings", exact: true });
  await expect(findings).toHaveCount(2);
  await page.getByRole("button", { name: "Copy link to section Findings" }).nth(1).click();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(new URL(link).pathname + new URL(link).hash).toBe(`${path}#findings-1`);

  await page.goto(link);
  await expect(findings.nth(1)).toBeInViewport();
  await expect(findings.nth(0)).not.toBeInViewport();
});
