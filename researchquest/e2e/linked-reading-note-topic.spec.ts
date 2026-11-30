import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

const topicPath = "/topics/topic-ai-agents";
const paper = /Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks/i;
const sourceTopic = "AI Agents for Research";

test("linked note carries only the source topic and can be unlinked", async ({ page, context }) => {
  await enableDemoMode(context);
  await gotoDemoView(page, topicPath);

  await page.getByRole("button", { name: paper }).click();
  const details = page.getByRole("dialog", { name: "Paper Details" });
  await expect(details.getByRole("button", { name: `Remove ${sourceTopic}` })).toBeVisible();
  await details.getByLabel("Add an existing topic").selectOption({ label: "Memory & Attention" });
  await expect(details.getByRole("button", { name: "Remove Memory & Attention" })).toBeVisible();

  await details.getByRole("button", { name: "Create linked note" }).click();
  await expect(page).toHaveURL(/\/notes\//);
  const removeSource = page.getByRole("button", { name: `Remove ${sourceTopic}` });
  await expect(removeSource).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove Memory & Attention" })).toHaveCount(0);
  const notePath = new URL(page.url()).pathname;

  await page.reload();
  await expect(removeSource).toBeVisible();
  await gotoDemoView(page, topicPath);
  await expect(page.getByRole("button", { name: /Notes on: Retrieval-Augmented Generation/ })).toBeVisible();

  await gotoDemoView(page, notePath);
  await removeSource.click();
  await expect(page.getByText("No topics linked yet.")).toBeVisible();
  await page.reload();
  await expect(removeSource).toHaveCount(0);
});

test("a forged source topic is not copied to the new note", async ({ page, context }) => {
  await enableDemoMode(context);
  await gotoDemoView(page, topicPath);
  await page.getByRole("button", { name: paper }).click();
  const paperPath = new URL(page.url()).pathname;
  await gotoDemoView(page, `${paperPath}?fromTopic=topic-memory`);
  const details = page.getByRole("dialog", { name: "Paper Details" });
  await details.getByRole("button", { name: "Create linked note" }).click();
  await expect(page).toHaveURL(/\/notes\//);
  await expect(page.getByText("No topics linked yet.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove Memory & Attention" })).toHaveCount(0);
});

test("reopening the paper from its library card does not keep the old topic context", async ({ page, context }) => {
  await enableDemoMode(context);
  await gotoDemoView(page, topicPath);
  await page.getByRole("button", { name: paper }).click();
  await expect(page).toHaveURL(/fromTopic=topic-ai-agents/);
  const details = page.getByRole("dialog", { name: "Paper Details" });
  await details.getByRole("button", { name: "Close details" }).click();

  await page.getByLabel("Search papers").fill("Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks");
  await page.getByRole("button", { name: /^Open paper: Retrieval-Augmented Generation/ }).click();
  await expect(page).toHaveURL(/\/papers$/);
  await details.getByRole("button", { name: "Create linked note" }).click();
  await expect(page).toHaveURL(/\/notes\//);
  await expect(page.getByText("No topics linked yet.")).toBeVisible();
  await expect(page.getByRole("button", { name: `Remove ${sourceTopic}` })).toHaveCount(0);
});
