import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

test("a topic drafts two claims and three traceable edges without saving workspace data", async ({ context, page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await enableDemoMode(context);
  await context.addInitScript(() => sessionStorage.setItem("rq_demo_workspace_entered", "1"));
  await gotoDemoView(page, "/topics/topic-ai-agents");
  await page.getByText("Claim-to-evidence draft", { exact: true }).press("Enter");
  const matrix = page.getByRole("region", { name: "Claim-to-evidence matrix" });
  await expect(matrix.getByText("Draft only until", { exact: false })).toBeVisible();
  await expect(matrix.getByText("Loading linked papers…")).toHaveCount(0);
  const stored = await page.evaluate(() => localStorage.getItem("rq_demo_tables_v1"));

  const addClaim = async (text: string) => {
    const input = matrix.getByRole("textbox", { name: "Claim", exact: true });
    await input.fill(text);
    await input.press("Enter");
    await expect(matrix.getByRole("heading", { name: text, exact: true })).toBeVisible();
  };
  const addEvidence = async (paperId: string, direction: string, confidence: string, locator: string, rationale: string) => {
    await matrix.getByRole("combobox", { name: "Paper", exact: true }).selectOption(paperId);
    await matrix.getByRole("combobox", { name: "Direction" }).selectOption(direction);
    await matrix.getByRole("combobox", { name: "Confidence" }).selectOption(confidence);
    await matrix.getByLabel("Citation locator").fill(locator);
    await matrix.getByLabel("Rationale").fill(rationale);
    await matrix.getByRole("button", { name: "Add evidence", exact: true }).click();
    await expect(matrix.getByRole("link", { name: new RegExp(rationale) })).toHaveAttribute(
      "href", `/papers/${paperId}?fromTopic=topic-ai-agents`,
    );
  };

  await addClaim("Retrieval can improve source coverage");
  await addEvidence("paper-0001", "supports", "high", "Page 4", "Coverage improved in the comparison");
  await addClaim("All tasks benefit equally");
  await addEvidence("paper-0004", "supports", "low", "Section 3", "The authors report a positive average");
  await addEvidence("paper-0007", "disputes", "moderate", "Figure 2", "The subgroup results differ");

  const filter = matrix.getByRole("checkbox", { name: "Disputed claims only" });
  await filter.press("Space");
  await expect(filter).toBeChecked();
  await expect(matrix.getByRole("heading", { name: "Retrieval can improve source coverage" })).toHaveCount(0);
  await expect(matrix.getByRole("heading", { name: "All tasks benefit equally" })).toBeVisible();
  await expect(matrix.getByText("Disputes · Moderate confidence · Figure 2")).toBeVisible();
  const [source] = await Promise.all([
    page.waitForEvent("popup"),
    matrix.getByRole("link", { name: /The subgroup results differ/ }).click(),
  ]);
  await expect(source).toHaveURL(/\/papers\/paper-0007\?fromTopic=topic-ai-agents$/);
  await expect(source.getByRole("dialog", { name: "Paper Details" })).toBeVisible();
  await source.close();
  await expect(matrix.getByText("Disputes · Moderate confidence · Figure 2")).toBeVisible();

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    matrix.getByRole("button", { name: "Download all claims" }).click(),
  ]);
  const draft = JSON.parse(await readFile(await download.path(), "utf8"));
  expect(draft.version).toBe(1);
  expect(draft.topic.id).toBe("topic-ai-agents");
  expect(draft.claims.map((claim: { evidence: Array<{ locator: string }> }) =>
    claim.evidence.map((edge) => edge.locator))).toEqual([["Page 4"], ["Section 3", "Figure 2"]]);
  expect(await page.evaluate(() => localStorage.getItem("rq_demo_tables_v1"))).toBe(stored);
  await page.getByRole("button", { name: "Back to topics" }).click();
  await page.getByRole("button", { name: "Open topic: Memory & Attention" }).click();
  await page.getByText("Claim-to-evidence draft", { exact: true }).press("Enter");
  await expect(matrix.getByRole("textbox", { name: "Claim", exact: true })).toBeVisible();
  await expect(matrix.getByRole("button", { name: "Download all claims" })).toHaveCount(0);
});

test("a saved matrix reopens from its topic and appears in the ordinary Notes backup", async ({ context, page }) => {
  await enableDemoMode(context);
  await context.addInitScript(() => sessionStorage.setItem("rq_demo_workspace_entered", "1"));
  await gotoDemoView(page, "/topics/topic-ai-agents");
  await page.getByText("Claim-to-evidence draft", { exact: true }).click();
  const matrix = page.getByRole("region", { name: "Claim-to-evidence matrix" });
  await matrix.getByRole("textbox", { name: "Claim", exact: true }).fill("Coverage varies by task");
  await matrix.getByRole("button", { name: "Add claim", exact: true }).click();
  await matrix.getByRole("combobox", { name: "Paper", exact: true }).selectOption("paper-0001");
  await matrix.getByRole("combobox", { name: "Direction" }).selectOption("disputes");
  await matrix.getByRole("textbox", { name: "Rationale" }).fill("The subgroup results disagree.");
  await matrix.getByRole("textbox", { name: "Citation locator" }).fill("Figure 2");
  await matrix.getByRole("button", { name: "Add evidence", exact: true }).click();
  await matrix.getByRole("checkbox", { name: "Disputed claims only" }).check();
  const save = matrix.getByRole("button", { name: "Save as note" });
  await save.click();
  await expect(matrix.getByText("Matrix saved as a note.")).toBeVisible();
  await expect(save).toBeDisabled();
  const savedHref = await matrix.getByRole("link", { name: "Open saved copy" }).getAttribute("href");
  expect(savedHref).toMatch(/^\/notes\/[^/]+$/);
  await page.reload();
  await page.getByText("Claim-to-evidence draft", { exact: true }).click();
  const savedLink = matrix.getByRole("link", { name: "Evidence matrix: AI Agents for Research" });
  await expect(savedLink).toHaveAttribute("href", savedHref!);
  const [note] = await Promise.all([page.waitForEvent("popup"), savedLink.click()]);
  await expect(note.getByRole("textbox", { name: "Note title" })).toHaveValue("Evidence matrix: AI Agents for Research");
  await note.getByRole("button", { name: "Preview", exact: true }).click();
  await expect(note.getByRole("heading", { name: "Coverage varies by task" })).toBeVisible();
  await expect(note.locator(".prose").getByText(/Locator: Figure 2/)).toBeVisible();
  await expect(note.locator(".prose").getByRole("link", { name: /Retrieval-Augmented Generation/ }))
    .toHaveAttribute("href", "../papers/paper-0001?fromTopic=topic-ai-agents");
  await note.close();
  await gotoDemoView(page, "/notes");
  await page.getByRole("button", { name: "Data & Backup" }).click();
  const dialog = page.getByRole("dialog", { name: "Data Management" });
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    dialog.getByRole("button", { name: /Download Backup/ }).click(),
  ]);
  const backup = JSON.parse(await readFile(await download.path(), "utf8"));
  const matching = backup.notes.filter((record: { id: string }) => record.id === savedHref?.split("/").at(-1));
  expect(matching).toEqual([expect.objectContaining({
    markdown_body: expect.stringContaining("Locator: Figure 2"),
    linked_entity_ids: ["topic-ai-agents", "paper-0001"],
    tags: ["claim-evidence-matrix"],
  })]);
});
