import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

test("a copied citation keeps italics for rich editors and no markup for plain ones", async ({
  context,
  page,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await enableDemoMode(context);
  await context.addInitScript(() => sessionStorage.setItem("rq_demo_workspace_entered", "1"));
  await gotoDemoView(page, "/papers");

  await page.getByRole("button", { name: "Add Paper", exact: true }).first().click();
  const add = page.getByRole("dialog", { name: "Add New Paper" });
  await add.getByRole("tab", { name: "Manual Entry" }).click();
  await add.getByLabel(/^Title/).fill("A synthetic study");
  await add.getByLabel(/^Authors/).fill("García Márquez, Gabriel; {Synthetic Genome Project}");
  await add.getByLabel(/^Venue|^Journal/).fill("Journal of Fixtures");
  await add.getByRole("button", { name: /^Add/ }).last().click();

  const details = page.getByRole("dialog", { name: "Paper Details" });
  await details.getByRole("button", { name: "Cite paper" }).first().click();
  const cite = page.getByRole("dialog", { name: "Cite Paper" });
  await cite.getByRole("tab", { name: "APA 7" }).click();
  await expect(cite.locator("em")).toHaveText("Journal of Fixtures");
  await cite.getByRole("button", { name: "Copy APA 7" }).click();
  await expect(cite.getByText("Copied!")).toBeVisible();

  const copied = await page.evaluate(async () => {
    const [item] = await navigator.clipboard.read();
    const read = async (type: string) => (await item!.getType(type)).text();
    return { html: await read("text/html"), plain: await read("text/plain") };
  });
  expect(copied.html).toContain("<i>Journal of Fixtures</i>");
  expect(copied.plain).toContain(
    "García Márquez, G., & Synthetic Genome Project",
  );
  expect(copied.plain).toContain("A synthetic study. Journal of Fixtures.");
  expect(copied.plain).not.toMatch(/<|\{/);
});
