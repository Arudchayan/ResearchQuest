import { expect, test, type Page } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

const SHARED_PAPER = "Attention Is All You Need";

async function openTopic(page: Page, id: string) {
  await gotoDemoView(page, `/topics/${id}`);
  await expect(page.getByRole("heading", { name: "Connected work" })).toBeVisible();
}

function roleSelect(page: Page) {
  return page.getByLabel(`Role of ${SHARED_PAPER} in this topic`);
}

test("a shared paper keeps an independent reading role in each topic after reload", async ({ context, page }) => {
  await enableDemoMode(context);
  await context.addInitScript(() => sessionStorage.setItem("rq_demo_workspace_entered", "1"));

  await openTopic(page, "topic-ai-agents");
  await roleSelect(page).selectOption("starting_point");
  await expect(roleSelect(page)).toHaveValue("starting_point");

  await openTopic(page, "topic-memory");
  await expect(roleSelect(page)).toHaveValue("");
  await roleSelect(page).selectOption("competing_evidence");

  for (const [topic, role] of [
    ["topic-ai-agents", "starting_point"],
    ["topic-memory", "competing_evidence"],
  ]) {
    await page.reload();
    await openTopic(page, topic!);
    await expect(roleSelect(page)).toHaveValue(role!);
  }
});

test("Remove from topic keeps the paper and its other topic after reload", async ({ context, page }) => {
  await enableDemoMode(context);
  await context.addInitScript(() => sessionStorage.setItem("rq_demo_workspace_entered", "1"));

  await openTopic(page, "topic-memory");
  const row = page.getByRole("listitem").filter({ hasText: SHARED_PAPER });
  await row.getByRole("button", { name: "Remove from topic" }).click();
  const dialog = page.getByRole("alertdialog", { name: "Remove from topic" });
  await expect(dialog).toContainText("only removes the link");
  await dialog.getByRole("button", { name: "Remove from topic" }).click();
  await expect(row).toHaveCount(0);

  await page.reload();
  await openTopic(page, "topic-memory");
  await expect(page.getByText(SHARED_PAPER, { exact: true })).toHaveCount(0);
  await openTopic(page, "topic-ai-agents");
  await expect(page.getByText(SHARED_PAPER, { exact: true })).toBeVisible();
  await gotoDemoView(page, "/papers");
  await expect(page.getByText(SHARED_PAPER).first()).toBeVisible();
});

test("an existing note can be attached from an empty topic and survives a reload", async ({ context, page }) => {
  await enableDemoMode(context);
  await context.addInitScript(() => sessionStorage.setItem("rq_demo_workspace_entered", "1"));
  await gotoDemoView(page, "/topics");

  await page.getByRole("button", { name: "New Topic" }).click();
  await page.getByRole("textbox", { name: "Topic name" }).fill("Fresh topic");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByText("No notes linked yet.")).toBeVisible();
  // Attaching must not drop the selected topic.
  const topicHeading = page.locator("#main-content h2.text-2xl", { hasText: /^Fresh topic$/ });
  await expect(topicHeading).toBeVisible();

  await page.getByRole("button", { name: "Add existing notes" }).click();
  const dialog = page.getByRole("dialog", { name: "Add existing notes" });
  await dialog.getByLabel("Search existing notes").fill("rag design");
  await expect(dialog.getByText("RAG design notes")).toBeVisible();
  await expect(dialog.getByText("Weekly reflection")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Add RAG design notes to Fresh topic" }).click();
  await expect(dialog.getByText("Linked")).toBeVisible();
  await dialog.getByRole("button", { name: "Done" }).click();

  const notes = page.getByRole("list", { name: "Linked notes" });
  await expect(notes.getByText("RAG design notes")).toBeVisible();
  await expect(topicHeading).toBeVisible();

  await page.reload();
  await page.getByRole("button", { name: "Open topic: Fresh topic" }).click();
  await expect(page.getByRole("list", { name: "Linked notes" }).getByText("RAG design notes")).toBeVisible();
});

test("Connected work searches only this topic's papers", async ({ context, page }) => {
  await enableDemoMode(context);
  await context.addInitScript(() => sessionStorage.setItem("rq_demo_workspace_entered", "1"));
  await openTopic(page, "topic-ai-agents");

  await page.getByLabel("Search connected work").fill("attention");
  const papers = page.getByRole("list", { name: "Linked papers" });
  await expect(papers.getByRole("listitem")).toHaveCount(1);
  await expect(papers).toContainText(SHARED_PAPER);
  // Another paper in the library that mentions attention is not linked here.
  await page.getByLabel("Search connected work").fill("Ten Simple Rules");
  await expect(papers).toHaveText("No papers in this topic match “Ten Simple Rules”.");
  await page.getByLabel("Search connected work").fill("attention");
  await papers.getByRole("button", { name: new RegExp(`^${SHARED_PAPER}`) }).click();
  await expect(page).toHaveURL(/\/papers\/paper-0004\?fromTopic=topic-ai-agents$/);
});
