import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { enableDemoMode, gotoDemoView } from "./a11y";

const BIB = `@article{alpha2020, title={Locator fixture study}, author={Doe, Jane}, year={2020},
  journal={Journal of Fixtures}, volume={12}, number={3}, pages={45--67}, doi={10.1234/fixture}}`;

for (const [name, width] of [["desktop", 1280], ["phone", 390]] as const) {
  test(`paper details survive reload and export (${name})`, async ({ context, page }) => {
    await page.setViewportSize({ width, height: 800 });
    await enableDemoMode(context);
    await page.route("https://api.crossref.org/**", (route) =>
      route.fulfill({
        json: { message: { DOI: "10.5555/listed", title: ["Listed by DOI"], type: "journal-article" } },
      }),
    );
    await gotoDemoView(page, "/papers");
    const addPaper = page.getByRole("button", { name: "Add Paper", exact: true }).first();
    const dialog = page.getByRole("dialog", { name: "Add New Paper" });
    await addPaper.click();
    await dialog.getByRole("tab", { name: "Import BibTeX / RIS" }).click();
    await dialog.getByLabel(/Upload BibTeX or RIS File/).setInputFiles({
      name: "one.bib",
      mimeType: "",
      buffer: Buffer.from(BIB),
    });
    await dialog.getByRole("button", { name: "Import Selected (1)" }).click();
    await expect(dialog.getByText("Imported 1 of 1 entries successfully.")).toBeVisible();

    // A list with a saved DOI and a non-DOI adds only the new work.
    await dialog.getByLabel("Or paste DOIs, one per line").fill(
      "10.1234/fixture\n10.5555/listed\nnot-a-doi",
    );
    await dialog.getByRole("button", { name: "Look up DOIs" }).click();
    await expect(dialog.getByText("3 entries: 1 new, 1 already in library, 1 incomplete")).toBeVisible();
    await expect(dialog.getByText("Not a DOI", { exact: true })).toBeVisible();
    await dialog.getByRole("button", { name: "Import Selected (1)" }).click();
    await expect(dialog.getByText("Imported 1 of 1 entries successfully.")).toBeVisible();
    await dialog.getByRole("button", { name: "Close" }).click();

    const open = () => page.getByRole("button", { name: /Locator fixture study/ }).first().click();
    await open();
    const details = page.getByRole("dialog", { name: "Paper Details" });
    await expect(details.getByText("vol. 12, no. 3, pp. 45-67")).toBeVisible();
    await expect(details.getByText(/from a BibTeX file/)).toBeVisible();

    const status = details.getByLabel("Change reading status");
    await status.selectOption("Reading");
    const position = details.getByLabel("Position");
    await position.fill("14/32");
    await position.press("Enter");
    await expect(position).toHaveValue("14 of 32");
    await expect(details.getByText("Page 14 of 32 · 44% complete")).toBeVisible();
    await status.selectOption("To Read");
    await expect(position).toHaveValue("14 of 32");

    await details.getByRole("button", { name: "Edit paper" }).click();
    await details.getByText("Publication details and links").press("Enter");
    await details.getByLabel(/Access links/).fill("Repository https://example.org/repo\nbroken");
    await details.getByRole("button", { name: "Save changes" }).click();
    await expect(details.getByRole("alert")).toContainText("http(s) address");
    await details.getByLabel(/Access links/).fill("Repository https://example.org/repo");
    await details.getByRole("button", { name: "Save changes" }).click();
    await expect(details.getByRole("link", { name: "Repository" })).toBeVisible();

    await page.reload();
    if (!(await details.isVisible())) await open();
    await expect(position).toHaveValue("14 of 32");
    await expect(details.getByRole("link", { name: "Repository" })).toHaveAttribute(
      "href",
      "https://example.org/repo",
    );
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await page.screenshot({ path: `test-results/paper-details-${name}.png` });

    await details.getByRole("button", { name: "Export paper" }).click();
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("menuitem", { name: "BibTeX" }).click(),
    ]);
    const bib = await readFile(await download.path(), "utf8");
    expect(bib).toContain("@article{alpha2020,");
    expect(bib).toContain("pages = {45--67}");
  });
}
