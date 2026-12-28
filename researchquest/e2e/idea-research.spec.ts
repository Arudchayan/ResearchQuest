import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";
import { addEvidence, createIdea, ideaRow, openIdea, rowMenu, sortIdeas } from "./ideas";
import { chooseMore, inspector } from "./inspector";

test.beforeEach(async ({ context }) => {
  await enableDemoMode(context);
});

function localDate(offsetDays: number): string {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

test("success and falsification criteria persist and flow into the exported brief", async ({
  page,
}) => {
  await gotoDemoView(page, "/ideas");
  const title = "Criteria idea";
  await createIdea(page, title);
  let details = await openIdea(page, title);

  await details.getByRole("button", { name: "Edit idea" }).click();
  await details.getByLabel("Success criterion").fill("AUC above 0.90 on the held-out set");
  await details.getByLabel("Falsification criterion").fill("No gain over the baseline in three replications");
  await details.getByRole("button", { name: "Save changes" }).click();

  await page.reload();
  details = inspector(page);
  await expect(details.getByText("Success criterion", { exact: true })).toBeVisible();
  await expect(details.getByText("AUC above 0.90 on the held-out set")).toBeVisible();
  await expect(details.getByText("Falsification criterion", { exact: true })).toBeVisible();
  await expect(details.getByText("No gain over the baseline in three replications")).toBeVisible();

  const [download] = await Promise.all([page.waitForEvent("download"), chooseMore(details, "Export idea", "Markdown")]);
  const brief = await readFile((await download.path()) as string, "utf8");
  expect(brief).toContain("## Success criterion\n\nAUC above 0.90 on the held-out set");
  expect(brief).toContain(
    "## Falsification criterion\n\nNo gain over the baseline in three replications",
  );
});

test("stage decisions are kept in order, with the reason, and a title edit adds none", async ({
  page,
}) => {
  await gotoDemoView(page, "/ideas");
  const title = "History idea";
  await createIdea(page, title);
  await rowMenu(page, title, "Move to", "Developing");
  await expect(page.getByText(`${title} moved to Developing`)).toBeAttached();

  const details = await openIdea(page, title);
  const stage = details.getByRole("combobox", { name: "Stage" });
  await expect(stage).toHaveValue("Developing");
  await stage.selectOption("Supported");
  const review = page.getByRole("dialog", { name: "Move to Supported" });
  await expect(review).toContainText("No evidence yet.");
  await review.getByRole("button", { name: "Keep in Developing" }).click();
  await expect(stage).toHaveValue("Developing");
  await stage.selectOption("Supported");
  await review.getByRole("textbox", { name: "Why now?" }).fill("Pilot data arrived");
  await review.getByRole("button", { name: "Move to Supported" }).click();
  await expect(stage).toHaveValue("Supported");

  await details.getByRole("button", { name: "Edit idea" }).click();
  await details.getByRole("textbox", { name: "Idea", exact: true }).fill("History idea renamed");
  await details.getByRole("button", { name: "Save changes" }).click();
  await expect(details.getByRole("heading", { name: "History idea renamed" })).toBeVisible();

  await page.reload();
  const events = inspector(page).getByRole("list", { name: "History" }).getByRole("listitem");
  await expect(events).toHaveCount(3);
  await expect(events.nth(0)).toContainText("Developing to Supported");
  await expect(events.nth(0)).toContainText("Pilot data arrived");
  await expect(events.nth(1)).toContainText("Seed to Developing");
  await expect(events.nth(2)).toContainText("Added");
});

test("archiving takes an idea out of the list, keeps its evidence, and restores its stage", async ({
  page,
}) => {
  await gotoDemoView(page, "/ideas");
  const title = "Archive idea";
  await createIdea(page, title, "Developing");
  let details = await openIdea(page, title);
  await addEvidence(page, "RAG design notes");
  await chooseMore(details, "Archive idea");
  await expect(details.getByText("Archived", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(ideaRow(page, title)).toHaveCount(0);

  await page.reload();
  await page.getByRole("button", { name: /^Filter/ }).click();
  await page.getByRole("radio", { name: "Archived" }).check();
  await page.getByRole("button", { name: "Done" }).click();
  details = await openIdea(page, title);
  await expect(details.getByRole("link", { name: "RAG design notes" })).toBeVisible();
  await page.keyboard.press("Escape");
  await rowMenu(page, title, "Restore from archive");
  await expect(ideaRow(page, title)).toHaveCount(0);
  await page.getByRole("button", { name: "Remove filter: Archived" }).click();
  await expect(page.getByRole("listitem").filter({ has: ideaRow(page, title) })).toContainText("Developing");
});

test("ideas in the order of their next review say which are due, until they are reviewed", async ({
  page,
}) => {
  await gotoDemoView(page, "/ideas");
  const due = "Due yesterday idea";
  const later = "Next week idea";
  await createIdea(page, due);
  await createIdea(page, later);
  for (const [title, offset] of [[due, -1], [later, 7]] as const) {
    const details = await openIdea(page, title);
    await details.getByLabel("Next review date").fill(localDate(offset));
    await expect.poll(() => page.evaluate((name) => JSON.parse(localStorage.getItem("rq_demo_tables_v1") ?? "{}")
      .ideas.find((idea: { title: string }) => idea.title === name).next_review_date, title)).toBe(localDate(offset));
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
  }

  await page.reload();
  await sortIdeas(page, "Next review");
  const rows = page.getByRole("list", { name: "Ideas" }).getByRole("listitem");
  await expect(rows.nth(0)).toContainText("Review due (1)");
  await expect(rows.nth(0)).toContainText(due);
  await expect(rows.nth(1)).toContainText("Review later");
  await expect(rows.filter({ hasText: later })).toContainText(/Review \w+ \d+/);

  const details = await openIdea(page, due);
  await details.getByRole("button", { name: "Mark reviewed" }).click();
  await expect(details.getByRole("button", { name: "Mark reviewed" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: /^Review due/ })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await (await openIdea(page, later)).getByRole("button", { name: "Clear review date" }).click();
  await expect(rows.filter({ hasText: later })).not.toContainText(/Review \w+ \d+/);

  await page.reload();
  await expect(inspector(page).getByLabel("Next review date")).toHaveValue("");
  await sortIdeas(page, "Next review");
  await expect(rows.first()).toBeVisible();
  for (const title of [due, later]) await expect(rows.filter({ hasText: title })).not.toContainText(/Review/);
});

test("a rename in one tab keeps the stage, review date and evidence that another tab saved", async ({
  page, context,
}) => {
  const title = "Two-tab idea rename";
  const renamed = title + " renamed";
  const date = "2032-05-03";
  await gotoDemoView(page, "/ideas");
  await createIdea(page, title);

  const stale = await context.newPage();
  await gotoDemoView(stale, "/ideas");
  const staleDetails = await openIdea(stale, title);
  await staleDetails.getByRole("button", { name: "Edit idea" }).click();

  const current = await openIdea(page, title);
  await current.getByRole("combobox", { name: "Stage" }).selectOption("Developing");
  await expect(current.getByRole("list", { name: "History" })).toContainText("Seed to Developing");
  await addEvidence(page, "RAG design notes");
  await addEvidence(page, "Attention Is All You Need", "Challenges");
  await current.getByLabel("Next review date").fill(date);
  await expect(current.getByRole("button", { name: "Clear review date" })).toBeVisible();

  await staleDetails.getByRole("textbox", { name: "Idea", exact: true }).fill(renamed);
  await staleDetails.getByRole("button", { name: "Save changes" }).click();
  await expect(staleDetails.getByRole("heading", { name: renamed })).toBeVisible();
  await stale.reload();

  const details = inspector(stale);
  await expect(details.getByRole("combobox", { name: "Stage" })).toHaveValue("Developing");
  await expect(details.getByLabel("Next review date")).toHaveValue(date);
  await expect(details.getByRole("list", { name: "Not yet judged" })).toContainText("RAG design notes");
  await expect(details.getByRole("list", { name: "Against" })).toContainText("Attention Is All You Need");
  const events = details.getByRole("list", { name: "History" }).getByRole("listitem");
  await expect(events).toHaveCount(2);
});

test("Undo restores the version actually removed by a stale tab", async ({ page, context }) => {
  const title = "Two-tab idea deletion";
  const renamed = title + " updated";
  const date = localDate(10);
  await gotoDemoView(page, "/ideas");
  await createIdea(page, title);

  const stale = await context.newPage();
  await gotoDemoView(stale, "/ideas");
  await expect(ideaRow(stale, title)).toBeVisible();

  const details = await openIdea(page, title);
  await details.getByRole("combobox", { name: "Stage" }).selectOption("Developing");
  await addEvidence(page, "RAG design notes", "Supports");
  await addEvidence(page, "Attention Is All You Need");
  await details.getByLabel("Next review date").fill(date);
  await expect(details.getByRole("button", { name: "Clear review date" })).toBeVisible();
  await details.getByRole("button", { name: "Edit idea" }).click();
  await details.getByRole("textbox", { name: "Idea", exact: true }).fill(renamed);
  await details.getByRole("button", { name: "Save changes" }).click();
  await expect(details.getByRole("heading", { name: renamed })).toBeVisible();

  await rowMenu(stale, title, "Delete idea");
  await stale.getByRole("button", { name: "Undo", exact: true }).click();
  await stale.reload();
  const restored = await openIdea(stale, renamed);
  await expect(restored.getByRole("list", { name: "For" })).toContainText("RAG design notes");
  await expect(restored.getByRole("list", { name: "Not yet judged" })).toContainText("Attention Is All You Need");
  await expect(restored.getByRole("combobox", { name: "Stage" })).toHaveValue("Developing");
  await expect(restored.getByLabel("Next review date")).toHaveValue(date);
});

test("Deep Research appends to the stored description when the open details are stale", async ({
  page, context,
}) => {
  const title = "Two-tab research append";
  const text = "Authored in the other tab.";
  await gotoDemoView(page, "/ideas");
  await createIdea(page, title);

  const stale = await context.newPage();
  await gotoDemoView(stale, "/ideas");
  const staleDetails = await openIdea(stale, title);
  const current = await openIdea(page, title);
  await current.getByRole("button", { name: "Edit idea" }).click();
  await current.getByRole("textbox", { name: "Description" }).fill(text);
  await current.getByRole("button", { name: "Save changes" }).click();
  await expect(current.getByText(text)).toBeVisible();
  await expect(staleDetails.getByText(text)).toHaveCount(0);

  // Demo Deep Research is local and synthetic, with no provider credentials.
  await chooseMore(staleDetails, "Deep research");
  await staleDetails.getByRole("button", { name: "Search sources" }).click();
  await staleDetails.getByRole("button", { name: "Save source list" }).click();
  await expect(staleDetails.getByRole("heading", { name: "Deep Research Insights" })).toBeVisible();
  await stale.reload();
  const saved = inspector(stale);
  await expect(saved.getByText(text)).toBeVisible();
  await expect(saved.getByRole("heading", { name: "Deep Research Insights" })).toHaveCount(1);
});

test("Deep Research screens sources, synthesizes the kept ones and saves only on request", async ({
  page,
}) => {
  const title = "Screened research";
  await gotoDemoView(page, "/ideas");
  await createIdea(page, title);
  const details = await openIdea(page, title);
  await chooseMore(details, "Deep research");
  const panel = details.getByRole("region", { name: "Deep research" });
  await expect(panel.getByLabel("Search query")).toHaveValue(title);
  await panel.getByRole("button", { name: "Search sources" }).click();
  await panel.getByRole("checkbox", { name: "Attention Is All You Need" }).uncheck();
  await panel.getByRole("button", { name: /^Synthesize \d+ selected$/ }).click();
  await expect(panel.getByRole("list", { name: "Summary claims" })).toBeVisible();
  await expect(details.getByRole("heading", { name: "Deep Research Insights" })).toHaveCount(0);

  await panel.getByRole("button", { name: "Save to description" }).click();
  await expect(panel).toBeHidden();
  await expect(details.getByRole("heading", { name: "Deep Research Insights" })).toHaveCount(1);
  await expect(details.getByText("1 excluded during screening", { exact: false })).toBeVisible();
});

test("Deep Research results page, save to the library, link a keyword and export a receipt", async ({
  page,
}) => {
  const title = "Results experience";
  await gotoDemoView(page, "/ideas");
  await createIdea(page, title);
  const details = await openIdea(page, title);
  await chooseMore(details, "Deep research");
  const panel = details.getByRole("region", { name: "Deep research" });

  await panel.getByLabel("From year (optional)").fill("2022");
  await panel.getByLabel("Through year (optional)").fill("2015");
  await panel.getByRole("button", { name: "Search sources" }).click();
  await expect(panel.getByText("Through year must not be before the from year.")).toBeVisible();
  await expect(panel.getByRole("list", { name: "Search results" })).toHaveCount(0);

  await panel.getByLabel("From year (optional)").fill("2018");
  await panel.getByLabel("Through year (optional)").fill("2021");
  await panel.getByRole("button", { name: "Search sources" }).click();
  await expect(panel.getByText("Showing works published 2018–2021.")).toBeVisible();
  const rows = panel.getByRole("list", { name: "Search results" }).getByRole("listitem");
  await expect(rows).toHaveCount(1);

  await panel.getByRole("button", { name: "Load more" }).click();
  await expect(rows).toHaveCount(3);
  await expect(panel.getByText("End of results: there are no more for this search.")).toBeVisible();

  await panel.getByRole("checkbox", { name: "Demo record: dense passage retrieval" }).check();
  await panel.getByRole("button", { name: "Add 2 selected to library" }).click();
  await expect(panel.getByText("1 added to your library, 1 already there. Linked to this idea.")).toBeVisible();
  await expect(details.getByRole("list", { name: "Not yet judged" }).getByText("Demo record: dense passage retrieval")).toBeVisible();

  await panel.getByRole("button", { name: /^Review \d+ keyword/ }).click();
  await panel.getByRole("checkbox", { name: "reproducible research" }).check();
  await panel.getByRole("button", { name: "Link 1 topic(s)" }).click();
  await page.getByRole("button", { name: "Create and link" }).click();
  await expect(panel.getByText("1 topic(s) linked to this idea.")).toBeVisible();
  await expect(details.getByRole("button", { name: "Remove reproducible research" })).toBeVisible();

  const downloadPromise = page.waitForEvent("download");
  await panel.getByRole("button", { name: "Export search receipt" }).click();
  const receipt = JSON.parse(await readFile((await (await downloadPromise).path()) as string, "utf8"));
  expect(receipt.filters.applied).toEqual({ fromYear: 2018, toYear: 2021 });
  expect(receipt.results.map((r: { sourceId: string }) => r.sourceId)).toEqual([
    "demo-rag",
    "demo-dense",
    "demo-reproducibility",
  ]);
});
