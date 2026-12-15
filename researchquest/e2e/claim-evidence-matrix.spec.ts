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
  await expect(matrix.getByText("Draft only.", { exact: false })).toBeVisible();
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
