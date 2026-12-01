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
    ? { title: "The CRediT Taxonomy: Credit Where Credit Is Due", id: "paper-0006" }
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

test("opens a DOI result outside the currently loaded paper list", async ({ page, context, isMobile }) => {
  await enableDemoMode(context);
  await gotoDemoView(page, "/tasks");
  const search = page.getByRole("button", {
    name: isMobile ? "Open search" : "Search or type a command",
    exact: true,
  });
  await expect(search).toBeVisible();

  // Mimic a truncated gateway list without changing a saved demo record.
  await page.evaluate(async (modulePath) => {
    const { useLibraryStore } = await import(modulePath);
    await new Promise<void>((resolve) => {
      const removeWhenReady = () => {
        const { papers } = useLibraryStore.getState();
        if (!papers.some((item: { id: string }) => item.id === "paper-0006")) return;
        stop();
        useLibraryStore.setState({
          papers: papers.filter((item: { id: string }) => item.id !== "paper-0006"),
        });
        resolve();
      };
      const stop = useLibraryStore.subscribe(removeWhenReady);
      removeWhenReady();
    });
  }, "/src/store/libraryStore.ts");

  await search.click();
  await page.getByRole("combobox", { name: "Command Menu" }).fill("10.1087/20150211");
  await page.getByRole("option", { name: /The CRediT Taxonomy.*Paper/i }).click();
  await expect(page).toHaveURL(/\/papers\/paper-0006$/);
  await expect(page.getByRole("heading", { name: "The CRediT Taxonomy: Credit Where Credit Is Due", level: 1 })).toBeVisible();
});
