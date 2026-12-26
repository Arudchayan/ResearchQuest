import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

const paper = {
  title: "Attention Is All You Need",
  doi: "10.48550/arXiv.1706.03762",
  id: "paper-0004",
};

for (const [label, query] of [
  ["title", paper.title],
  ["bare DOI", paper.doi],
  ["DOI resolver URL", `https://doi.org/${paper.doi}`],
  ["DOI prefix", "doi: 10.1087/20150211"],
] as const) {
  const expected = label === "DOI prefix"
    ? { title: "Beyond authorship: attribution, contribution, collaboration, and credit", id: "paper-0006" }
    : paper;

  test(`opens the existing paper from global search by ${label}`, async ({ page, context, isMobile }) => {
    await enableDemoMode(context);
    await gotoDemoView(page, "/tasks");
    await page.getByRole("button", {
      name: isMobile ? "Open search" : "Search or type a command",
      exact: true,
    }).click();
    await page.getByRole("combobox", { name: "Command Menu" }).fill(query);
    const hit = page.getByRole("option", { name: new RegExp(`${expected.title}.*Paper`, "i") });
    await expect(hit).toHaveCount(1);
    await hit.click();
    await expect(page).toHaveURL(new RegExp(`/papers/${expected.id}$`));
    await expect(page.getByRole("heading", { name: expected.title, exact: true, level: 1 })).toBeVisible();
  });
}

for (const target of [
  paper,
  { id: "paper-0006", title: "Beyond authorship: attribution, contribution, collaboration, and credit", doi: "10.1087/20150211" },
]) test(`opens an out-of-window DOI match for ${target.id}`, async ({ page, context, isMobile }) => {
  await enableDemoMode(context);
  await gotoDemoView(page, "/tasks");
  const search = page.getByRole("button", {
    name: isMobile ? "Open search" : "Search or type a command",
    exact: true,
  });
  await expect(search).toBeVisible();

  // Mimic a truncated gateway list without changing a saved demo record.
  await page.evaluate(async ({ modulePath, id }) => {
    const { useLibraryStore } = await import(modulePath);
    await new Promise<void>((resolve) => {
      const removeWhenReady = () => {
        const { papers } = useLibraryStore.getState();
        if (!papers.some((item: { id: string }) => item.id === id)) return;
        stop();
        useLibraryStore.setState({
          papers: papers.filter((item: { id: string }) => item.id !== id),
        });
        resolve();
      };
      const stop = useLibraryStore.subscribe(removeWhenReady);
      removeWhenReady();
    });
  }, { modulePath: "/src/store/libraryStore.ts", id: target.id });

  await search.click();
  await page.getByRole("combobox", { name: "Command Menu" }).fill(`https://doi.org/${target.doi.toLowerCase()}`);
  await page.getByRole("option", { name: new RegExp(`${target.title}.*Paper`, "i") }).click();
  await expect(page).toHaveURL(new RegExp(`/papers/${target.id}$`));
  await expect(page.getByRole("heading", { name: target.title, level: 1 })).toBeVisible();
});
