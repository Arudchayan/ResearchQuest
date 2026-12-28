import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";
import { inspector } from "./inspector";

test("a copied citation keeps italics for rich editors and no markup for plain ones", async ({
  context,
  page,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await enableDemoMode(context);
  await gotoDemoView(page, "/papers");

  await page.getByRole("button", { name: "Add paper", exact: true }).first().click();
  const add = page.getByRole("dialog", { name: "Add paper" });
  await add.getByRole("tab", { name: "By hand" }).click();
  await add.getByLabel("Title").fill("A synthetic study");
  await add.getByLabel("Authors").fill("García Márquez, Gabriel; {Synthetic Genome Project}");
  await add.getByLabel("Venue").fill("Journal of Fixtures");
  await add.getByRole("button", { name: "Add paper" }).click();

  const details = inspector(page);
  await details.getByRole("button", { name: "Cite paper" }).first().click();
  const cite = page.getByRole("dialog", { name: "Cite paper" });
  await cite.getByRole("tab", { name: "APA 7" }).click();
  await expect(cite.locator("em")).toHaveText("Journal of Fixtures");
  await cite.getByRole("button", { name: "Copy APA 7" }).click();
  await expect(cite.getByRole("button", { name: "Copied" })).toBeVisible();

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
