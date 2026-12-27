import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

test.use({ viewport: { width: 1363, height: 936 } });
test.beforeEach(async ({ context, page }) => {
  await enableDemoMode(context);
  await gotoDemoView(page, "/papers");
});

async function openManualEntry(page: Page) {
  await page.getByRole("button", { name: "Add Paper" }).first().click();
  const add = page.getByRole("dialog", { name: "Add New Paper" });
  await add.getByRole("tab", { name: "Manual Entry" }).click();
  return add;
}

test("a manually captured 2019 proceedings paper keeps its year and venue after reload", async ({
  page,
}) => {
  const add = await openManualEntry(page);
  await add.getByLabel("Title", { exact: false }).first().fill("Workshop on Examples");
  await add.getByLabel("Authors").fill("Ada Lovelace");
  await add.getByLabel("Type").selectOption("proceedings-article");
  await add.getByLabel("Publication year").fill("2019");
  await add.getByLabel("Venue").fill("Proceedings of the Example Symposium");
  await add.getByRole("button", { name: "Add Paper" }).click();

  const details = page.getByRole("dialog", { name: "Paper Details" });
  await expect(details.getByRole("heading", { name: "Workshop on Examples" })).toBeVisible();
  await page.reload();
  await expect(details.getByRole("heading", { name: "Workshop on Examples" })).toBeVisible();
  await details.getByRole("button", { name: "Close details" }).click();

  // Library year sort and card year use the stored 2019.
  await page.getByLabel("Sort papers").selectOption("year_asc");
  const card = page.getByRole("button", { name: "Open paper: Workshop on Examples" });
  await expect(card).toBeVisible();
  await expect(page.getByText("Lovelace 2019")).toBeVisible();

  await card.click();
  await details.getByRole("button", { name: "Cite paper", exact: true }).first().click();
  const citation = page.getByRole("dialog", { name: "Cite Paper", exact: true });
  await expect(citation.locator("pre")).toContainText("@inproceedings{Lovelace2019Workshop");
  await expect(citation.locator("pre")).toContainText("booktitle = {Proceedings of the Example Symposium}");
  await citation.getByRole("tab", { name: "APA 7" }).click();
  await expect(citation.locator("pre")).toContainText("(2019)");
  await expect(citation.locator("pre")).toContainText("Proceedings of the Example Symposium.");
});

test("a two-paragraph abstract entered at capture time shows in detail and exports", async ({
  page,
}) => {
  const add = await openManualEntry(page);
  await add.getByLabel("Title", { exact: false }).first().fill("Two-paragraph capture");
  await add.getByLabel("Abstract").fill("First paragraph.\n\nSecond paragraph.");
  await add.getByRole("button", { name: "Add Paper" }).click();

  const details = page.getByRole("dialog", { name: "Paper Details" });
  await expect(details.getByRole("heading", { name: "Abstract", exact: true })).toBeVisible();
  const body = details.locator("p", { hasText: "First paragraph." });
  await expect(body).toHaveText("First paragraph.\n\nSecond paragraph.");

  await details.getByRole("button", { name: "Export paper" }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: "JSON" }).click();
  const file = await (await download).createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of file) chunks.push(Buffer.from(chunk));
  const exported = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  expect(exported[0].abstract).toBe("First paragraph.\n\nSecond paragraph.");
});

test("adds a DOI and corrects the source link, and a conflicting DOI changes nothing", async ({
  page,
}) => {
  const add = await openManualEntry(page);
  await add.getByLabel("Title", { exact: false }).first().fill("Identifier edits");
  await add.getByLabel("URL").fill("https://old.example.com/paper");
  await add.getByRole("button", { name: "Add Paper" }).click();

  const details = page.getByRole("dialog", { name: "Paper Details" });
  await expect(details.getByRole("heading", { name: "Identifier edits" })).toBeVisible();
  await expect(details.getByRole("link", { name: "View DOI" })).toHaveCount(0);

  await details.getByRole("button", { name: "Edit paper" }).click();
  await details.getByLabel("DOI").fill("10.4242/added.later");
  await details.getByLabel("Source URL").fill("https://new.example.com/paper");
  await details.getByRole("button", { name: "Save changes" }).click();
  await expect(details.getByRole("link", { name: "View DOI" })).toHaveAttribute(
    "href",
    "https://doi.org/10.4242/added.later",
  );

  await page.reload();
  await expect(details.getByRole("link", { name: "View DOI" })).toHaveAttribute(
    "href",
    "https://doi.org/10.4242/added.later",
  );
  await expect(details.getByRole("link", { name: "View Source" })).toHaveAttribute(
    "href",
    "https://new.example.com/paper",
  );

  // paper-0001 already owns this DOI: the edit is refused and both stay as they were.
  await details.getByRole("button", { name: "Edit paper" }).click();
  await details.getByLabel("DOI").fill("https://doi.org/10.48550/arXiv.2005.11401");
  await details.getByRole("button", { name: "Save changes" }).click();
  await expect(details.getByRole("alert")).toContainText("already in your library");
  await details.getByRole("button", { name: "Cancel" }).click();
  await expect(details.getByRole("link", { name: "View DOI" })).toHaveAttribute(
    "href",
    "https://doi.org/10.4242/added.later",
  );
  await page.goto("/papers/paper-0001");
  await expect(details.getByRole("link", { name: "View DOI" })).toHaveAttribute(
    "href",
    "https://doi.org/10.48550/arXiv.2005.11401",
  );
});

test("a DOI refresh applies the accepted venue and keeps the locally corrected title", async ({
  page,
}) => {
  await gotoDemoView(page, "/papers/paper-0001");
  const details = page.getByRole("dialog", { name: "Paper Details" });
  await details.getByRole("button", { name: "Edit paper" }).click();
  await details.getByRole("textbox", { name: "Paper title" }).fill("RAG (my corrected title)");
  // A blank venue is a fill-in, which the refresh pre-selects; a replacement is not.
  await details.getByLabel("Venue").fill("");
  await details.getByRole("button", { name: "Save changes" }).click();
  await expect(details.getByRole("heading", { name: "RAG (my corrected title)" })).toBeVisible();

  await details.getByRole("button", { name: "Refresh from DOI" }).click();
  const refresh = page.getByRole("dialog", { name: "Refresh from DOI" });
  await expect(refresh.getByRole("checkbox", { name: /Title/ })).not.toBeChecked();
  await expect(refresh.getByRole("checkbox", { name: /Venue/ })).toBeChecked();
  await refresh.getByRole("button", { name: "Apply selected" }).click();
  await expect(refresh).toBeHidden();

  await page.reload();
  await expect(details.getByRole("heading", { name: "RAG (my corrected title)" })).toBeVisible();
  await expect(details.getByText("Venue", { exact: true })).toBeVisible();
  await expect(details.getByText("arXiv", { exact: true }).first()).toBeVisible();
});

test("a 2015-2022 year filter is inclusive and undated papers have their own path", async ({
  page,
}) => {
  const add = await openManualEntry(page);
  await add.getByLabel("Title", { exact: false }).first().fill("Undated manuscript");
  await add.getByRole("button", { name: "Add Paper" }).click();
  await page.getByRole("dialog", { name: "Paper Details" }).getByRole("button", { name: "Close details" }).click();

  const cards = page.getByRole("button", { name: /^Open paper:/ });
  const total = await cards.count();
  expect(total).toBe(14);

  await page.getByLabel("From year").fill("2015");
  await page.getByLabel("To year").fill("2022");
  // 2015, 2017, 2019, 2020, three from 2021 and 2022 fall inside; 2013, 2023, 2024 and the undated one do not.
  await expect(cards).toHaveCount(8);
  await expect(page.getByText(/\s2015$/)).toHaveCount(1);
  await expect(page.getByText(/\s2022$/)).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Open paper: Undated manuscript" })).toHaveCount(0);

  await page.getByLabel("Undated papers").selectOption("include");
  await expect(cards).toHaveCount(9);
  await page.getByLabel("Undated papers").selectOption("only");
  await expect(cards).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Open paper: Undated manuscript" })).toBeVisible();
});
