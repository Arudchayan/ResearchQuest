import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

test("Topics search ignores surrounding whitespace and preserves the input", async ({
  context,
  page,
}) => {
  await enableDemoMode(context);
  await gotoDemoView(page, "/topics");

  const search = page.getByRole("searchbox", { name: "Search topics" });
  const topics = page.getByRole("button", { name: /^Open topic: / });
  const names = topics.getByRole("heading");
  const target = "AI Agents for Research";
  await expect(names.filter({ hasText: "Memory & Attention" })).toBeVisible();
  const initialNames = await names.allTextContents();

  for (const query of [target.toUpperCase(), `  ${target.toUpperCase()}  `]) {
    await search.fill(query);
    await expect(names).toHaveText([target]);
    await expect(search).toHaveValue(query);
  }

  await search.fill("AI  Agents");
  await expect(page.getByText("No matches found", { exact: true })).toBeVisible();

  await search.fill("   ");
  await expect(names).toHaveText(initialNames);
  await expect(search).toHaveValue("   ");
});
