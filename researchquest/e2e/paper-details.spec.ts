import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { enableDemoMode, gotoDemoView } from "./a11y";
import { chooseMore, inspector } from "./inspector";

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
    const addPaper = page.getByRole("button", { name: "Add paper", exact: true }).first();
    const dialog = page.getByRole("dialog", { name: "Add paper" });
    await addPaper.click();
    await dialog.getByRole("tab", { name: "Import file" }).click();
    await dialog.getByLabel("BibTeX or RIS file").setInputFiles({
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
    const details = inspector(page);
    await expect(details.getByText("vol. 12, no. 3, pp. 45-67")).toBeVisible();
    await expect(details.getByText(/from a BibTeX file/)).toBeVisible();

    const status = details.getByLabel("Reading status");
    await status.selectOption("Reading");
    const position = details.getByLabel("Reading position");
    await position.fill("14/32");
    await position.press("Enter");
    await expect(position).toHaveValue("14 of 32");
    await expect(details.getByText("44%", { exact: true })).toBeVisible();
    await status.selectOption("To read");
    await expect(position).toHaveValue("14 of 32");

    await details.getByRole("button", { name: "Edit paper" }).click();
    await details.getByLabel("Other links").fill("Repository https://example.org/repo\nbroken");
    await details.getByRole("button", { name: "Save changes" }).click();
    await expect(details.getByRole("alert")).toContainText("http(s) address");
    await details.getByLabel("Other links").fill("Repository https://example.org/repo");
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

    const [download] = await Promise.all([
      page.waitForEvent("download"),
      chooseMore(details, "Export paper", "BibTeX"),
    ]);
    const bib = await readFile(await download.path(), "utf8");
    expect(bib).toContain("@article{alpha2020,");
    expect(bib).toContain("pages = {45--67}");
  });
}
