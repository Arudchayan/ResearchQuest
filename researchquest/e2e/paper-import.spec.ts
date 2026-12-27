import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { enableDemoMode, gotoDemoView } from "./a11y";

const RIS = `TY  - JOUR
TI  - Über die Gründe
AU  - Müller, Jürgen
PY  - 2021
KW  - causality
ER  - 

TY  - JOUR
TI  - Retrieval augmented generation, again
DO  - 10.48550/arXiv.2005.11401
ER  - 
`;

test("previews a RIS file, imports the new work and offers a receipt", async ({
  context,
  page,
}) => {
  await enableDemoMode(context);
  await gotoDemoView(page, "/papers");
  await page.getByRole("button", { name: "Add Paper", exact: true }).first().click();
  const dialog = page.getByRole("dialog", { name: "Add New Paper" });

  // Both URL forms give the same record, which the demo library already holds.
  for (const form of ["abs", "pdf"]) {
    await dialog.getByLabel(/arXiv link/).fill(`https://arxiv.org/${form}/2005.11401v2`);
    await dialog.getByRole("button", { name: "Search", exact: true }).click();
    await expect(dialog.getByRole("heading", { name: /^Retrieval-Augmented/ })).toBeVisible();
    await expect(dialog.getByText(/You linked version v2/)).toBeVisible();
  }
  await dialog.getByRole("button", { name: "Add Paper to Library" }).click();
  await expect(dialog.getByRole("button", { name: "Open existing paper" })).toBeVisible();

  await dialog.getByRole("tab", { name: "Import BibTeX / RIS" }).click();
  await dialog.getByLabel(/Upload BibTeX or RIS File/).setInputFiles({
    name: "library.ris",
    mimeType: "",
    buffer: Buffer.from(RIS),
  });
  await expect(dialog.getByText("2 entries: 1 new, 1 already in library")).toBeVisible();
  await expect(dialog.getByRole("checkbox", { name: /Über die Gründe/ })).toHaveAccessibleDescription(
    "Not imported: keywords (KW).",
  );
  await dialog.getByRole("button", { name: "Import Selected (1)" }).click();
  await expect(dialog.getByText("Imported 1 of 1 entries successfully.")).toBeVisible();

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    dialog.getByRole("button", { name: "Download receipt" }).click(),
  ]);
  const receipt = JSON.parse(await readFile(await download.path(), "utf8"));
  expect(receipt.entries.map((entry: { disposition: string }) => entry.disposition)).toEqual([
    "imported",
    "already-in-library",
  ]);
  expect(receipt.entries[0].notes).toEqual(["Not imported: keywords (KW)."]);
});
