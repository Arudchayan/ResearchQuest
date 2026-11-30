import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

const topicPath = "/topics/topic-ai-agents";
const paperPath = "/papers/paper-0001";
const paperTitle =
  "Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks";
const noteTitle = `Notes on: ${paperTitle}`;
const originTopic = "AI Agents for Research";
const otherTopic = "Memory & Attention";

test.beforeEach(async ({ context }) => {
  await enableDemoMode(context);
});

test("a note from a topic paper inherits just its origin and it stays editable", async ({
  page,
}) => {
  await gotoDemoView(page, topicPath);
  await page
    .getByRole("button", { name: /Retrieval-Augmented Generation/ })
    .click();
  await expect(page).toHaveURL(
    /\/papers\/paper-0001\?fromTopic=topic-ai-agents$/,
  );
  const paper = page.getByRole("dialog", { name: "Paper Details" });
  await expect(
    paper.getByRole("button", { name: `Remove ${originTopic}` }),
  ).toBeVisible();

  await paper
    .getByRole("combobox", { name: "Add an existing topic" })
    .selectOption({ label: otherTopic });
  await expect(
    paper.getByRole("button", { name: `Remove ${otherTopic}` }),
  ).toBeVisible();

  await page.reload();
  await expect(
    paper.getByRole("button", { name: `Remove ${otherTopic}` }),
  ).toBeVisible();
  await paper.getByRole("button", { name: "Create linked note" }).click();
  await expect(page).toHaveURL(/\/notes\//);
  const noteUrl = page.url();
  await expect(
    page.getByRole("button", { name: `Remove ${originTopic}` }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: `Remove ${otherTopic}` }),
  ).toHaveCount(0);

  await gotoDemoView(page, topicPath);
  await expect(
    page.getByRole("button", { name: new RegExp(noteTitle) }),
  ).toBeVisible();

  await gotoDemoView(page, noteUrl);
  await page.getByRole("button", { name: `Remove ${originTopic}` }).click();
  await page
    .getByRole("combobox", { name: "Add an existing topic" })
    .selectOption({ label: otherTopic });
  await expect(
    page.getByRole("button", { name: `Remove ${otherTopic}` }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("button", { name: `Remove ${otherTopic}` }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: `Remove ${originTopic}` }),
  ).toHaveCount(0);
});

test("reopening the same paper from the Papers list clears the origin", async ({
  page,
}) => {
  await gotoDemoView(page, `${paperPath}?fromTopic=topic-ai-agents`);
  const paper = page.getByRole("dialog", { name: "Paper Details" });
  await expect(paper).toBeVisible();
  await paper.getByRole("button", { name: "Close details" }).click();
  await expect(paper).toBeHidden();
  await expect(page).toHaveURL(/\/papers\/paper-0001$/);

  await page.getByRole("button", { name: `Open paper: ${paperTitle}` }).click();
  await paper.getByRole("button", { name: "Create linked note" }).click();
  await expect(page).toHaveURL(/\/notes\//);
  await expect(
    page.getByRole("combobox", { name: "Add an existing topic" }),
  ).toBeVisible();
  await expect(page.getByText("No topics linked yet.")).toBeVisible();
  await expect(
    page.getByRole("button", { name: `Remove ${originTopic}` }),
  ).toHaveCount(0);
});
