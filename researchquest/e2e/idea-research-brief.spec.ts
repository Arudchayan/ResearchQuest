import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
  test(`research brief downloads actual linked evidence at ${viewport.width}px`, async ({ context, page }) => {
    await page.setViewportSize(viewport);
    await enableDemoMode(context);
    await gotoDemoView(page, "/ideas");
    const title = "Source trail fixture";
    const body = "Hypothesis alpha.\n\n**Complete authored paragraph.**";
    await page.getByRole("button", { name: "Create a new idea" }).click();
    const capture = page.getByRole("dialog", { name: "Capture New Idea" });
    await capture.getByLabel("Title", { exact: true }).fill(title);
    await capture.getByLabel("Description").fill(body);
    await capture.getByRole("combobox", { name: "Starting stage (optional)" }).selectOption("Supported");
    await capture.getByRole("button", { name: "Create Idea" }).click();
    await expect(capture).toBeHidden();
    await page.getByRole("button", { name: `Open idea: ${title}`, exact: true }).click();
    const detail = page.getByRole("dialog", { name: "Idea Details" });
    const note = "RAG design notes";
    const papers = ["Attention Is All You Need", "ReAct: Synergizing Reasoning and Acting in Language Models"];
    await detail.getByRole("combobox", { name: "Link an existing note" }).selectOption({ label: note });
    for (const paper of papers) {
      await detail.getByRole("combobox", { name: "Link an existing paper" }).selectOption({ label: paper });
      await expect(detail.getByRole("link", { name: paper, exact: true })).toBeVisible();
    }
    await expect(detail.getByRole("link", { name: note, exact: true })).toBeVisible();
    const stored = () => page.evaluate(() => JSON.stringify(JSON.parse(localStorage.getItem("rq_demo_tables_v1") ?? "{}").ideas));
    const before = await stored();
    const opener = detail.getByRole("button", { name: "Export idea" });
    const save = async (name: string) => {
      await opener.click();
      const download = page.waitForEvent("download");
      await page.getByRole("menuitem", { name, exact: true }).click();
      const file = await download;
      return { content: await readFile(await file.path(), "utf8"), name: file.suggestedFilename() };
    };
    const plain = await save("Markdown");
    const brief = await save("Research brief (.md)");
    expect(brief.name).toMatch(/-brief-\d{4}-\d{2}-\d{2}\.md$/);
    expect(brief.content.startsWith(plain.content)).toBe(true);
    expect(plain.content).not.toContain("## Linked evidence");
    expect(brief.content).toContain(body);
    expect(brief.content).toContain("Stage: Supported");
    expect(brief.content).toContain("Note: RAG design notes");
    for (const paper of papers) expect(brief.content).toContain(`Paper: ${paper}`);
    expect(brief.content).toContain("DOI: 10.48550/arXiv.1706.03762");
    expect(brief.content).not.toContain("The Transformer architecture replaces recurrence");
    expect(await stored()).toBe(before);
    await expect(detail.getByRole("heading", { name: title, exact: true })).toBeVisible();
    await expect(opener).toBeFocused();
  });
}
