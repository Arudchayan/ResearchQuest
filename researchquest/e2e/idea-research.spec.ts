import { readFile } from "node:fs/promises";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

test.beforeEach(async ({ context }) => {
  await enableDemoMode(context);
});

async function createIdea(page: Page, title: string) {
  await page.getByRole("button", { name: "Create a new idea" }).click();
  const dialog = page.getByRole("dialog", { name: "Capture New Idea" });
  await dialog.getByLabel("Title").fill(title);
  await dialog.getByRole("button", { name: "Create Idea" }).click();
  await expect(dialog).toBeHidden();
}

const card = (page: Page, title: string): Locator =>
  page.locator("div.group").filter({
    has: page.getByRole("button", { name: `Open idea: ${title}`, exact: true }),
  });

async function openIdea(page: Page, title: string) {
  await page.getByRole("button", { name: `Open idea: ${title}`, exact: true }).click();
  const details = page.getByRole("dialog", { name: "Idea Details" });
  await expect(details.getByRole("heading", { name: title })).toBeVisible();
  return details;
}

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
  details = await openIdea(page, title);
  await expect(details.getByText("Success criterion", { exact: true })).toBeVisible();
  await expect(details.getByText("AUC above 0.90 on the held-out set")).toBeVisible();
  await expect(details.getByText("Falsification criterion", { exact: true })).toBeVisible();
  await expect(details.getByText("No gain over the baseline in three replications")).toBeVisible();

  await details.getByRole("button", { name: "Export idea" }).click();
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: "Markdown" }).click();
  const download = await downloadPromise;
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

  await card(page, title).getByRole("button", { name: "Advance idea to next stage" }).click();
  await expect(card(page, title).getByRole("combobox")).toHaveValue("Developing");
  await card(page, title)
    .getByRole("combobox", { name: `Change stage for ${title}` })
    .selectOption("Seed");
  await expect(card(page, title).getByRole("combobox")).toHaveValue("Seed");

  let details = await openIdea(page, title);
  await details.getByRole("button", { name: "Edit idea" }).click();
  await details.getByRole("textbox", { name: "Idea title" }).fill("History idea renamed");
  await details.getByRole("button", { name: "Save changes" }).click();
  await expect(details.getByRole("heading", { name: "History idea renamed" })).toBeVisible();

  await page.reload();
  details = await openIdea(page, "History idea renamed");
  const events = details.getByRole("list", { name: "Stage changes" }).getByRole("listitem");
  await expect(events).toHaveCount(2);
  await expect(events.nth(0)).toContainText("Developing → Seed");
  await expect(events.nth(1)).toContainText("Seed → Developing");
});

test("moving to Supported shows a nonblocking review that notes the missing or present evidence", async ({
  page,
}) => {
  await gotoDemoView(page, "/ideas");
  const bare = "Review without evidence";
  const backed = "Review with evidence";
  await createIdea(page, bare);
  await createIdea(page, backed);
  for (const title of [bare, backed]) {
    await card(page, title).getByRole("button", { name: "Advance idea to next stage" }).click();
    await expect(card(page, title).getByRole("combobox")).toHaveValue("Developing");
  }

  // No evidence: warning, explicit continue, and the reason lands in history.
  await card(page, bare).getByRole("button", { name: "Advance idea to next stage" }).click();
  const review = page.getByRole("dialog", { name: "Review before moving to Supported" });
  await expect(review).toContainText("No evidence is linked yet");
  await review.getByLabel("Reason for moving forward (optional)").fill("Pilot data arrived");
  await review.getByRole("button", { name: "Move to Supported anyway" }).click();
  await expect(card(page, bare).getByRole("combobox")).toHaveValue("Supported");
  const bareDetails = await openIdea(page, bare);
  await expect(bareDetails.getByRole("list", { name: "Stage changes" })).toContainText(
    "Reason: Pilot data arrived",
  );
  await bareDetails.getByRole("button", { name: "Close details" }).click();

  // With evidence: the review acknowledges it and continuing needs no "anyway".
  const details = await openIdea(page, backed);
  await details
    .getByRole("combobox", { name: "Link an existing note" })
    .selectOption({ label: "RAG design notes" });
  await expect(details.getByRole("link", { name: "RAG design notes" })).toBeVisible();
  await details.getByRole("button", { name: "Close details" }).click();
  await card(page, backed).getByRole("button", { name: "Advance idea to next stage" }).click();
  const second = page.getByRole("dialog", { name: "Review before moving to Supported" });
  await expect(second).toContainText("Evidence linked: 1 note, 0 papers.");
  await expect(second).not.toContainText("No evidence is linked yet");
  await second.getByRole("button", { name: "Keep in Developing" }).click();
  await expect(card(page, backed).getByRole("combobox")).toHaveValue("Developing");
});

test("a supporting and a conflicting source keep their stance and rationale", async ({ page }) => {
  await gotoDemoView(page, "/ideas");
  const title = "Stance idea";
  await createIdea(page, title);
  let details = await openIdea(page, title);
  await details
    .getByRole("combobox", { name: "Link an existing note" })
    .selectOption({ label: "RAG design notes" });
  await details
    .getByRole("combobox", { name: "Link an existing paper" })
    .selectOption({ label: "Attention Is All You Need" });
  await expect(details.getByText("Unclassified")).toHaveCount(2);

  await details.getByRole("button", { name: "Edit evidence details for RAG design notes" }).click();
  await details.getByLabel("Stance for RAG design notes").selectOption("supports");
  await details.getByLabel("Rationale for RAG design notes").fill("Reproduces the gain");
  await details.getByRole("button", { name: "Save evidence details" }).click();

  await details.getByRole("button", { name: "Edit evidence details for Attention Is All You Need" }).click();
  await details.getByLabel("Stance for Attention Is All You Need").selectOption("challenges");
  await details.getByLabel("Rationale for Attention Is All You Need").fill("Gain vanishes at scale");
  await details.getByRole("button", { name: "Save evidence details" }).click();

  await page.reload();
  details = await openIdea(page, title);
  const rows = details.getByRole("listitem").filter({ hasText: /Note|Paper/ });
  await expect(rows.filter({ hasText: "RAG design notes" })).toContainText("Supports");
  await expect(rows.filter({ hasText: "RAG design notes" })).toContainText("Reproduces the gain");
  await expect(rows.filter({ hasText: "Attention Is All You Need" })).toContainText("Challenges");
  await expect(rows.filter({ hasText: "Attention Is All You Need" })).toContainText(
    "Gain vanishes at scale",
  );
});

test("archiving removes an idea from the board, keeps its links, and restores its stage", async ({
  page,
}) => {
  await gotoDemoView(page, "/ideas");
  const title = "Archive idea";
  await createIdea(page, title);
  await card(page, title).getByRole("button", { name: "Advance idea to next stage" }).click();
  await expect(card(page, title).getByRole("combobox")).toHaveValue("Developing");
  const details = await openIdea(page, title);
  await details
    .getByRole("combobox", { name: "Link an existing note" })
    .selectOption({ label: "RAG design notes" });
  await expect(details.getByRole("link", { name: "RAG design notes" })).toBeVisible();

  await details.getByRole("button", { name: "Archive idea" }).click();
  await details.getByRole("button", { name: "Close details" }).click();
  await expect(page.getByRole("button", { name: `Open idea: ${title}`, exact: true })).toHaveCount(0);

  await page.reload();
  await page.getByRole("button", { name: /^Archived/ }).click();
  const archived = page.getByRole("region", { name: "Archived ideas" });
  await archived.getByRole("button", { name: `Open idea: ${title}` }).click();
  await expect(
    page.getByRole("dialog", { name: "Idea Details" }).getByRole("link", { name: "RAG design notes" }),
  ).toBeVisible();
  await page.getByRole("dialog", { name: "Idea Details" }).getByRole("button", { name: "Close details" }).click();

  await archived.getByRole("button", { name: `Restore ${title} from archive` }).click();
  await page.getByRole("button", { name: "Board", exact: true }).click();
  await expect(card(page, title).getByRole("combobox")).toHaveValue("Developing");
});

test("the review queue separates due and upcoming ideas and drops cleared dates", async ({
  page,
}) => {
  await gotoDemoView(page, "/ideas");
  const due = "Due yesterday idea";
  const later = "Next week idea";
  await createIdea(page, due);
  await createIdea(page, later);
  for (const [title, offset] of [
    [due, -1],
    [later, 7],
  ] as const) {
    const details = await openIdea(page, title);
    await details.getByRole("button", { name: "Edit idea" }).click();
    await details.getByLabel("Next review date").fill(localDate(offset));
    await details.getByRole("button", { name: "Save changes" }).click();
    await details.getByRole("button", { name: "Close details" }).click();
  }

  await page.reload();
  await page.getByRole("button", { name: /^Review/ }).click();
  const dueGroup = page.getByRole("region", { name: "Due for review" });
  const upcomingGroup = page.getByRole("region", { name: "Upcoming reviews" });
  await expect(dueGroup.getByRole("button", { name: `Open idea: ${due}` })).toBeVisible();
  await expect(dueGroup.getByRole("button", { name: `Open idea: ${later}` })).toHaveCount(0);
  await expect(upcomingGroup.getByRole("button", { name: `Open idea: ${later}` })).toBeVisible();

  await dueGroup.getByRole("button", { name: `Clear review date for ${due}` }).click();
  await upcomingGroup.getByRole("button", { name: `Clear review date for ${later}` }).click();
  await expect(page.getByRole("button", { name: `Open idea: ${due}` })).toHaveCount(0);
  await expect(page.getByRole("button", { name: `Open idea: ${later}` })).toHaveCount(0);
  await page.reload();
  await page.getByRole("button", { name: /^Review/ }).click();
  await expect(page.getByRole("button", { name: `Open idea: ${due}` })).toHaveCount(0);
  await expect(page.getByRole("button", { name: `Open idea: ${later}` })).toHaveCount(0);
});

test("a stale-tab rename keeps the saved review date and an explicit clear removes it", async ({
  page, context,
}) => {
  const title = "Two-tab review date";
  const renamed = title + " renamed";
  const date = "2032-05-03";
  await gotoDemoView(page, "/ideas");
  await createIdea(page, title);
  const stale = await context.newPage();
  await gotoDemoView(stale, "/ideas");
  const staleDetails = await openIdea(stale, title);
  await staleDetails.getByRole("button", { name: "Edit idea" }).click();
  await expect(staleDetails.getByLabel("Next review date")).toHaveValue("");

  const currentDetails = await openIdea(page, title);
  await currentDetails.getByRole("button", { name: "Edit idea" }).click();
  await currentDetails.getByLabel("Next review date").fill(date);
  await currentDetails.getByRole("button", { name: "Save changes" }).click();
  await expect(currentDetails.getByRole("button", { name: "Edit idea" })).toBeVisible();

  await staleDetails.getByLabel("Idea title", { exact: true }).fill(renamed);
  await staleDetails.getByRole("button", { name: "Save changes" }).click();
  await expect(staleDetails.getByRole("heading", { name: renamed })).toBeVisible();
  await stale.reload();
  let details = await openIdea(stale, renamed);
  await details.getByRole("button", { name: "Edit idea" }).click();
  await expect(details.getByLabel("Next review date")).toHaveValue(date);
  await details.getByLabel("Next review date").fill("");
  await details.getByRole("button", { name: "Save changes" }).click();
  await expect(details.getByRole("button", { name: "Edit idea" })).toBeVisible();
  await stale.reload();
  details = await openIdea(stale, renamed);
  await details.getByRole("button", { name: "Edit idea" }).click();
  await expect(details.getByLabel("Next review date")).toHaveValue("");
});

test("a stale title-only save keeps newer stage, links and stage history", async ({
  page, context,
}) => {
  const title = "Two-tab idea rename";
  const renamed = title + " renamed";
  await gotoDemoView(page, "/ideas");
  await createIdea(page, title);

  const stale = await context.newPage();
  await gotoDemoView(stale, "/ideas");
  const staleDetails = await openIdea(stale, title);
  await staleDetails.getByRole("button", { name: "Edit idea" }).click();
  // The board remains mounted behind Details; verify this is the dialog's control.
  await expect(staleDetails.getByRole("combobox", { name: "Development Stage" })).toHaveValue("Seed");

  await card(page, title).getByRole("button", { name: "Advance idea to next stage" }).click();
  await expect(card(page, title).getByRole("combobox")).toHaveValue("Developing");
  const currentDetails = await openIdea(page, title);
  await currentDetails.getByRole("combobox", { name: "Link an existing note" })
    .selectOption({ label: "RAG design notes" });
  await currentDetails.getByRole("combobox", { name: "Link an existing paper" })
    .selectOption({ label: "Attention Is All You Need" });
  await expect(currentDetails.getByRole("link", { name: "RAG design notes" })).toBeVisible();
  await expect(currentDetails.getByRole("link", { name: "Attention Is All You Need" })).toBeVisible();

  await staleDetails.getByLabel("Idea title", { exact: true }).fill(renamed);
  await staleDetails.getByRole("button", { name: "Save changes" }).click();
  await expect(staleDetails.getByRole("heading", { name: renamed })).toBeVisible();
  await stale.reload();

  const details = await openIdea(stale, renamed);
  await expect(card(stale, renamed).getByRole("combobox")).toHaveValue("Developing");
  await expect(details.getByRole("link", { name: "RAG design notes" })).toBeVisible();
  await expect(details.getByRole("link", { name: "Attention Is All You Need" })).toBeVisible();
  const events = details.getByRole("list", { name: "Stage changes" }).getByRole("listitem");
  await expect(events).toHaveCount(1);
  await expect(events.first()).toContainText("Seed → Developing");
});

test("Undo restores the version actually removed by a stale tab", async ({ page, context }) => {
  const title = "Two-tab idea deletion";
  const renamed = title + " updated";
  const date = localDate(10);
  await gotoDemoView(page, "/ideas");
  await createIdea(page, title);

  const stale = await context.newPage();
  await gotoDemoView(stale, "/ideas");
  const staleDelete = stale.getByRole("button", { name: `Delete ${title}`, exact: true });
  await expect(staleDelete).toBeVisible();

  await card(page, title).getByRole("button", { name: "Advance idea to next stage" }).click();
  const details = await openIdea(page, title);
  await details.getByRole("combobox", { name: "Link an existing note" })
    .selectOption({ label: "RAG design notes" });
  await details.getByRole("combobox", { name: "Link an existing paper" })
    .selectOption({ label: "Attention Is All You Need" });
  await details.getByRole("button", { name: "Edit idea" }).click();
  await details.getByLabel("Idea title", { exact: true }).fill(renamed);
  await details.getByLabel("Next review date").fill(date);
  await details.getByRole("button", { name: "Save changes" }).click();
  await expect(details.getByRole("heading", { name: renamed })).toBeVisible();

  await staleDelete.click();
  await stale.getByRole("alertdialog").getByRole("button", { name: "Delete", exact: true }).click();
  await stale.getByRole("button", { name: "Undo", exact: true }).click();
  await stale.reload();

  const restored = await openIdea(stale, renamed);
  await expect(restored.getByRole("link", { name: "RAG design notes" })).toBeVisible();
  await expect(restored.getByRole("link", { name: "Attention Is All You Need" })).toBeVisible();
  await restored.getByRole("button", { name: "Edit idea" }).click();
  await expect(restored.getByRole("combobox", { name: "Development Stage" })).toHaveValue("Developing");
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
  await current.getByRole("textbox", { name: "Idea description" }).fill(text);
  await current.getByRole("button", { name: "Save changes" }).click();
  await expect(current.getByText(text)).toBeVisible();
  await expect(staleDetails.getByText(text)).toHaveCount(0);

  // Demo Deep Research is local and synthetic, with no provider credentials.
  await staleDetails.getByRole("button", { name: "Deep research", exact: true }).click();
  await staleDetails.getByRole("button", { name: "Search sources" }).click();
  await staleDetails.getByRole("button", { name: "Save source list" }).click();
  await expect(staleDetails.getByRole("heading", { name: "Deep Research Insights" })).toBeVisible();
  await stale.reload();
  const saved = await openIdea(stale, title);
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
  await details.getByRole("button", { name: "Deep research", exact: true }).click();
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
  await details.getByRole("button", { name: "Deep research", exact: true }).click();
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
  await expect(details.getByRole("link", { name: "Demo record: dense passage retrieval" })).toBeVisible();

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
