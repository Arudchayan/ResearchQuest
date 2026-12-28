import { expect, test } from "./demoNetwork";
import { enableDemoMode, gotoDemoView } from "./a11y";

for (const width of [390, 1280]) {
  for (const conflicting of [false, true]) {
    test(`milestone Undo preserves one ${conflicting ? "conflicting" : "matching"} stored row at ${width}px`, async ({ page, context }) => {
      await page.setViewportSize({ width, height: 850 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await enableDemoMode(context);

      const title = "Draft milestone";
      const projectName = "Milestone Undo fixture";
      const key = "rq_demo_tables_v1";
      await gotoDemoView(page, "/topics");
      await page.getByText("Projects", { exact: true }).click();
      await page.getByRole("textbox", { name: "New project" }).fill(projectName);
      await page.getByRole("button", { name: "Add project" }).click();
      await page.getByRole("textbox", { name: "New milestone" }).fill(title);
      await page.getByRole("button", { name: "Add milestone" }).click();
      await expect(page.getByRole("checkbox", { name: title, exact: true })).toBeVisible();
      const saved = await page.evaluate(({ key, title }) =>
        JSON.parse(localStorage.getItem(key)!).research_milestones.find((row: { title: string }) => row.title === title),
      { key, title });

      await page.getByRole("button", { name: "Delete milestone " + title }).click();
      await expect(page.getByRole("checkbox", { name: title, exact: true })).toHaveCount(0);
      const storedTitle = conflicting ? "Newer title from another tab" : title;
      await page.evaluate(({ key, saved, storedTitle }) => {
        const stored = JSON.parse(localStorage.getItem(key)!);
        stored.research_milestones.push({ ...saved, title: storedTitle });
        localStorage.setItem(key, JSON.stringify(stored));
      }, { key, saved, storedTitle });

      await page.getByRole("button", { name: "Undo", exact: true }).press("Enter");
      if (conflicting) {
        // The message with "Undo" has gone, and the one that took its place stays.
        await expect(page.getByRole("button", { name: "Undo", exact: true })).toHaveCount(0);
        await expect(page.getByRole("button", { name: "Retry Undo" })).toBeVisible();
        await expect(page.getByRole("checkbox", { name: title, exact: true })).toHaveCount(0);
      } else {
        await expect(page.getByRole("checkbox", { name: title, exact: true })).toHaveCount(1);
        await expect(page.getByRole("button", { name: "Undo", exact: true })).toHaveCount(0);
      }
      expect(await page.evaluate(({ key, id }) =>
        JSON.parse(localStorage.getItem(key)!).research_milestones.filter((row: { id: string }) => row.id === id),
      { key, id: saved.id })).toEqual([{ ...saved, title: storedTitle }]);

      await page.reload();
      await page.getByText("Projects", { exact: true }).click();
      await page.getByRole("combobox", { name: "Research project" }).selectOption({ label: projectName });
      await expect(page.getByRole("checkbox", { name: storedTitle, exact: true })).toHaveCount(1);
      if (conflicting) await expect(page.getByRole("checkbox", { name: title, exact: true })).toHaveCount(0);
    });
  }
}
