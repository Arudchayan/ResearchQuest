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
  await page.reload();
  await page.getByText("Claim-to-evidence draft", { exact: true }).press("Enter");
  await matrix.getByRole("textbox", { name: "Claim", exact: true }).fill("Already in this draft");
  await matrix.getByRole("button", { name: "Add claim", exact: true }).click();
  const input = matrix.getByLabel("Add claims from a downloaded draft");
  await input.setInputFiles({
    name: "other-topic.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ ...draft, topic: { id: "topic-memory" } })),
  });
  await expect(matrix.getByRole("alert")).toContainText("different topic");
  await expect(matrix.getByRole("heading", { name: "Already in this draft" })).toBeVisible();
  await expect(matrix.getByRole("heading", { name: "All tasks benefit equally" })).toHaveCount(0);
  await input.setInputFiles({ name: "matrix.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(draft)) });
  await expect(matrix.getByRole("heading", { name: "Already in this draft" })).toBeVisible();
  await expect(matrix.getByRole("heading", { name: "All tasks benefit equally" })).toBeVisible();
  await expect(matrix.getByText("Disputes · Moderate confidence · Figure 2")).toBeVisible();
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
  await note.getByRole("radio", { name: "Preview", exact: true }).click();
  await expect(note.getByRole("heading", { name: "Coverage varies by task" })).toBeVisible();
  await expect(note.locator(".prose").getByText(/Locator: Figure 2/)).toBeVisible();
  await expect(note.locator(".prose").getByRole("link", { name: "Open current paper record" }))
    .toHaveAttribute("href", "../papers/paper-0001?fromTopic=topic-ai-agents");
  await expect(note.locator(".prose")).not.toContainText("researchquest:matrix-snapshot");
  await note.close();
  await matrix.getByRole("textbox", { name: "Claim", exact: true }).fill("Keep this unsaved claim");
  await matrix.getByRole("button", { name: "Add claim", exact: true }).click();
  const storedBeforeReopen = await page.evaluate(() => localStorage.getItem("rq_demo_tables_v1"));
  await matrix.getByRole("button", { name: "Add saved snapshot" }).click();
  await expect(matrix.getByRole("heading", { name: "Keep this unsaved claim" })).toBeVisible();
  await expect(matrix.getByRole("heading", { name: "Coverage varies by task" })).toBeVisible();
  await expect(matrix.getByText(/Disputes.*Figure 2/)).toBeVisible();
  await expect(matrix.getByText(/Nothing was saved to your account/)).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("rq_demo_tables_v1"))).toBe(storedBeforeReopen);
  await expect(matrix.getByRole("link", { name: "Evidence matrix: AI Agents for Research" })).toHaveCount(1);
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

test("two locators keep the captured title, DOI and PDF after the linked paper changes and is removed", async ({ context, page }) => {
  await enableDemoMode(context);
  await context.addInitScript(() => sessionStorage.setItem("rq_demo_workspace_entered", "1"));
  await context.route("**/src/lib/demoSupabase.ts", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: `${await response.text()}
      window.setMatrixSource = async (version) => {
        if (version === "unlink") {
          return demoSupabase.from("topic_papers").delete().eq("topic_id", "topic-ai-agents").eq("paper_id", "paper-0001");
        }
        return demoSupabase.from("papers").update({
          title: "Synthetic study " + version,
          doi: "10.1000/" + version,
          source_url: "https://example.invalid/" + version + ".pdf",
        }).eq("id", "paper-0001");
      };
    ` });
  });
  await gotoDemoView(page, "/topics/topic-ai-agents");
  await page.getByText("Claim-to-evidence draft", { exact: true }).click();
  const matrix = page.getByRole("region", { name: "Claim-to-evidence matrix" });
  const refresh = page.getByRole("button", { name: "Refresh", exact: true });
  async function revise(version: string) {
    const result = await page.evaluate((value) => Reflect.get(window, "setMatrixSource")(value), version);
    expect(result.error).toBeNull();
    await refresh.click();
  }

  await revise("v1");
  await matrix.getByRole("textbox", { name: "Claim", exact: true }).fill("One original source, two passages");
  await matrix.getByRole("button", { name: "Add claim", exact: true }).click();
  for (const [index, locator] of ["Page 4", "Figure 2"].entries()) {
    await matrix.getByRole("combobox", { name: "Paper", exact: true }).selectOption({ label: "Synthetic study v1" });
    await matrix.getByRole("textbox", { name: "Rationale" }).fill(`Evidence ${index + 1}`);
    await matrix.getByRole("textbox", { name: "Citation locator" }).fill(locator);
    await matrix.getByRole("button", { name: "Add evidence", exact: true }).click();
  }

  await revise("v7");
  await expect(matrix.getByRole("option", { name: "Synthetic study v7" })).toHaveCount(1);
  await expect(matrix.getByText("Recorded: Synthetic study v1", { exact: true })).toHaveCount(2);
  await revise("unlink");
  await expect(matrix.getByText(/paper unavailable/)).toHaveCount(2);
  await matrix.getByRole("button", { name: "Save as note" }).click();
  const [saved] = await Promise.all([
    page.waitForEvent("popup"),
    matrix.getByRole("link", { name: "Open saved copy" }).click(),
  ]);
  await saved.getByRole("radio", { name: "Preview", exact: true }).click();
  const preview = saved.locator(".prose");
  await expect(preview.getByText(/Locator: Page 4/)).toBeVisible();
  await expect(preview.getByText(/Locator: Figure 2/)).toBeVisible();
  await expect(preview.getByText(/Recorded at attachment: Synthetic study v1 · DOI: 10\.1000\/v1 · Original URL: https:\/\/example\.invalid\/v1\.pdf/)).toHaveCount(2);
  await expect(preview.getByText(/Synthetic study v7/)).toHaveCount(0);
  await expect(preview.getByRole("link", { name: "Open current paper record" })).toHaveCount(0);
  await expect(preview.getByText(/Paper no longer linked/)).toHaveCount(2);
  await saved.close();
  await page.reload();
  await page.getByText("Claim-to-evidence draft", { exact: true }).click();
  await matrix.getByRole("button", { name: "Add saved snapshot" }).click();
  await expect(matrix.getByText("Recorded: Synthetic study v1", { exact: true })).toHaveCount(2);
  await expect(matrix.getByText(/confidence · Page 4/)).toBeVisible();
  await expect(matrix.getByText(/confidence · Figure 2/)).toBeVisible();
  await expect(matrix.getByText(/paper unavailable/)).toHaveCount(2);
});

test("combined drafts over the download limit remain editable and do not download", async ({ context, page }) => {
  await enableDemoMode(context);
  await context.addInitScript(() => sessionStorage.setItem("rq_demo_workspace_entered", "1"));
  await gotoDemoView(page, "/topics/topic-ai-agents");
  await page.getByText("Claim-to-evidence draft", { exact: true }).click();
  const matrix = page.getByRole("region", { name: "Claim-to-evidence matrix" });
  const input = matrix.getByLabel("Add claims from a downloaded draft");
  const evidence = Array.from({ length: 190 }, () => ({
    paperId: "removed-fixture-paper", direction: "supports", confidence: "high",
    rationale: "A local reference", locator: "Page 4", paperTitle: "界".repeat(2000),
  }));
  for (const text of ["First imported claim", "Second imported claim"]) {
    const buffer = Buffer.from(JSON.stringify({
      format: "researchquest-claim-evidence-draft", version: 1, topic: { id: "topic-ai-agents" },
      claims: [{ text, evidence }],
    }));
    expect(buffer.length).toBeLessThan(2 * 1024 * 1024);
    await input.setInputFiles({ name: "matrix.json", mimeType: "application/json", buffer });
    await expect(matrix.getByRole("heading", { name: text })).toBeVisible();
  }
  let downloads = 0;
  page.on("download", () => { downloads++; });
  await matrix.getByRole("button", { name: "Download all claims" }).click();
  await expect(matrix.getByRole("alert")).toContainText("2 MiB reopen limit");
  await expect(matrix.getByRole("heading", { name: "First imported claim" })).toBeVisible();
  await expect(matrix.getByRole("heading", { name: "Second imported claim" })).toBeVisible();
  expect(downloads).toBe(0);
  await expect(matrix.getByRole("textbox", { name: "Claim", exact: true })).toBeEditable();
});

test("transferring into a separate workspace appends with explicit destination links only", async ({ browser }) => {
  const from = await browser.newContext();
  const to = await browser.newContext();
  try {
    for (const context of [from, to]) {
      await enableDemoMode(context);
      await context.addInitScript(() => sessionStorage.setItem("rq_demo_workspace_entered", "1"));
    }
    const source = await from.newPage();
    await gotoDemoView(source, "/topics/topic-ai-agents");
    await source.getByText("Claim-to-evidence draft", { exact: true }).click();
    const sourceMatrix = source.getByRole("region", { name: "Claim-to-evidence matrix" });
    await sourceMatrix.getByRole("textbox", { name: "Claim", exact: true }).fill("Transfer this original claim");
    await sourceMatrix.getByRole("button", { name: "Add claim", exact: true }).click();
    for (const [paper, locator] of [["paper-0001", "Page 4"], ["paper-0004", "Figure 2"]] as const) {
      await sourceMatrix.getByRole("combobox", { name: "Paper", exact: true }).selectOption(paper);
      await sourceMatrix.getByRole("textbox", { name: "Rationale" }).fill(`Evidence at ${locator}`);
      await sourceMatrix.getByRole("textbox", { name: "Citation locator" }).fill(locator);
      await sourceMatrix.getByRole("button", { name: "Add evidence", exact: true }).click();
    }
    const [download] = await Promise.all([
      source.waitForEvent("download"),
      sourceMatrix.getByRole("button", { name: "Download all claims" }).click(),
    ]);
    const file = { name: "matrix.json", mimeType: "application/json", buffer: await readFile(await download.path()) };
    const sourceStored = await source.evaluate(() => localStorage.getItem("rq_demo_tables_v1"));
    const destination = await to.newPage();
    await gotoDemoView(destination, "/topics/topic-memory");
    await destination.getByText("Claim-to-evidence draft", { exact: true }).click();
    const matrix = destination.getByRole("region", { name: "Claim-to-evidence matrix" });
    await matrix.getByRole("textbox", { name: "Claim", exact: true }).fill("Existing destination draft claim");
    await matrix.getByRole("button", { name: "Add claim", exact: true }).click();
    const destStored = await destination.evaluate(() => localStorage.getItem("rq_demo_tables_v1"));
    await matrix.getByLabel("Add claims from a downloaded draft").setInputFiles(file);
    await expect(matrix.getByRole("alert")).toContainText("different topic");
    await matrix.getByText("Restore a matrix from another topic or account", { exact: true }).click();
    await matrix.getByLabel("Choose a matrix to transfer").setInputFiles(file);
    await expect(matrix.getByRole("heading", { name: "Transfer this original claim" })).toHaveCount(0);
    await expect(matrix.getByRole("combobox", { name: /^Paper 1:/ })).toHaveValue("");
    await expect(matrix.getByRole("combobox", { name: /^Paper 2:/ })).toHaveValue("");
    await matrix.getByRole("combobox", { name: /^Paper 1:/ }).selectOption("paper-0002");
    await matrix.getByRole("button", { name: "Add transferred claims to this draft" }).click();
    await expect(matrix.getByRole("heading", { name: "Transfer this original claim" })).toBeVisible();
    await expect(matrix.getByRole("heading", { name: "Existing destination draft claim" })).toBeVisible();
    await expect(matrix.getByRole("link", { name: /Evidence at Page 4/ })).toHaveAttribute("href", "/papers/paper-0002?fromTopic=topic-memory");
    await expect(matrix.getByText("Evidence at Figure 2 (paper unavailable)")).toBeVisible();
    expect(await destination.evaluate(() => localStorage.getItem("rq_demo_tables_v1"))).toBe(destStored);
    expect(await source.evaluate(() => localStorage.getItem("rq_demo_tables_v1"))).toBe(sourceStored);
    await matrix.getByRole("button", { name: "Save as note" }).click();
    await expect(matrix.getByText("Matrix saved as a note.")).toBeVisible();
    await destination.reload();
    await destination.getByText("Claim-to-evidence draft", { exact: true }).click();
    await matrix.getByRole("button", { name: "Add saved snapshot" }).click();
    await expect(matrix.getByRole("link", { name: /Evidence at Page 4/ })).toHaveAttribute("href", "/papers/paper-0002?fromTopic=topic-memory");
    await expect(matrix.getByText("Evidence at Figure 2 (paper unavailable)")).toBeVisible();
    const [v2Download] = await Promise.all([
      destination.waitForEvent("download"),
      matrix.getByRole("button", { name: "Download all claims" }).click(),
    ]);
    await source.reload();
    await source.getByText("Claim-to-evidence draft", { exact: true }).click();
    await sourceMatrix.getByText("Restore a matrix from another topic or account", { exact: true }).click();
    await sourceMatrix.getByLabel("Choose a matrix to transfer").setInputFiles({
      name: "matrix-v2.json", mimeType: "application/json", buffer: await readFile(await v2Download.path()),
    });
    await expect(sourceMatrix.getByRole("combobox", { name: /^Paper 1:/ })).toHaveValue("");
    await sourceMatrix.getByRole("combobox", { name: /^Paper 2:.*Figure 2/ }).selectOption("paper-0004");
    await sourceMatrix.getByRole("button", { name: "Add transferred claims to this draft" }).click();
    await expect(sourceMatrix.getByText("Evidence at Page 4 (paper unavailable)")).toBeVisible();
    await expect(sourceMatrix.getByRole("link", { name: /Evidence at Figure 2/ }))
      .toHaveAttribute("href", "/papers/paper-0004?fromTopic=topic-ai-agents");
    expect(await source.evaluate(() => localStorage.getItem("rq_demo_tables_v1"))).toBe(sourceStored);
  } finally {
    await from.close();
    await to.close();
  }
});

test("transfer does not group recorded versions that shared a previous paper link", async ({ context, page }) => {
  await enableDemoMode(context);
  await context.addInitScript(() => sessionStorage.setItem("rq_demo_workspace_entered", "1"));
  await gotoDemoView(page, "/topics/topic-memory");
  await page.getByText("Claim-to-evidence draft", { exact: true }).click();
  const matrix = page.getByRole("region", { name: "Claim-to-evidence matrix" });
  await matrix.getByText("Restore a matrix from another topic or account").click();
  const evidence = ["Page 4", "Figure 2"].map((locator, i) => ({
    paperId: "same-intermediate-paper", paperTitle: "Same study title", locator,
    direction: "supports", confidence: "high",
    rationale: `Recorded evidence at ${locator}`,
    sourceUrl: `https://example.invalid/${i ? "publication" : "preprint"}.pdf`,
  }));
  await matrix.getByLabel("Choose a matrix to transfer").setInputFiles({
    name: "study.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({
      format: "researchquest-claim-evidence-draft", version: 1, topic: { id: "intermediate", name: "Intermediate topic" },
      claims: [{ text: "Compare versions", evidence }],
    })),
  });
  const preprint = matrix.getByRole("combobox", { name: /Page 4.*preprint\.pdf/ });
  const publication = matrix.getByRole("combobox", { name: /Figure 2.*publication\.pdf/ });
  await expect(preprint).toHaveValue("");
  await expect(publication).toHaveValue("");
  await preprint.selectOption("paper-0002");
  await matrix.getByRole("button", { name: "Add transferred claims to this draft" }).click();
  await expect(matrix.getByRole("link", { name: /Recorded evidence at Page 4/ }))
    .toHaveAttribute("href", "/papers/paper-0002?fromTopic=topic-memory");
  await expect(matrix.getByText("Recorded evidence at Figure 2 (paper unavailable)")).toBeVisible();
});

for (const width of [390, 1280]) {
  test(`a saved matrix links to Connected work only on explicit activation at ${width}px`, async ({ context, page }) => {
    await enableDemoMode(context);
    await context.addInitScript(() => sessionStorage.setItem("rq_demo_workspace_entered", "1"));
    await page.setViewportSize({ width, height: 844 });
    await gotoDemoView(page, "/topics/topic-ai-agents");
    await page.getByText("Claim-to-evidence draft", { exact: true }).click();
    const matrix = page.getByRole("region", { name: "Claim-to-evidence matrix" });
    await matrix.getByRole("textbox", { name: "Claim", exact: true }).fill("Keep this hidden supporting claim");
    await matrix.getByRole("button", { name: "Add claim", exact: true }).click();
    await matrix.getByRole("combobox", { name: "Paper", exact: true }).selectOption("paper-0001");
    await matrix.getByRole("textbox", { name: "Rationale" }).fill("Keep the original source");
    await matrix.getByRole("textbox", { name: "Citation locator" }).fill("Page 4");
    await matrix.getByRole("button", { name: "Add evidence", exact: true }).click();
    await matrix.getByRole("textbox", { name: "Claim", exact: true }).fill("A disputed claim");
    await matrix.getByRole("button", { name: "Add claim", exact: true }).click();
    await matrix.getByRole("combobox", { name: "Paper", exact: true }).selectOption("paper-0004");
    await matrix.getByRole("combobox", { name: "Direction" }).selectOption("disputes");
    await matrix.getByRole("textbox", { name: "Rationale" }).fill("Keep the second source");
    await matrix.getByRole("textbox", { name: "Citation locator" }).fill("Figure 2");
    await matrix.getByRole("button", { name: "Add evidence", exact: true }).click();
    await matrix.getByRole("checkbox", { name: "Disputed claims only" }).check();
    await matrix.getByRole("button", { name: "Save as note" }).click();
    await expect(matrix.getByText("Matrix saved as a note.")).toBeVisible();
    const savedHref = await matrix.getByRole("link", { name: "Open saved copy" }).getAttribute("href");
    const id = savedHref?.split("/").at(-1) ?? "";
    expect(id).not.toBe("");
    const snapshot = () => page.evaluate(noteId => {
      const data = JSON.parse(localStorage.getItem("rq_demo_tables_v1") || "{}");
      return {
        notes: data.notes.filter((note: { id: string }) => note.id === noteId),
        links: data.topic_notes.filter((row: { note_id: string }) => row.note_id === noteId),
      };
    }, id);
    const before = await snapshot();
    expect(before.notes).toHaveLength(1);
    expect(before.links).toHaveLength(0);
    expect(before.notes[0].markdown_body).toContain("Keep this hidden supporting claim");
    expect(before.notes[0].markdown_body).toContain("A disputed claim");
    expect(before.notes[0].linked_entity_ids).toEqual(["topic-ai-agents", "paper-0001", "paper-0004"]);

    const link = matrix.getByRole("button", { name: "Link saved matrix note to this topic" });
    await link.focus();
    await link.press("Enter");
    const linked = matrix.getByRole("button", { name: "Linked to this topic" });
    await expect(linked).toHaveAttribute("aria-disabled", "true");
    await expect(linked).toBeFocused();
    await expect(matrix.getByText("Saved matrix note linked to this topic.")).toBeVisible();
    await expect(page.getByRole("list", { name: "Linked notes" }).getByText("Evidence matrix: AI Agents for Research", { exact: true })).toBeVisible();
    const after = await snapshot();
    expect(after.notes).toEqual(before.notes);
    expect(after.links).toEqual([expect.objectContaining({ topic_id: "topic-ai-agents", note_id: id })]);
    // A repeated keyboard activation cannot add another junction or note.
    await linked.press("Enter");
    expect(await snapshot()).toEqual(after);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
    await page.reload();
    await expect(page.getByRole("list", { name: "Linked notes" }).getByText("Evidence matrix: AI Agents for Research", { exact: true })).toHaveCount(1);
    expect(await snapshot()).toEqual(after);
  });
}
