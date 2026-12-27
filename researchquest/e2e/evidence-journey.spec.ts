import { expect, test, type Locator } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

const PAPER = "Lost in the Middle: How Language Models Use Long Contexts";
const IDEA = "Retrieval makes a model invent less";

/**
 * What the product is for: from a paper on the first page to a cited paragraph
 * with a counter-argument. It has to stay short, so the clicks are counted.
 */
for (const [name, viewport, touch] of [
  ["desktop", { width: 1280, height: 800 }, false],
  ["phone", { width: 390, height: 844 }, true],
] as const) {
  test.describe(name, () => {
    test.use({ viewport, hasTouch: touch });

    test("a paper becomes a cited paragraph with a counter-argument in eight clicks", async ({ page, context }) => {
      await enableDemoMode(context);
      await gotoDemoView(page, "/topics/topic-ai-agents");
      let clicks = 0;
      const click = async (control: Locator) => {
        clicks += 1;
        await control.click();
      };

      await click(page.getByRole("link", { name: PAPER }).or(page.getByRole("button", { name: PAPER })).first());
      await expect(page.getByRole("heading", { name: PAPER, level: 1 }).or(page.getByRole("heading", { name: PAPER, level: 2 }))).toBeVisible();
      await click(page.getByRole("button", { name: "Use as evidence" }));
      const form = page.getByRole("dialog", { name: "Use as evidence" });
      await click(form.getByRole("option", { name: IDEA }));
      await click(form.getByRole("radio", { name: "Challenges" }));
      await form.getByRole("textbox", { name: "Reason" }).fill("More retrieved passages can also hide the relevant one.");
      await click(form.getByRole("button", { name: "Add evidence" }));
      await click(page.locator("[data-sonner-toast]").getByRole("button", { name: "Open idea" }));
      await expect(page).toHaveURL(/\/ideas\/idea-0001$/);
      await click(page.getByRole("button", { name: "Draft from evidence" }));
      await click(page.getByRole("dialog", { name: "Draft from evidence" }).getByRole("button", { name: "Create note" }));

      await expect(page).toHaveURL(/\/notes\/[^/]+$/);
      const written = await page.evaluate(() => {
        const { notes } = JSON.parse(localStorage.getItem("rq_demo_tables_v1") ?? "{}") as { notes: { id: string; markdown_body: string }[] };
        return notes.find(({ id }) => window.location.pathname.endsWith(id))?.markdown_body ?? "";
      });
      const section = (title: string) => written.split(/^## /m).find((part) => part.startsWith(title)) ?? "";
      expect(section("The case for")).toMatch(/\(.+, \d{4}\)/);
      expect(section("The case against")).toContain("More retrieved passages can also hide the relevant one (Liu et al., 2024).");
      expect(section("References")).toContain("Lost in the middle");
      expect(clicks).toBeLessThanOrEqual(8);
    });
  });
}
