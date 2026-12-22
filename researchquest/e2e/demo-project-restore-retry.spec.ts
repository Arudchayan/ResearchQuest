import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

const key = "rq_demo_tables_v1";
const name = "Whole-project Undo fixture";
const titles = ["First evidence check", "Second evidence check"];

for (const width of [390, 1280]) {
  for (const partial of [false, true]) {
    test(`project Undo restores the exact milestones (${partial ? "retry" : "normal"}, ${width}px)`, async ({ page, context }) => {
      await page.setViewportSize({ width, height: 850 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await enableDemoMode(context);
      await context.route("**/*", route => new URL(route.request().url()).hostname === "127.0.0.1"
        ? route.continue() : route.abort());
      await gotoDemoView(page, "/topics");
      await page.getByText("Projects", { exact: true }).click();
      await page.getByRole("textbox", { name: "New project" }).fill(name);
      await page.getByRole("button", { name: "Add project" }).click();
      for (const title of titles) {
        await page.getByRole("textbox", { name: "New milestone" }).fill(title);
        await page.getByRole("button", { name: "Add milestone" }).click();
        await expect(page.getByRole("checkbox", { name: title })).toBeVisible();
      }
      const snapshot = await page.evaluate(({ key, name }) => {
        const db = JSON.parse(localStorage.getItem(key)!);
        const project = db.research_projects.find((x: { name: string }) => x.name === name);
        return { project, milestones: db.research_milestones.filter((x: { project_id: string }) => x.project_id === project.id) };
      }, { key, name });
      const read = () => page.evaluate(({ key, id }) => {
        const db = JSON.parse(localStorage.getItem(key)!);
        return { projects: db.research_projects.filter((x: { id: string }) => x.id === id),
          milestones: db.research_milestones.filter((x: { project_id: string }) => x.project_id === id) };
      }, { key, id: snapshot.project.id });

      const deletedAt = await page.evaluate(() => Date.now());
      if (partial) await page.clock.setFixedTime(deletedAt);
      await page.getByRole("button", { name: "Delete project" }).press("Enter");
      await expect(page.getByRole("button", { name: "Undo", exact: true })).toBeVisible();
      expect(await read()).toEqual({ projects: [], milestones: [] });
      const conflicting = { ...snapshot.milestones[1], project_id: "__other_project_fixture__", title: "Newer row stays" };
      const readConflict = () => page.evaluate(({ key, id }) => JSON.parse(localStorage.getItem(key)!)
        .research_milestones.filter((x: { id: string }) => x.id === id), { key, id: conflicting.id });
      if (partial) {
        await page.evaluate(({ key, conflicting }) => {
          const db = JSON.parse(localStorage.getItem(key)!);
          const other = db.research_projects[0];
          db.research_milestones.push({ ...conflicting, project_id: other.id });
          localStorage.setItem(key, JSON.stringify(db));
        }, { key, conflicting });
      }
      const conflictBefore = partial ? await readConflict() : [];
      if (partial) await page.clock.setFixedTime(deletedAt + 5900);
      await page.getByRole("button", { name: "Undo", exact: true }).press("Enter");
      const retry = page.getByRole("button", { name: "Retry Undo", exact: true });
      if (partial) {
        await expect(retry).toBeVisible();
        await expect(page.getByRole("alert")).toContainText("some milestones were not restored");
        const first = await read();
        expect(first.projects).toHaveLength(1);
        expect(first.milestones.map((x: { id: string }) => x.id)).toEqual([snapshot.milestones[0].id]);
        expect(await readConflict()).toEqual(conflictBefore);
        await page.clock.setFixedTime(deletedAt + 6100);
        await retry.press("Enter");
        await expect(retry).toBeVisible();
        expect(await read()).toEqual(first);
        expect(await readConflict()).toEqual(conflictBefore);
        await page.evaluate(({ key, id }) => {
          const db = JSON.parse(localStorage.getItem(key)!);
          db.research_milestones = db.research_milestones.filter((x: { id: string }) => x.id !== id);
          localStorage.setItem(key, JSON.stringify(db));
        }, { key, id: conflicting.id });
        await retry.press("Enter");
      }
      await expect(page.getByRole("checkbox", { name: titles[1] })).toBeVisible();
      await expect(retry).toHaveCount(0);
      await page.reload();
      await page.getByText("Projects", { exact: true }).click();
      await page.getByRole("combobox", { name: "Research project" }).selectOption({ label: name });
      for (const title of titles) await expect(page.getByRole("checkbox", { name: title })).toHaveCount(1);
      const stored = await read();
      expect(stored.projects).toHaveLength(1);
      expect(stored.projects[0]).toMatchObject({ id: snapshot.project.id, name });
      const withoutTimestamp = ({ updated_at: _updated, ...row }: Record<string, unknown>) => row;
      expect(stored.milestones.map(withoutTimestamp)).toEqual(snapshot.milestones.map(withoutTimestamp));
    });
  }
}
