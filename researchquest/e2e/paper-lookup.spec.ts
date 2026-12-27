import { expect, test } from "@playwright/test";
import type { Route } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

test("DOI lookup tells outage, no match and unreadable answers apart, and can be cancelled", async ({
  context,
  page,
}) => {
  await enableDemoMode(context);
  await context.addInitScript(() => sessionStorage.setItem("rq_demo_workspace_entered", "1"));
  const cors = { "access-control-allow-origin": "*" };
  const stalled: Route[] = [];
  await context.route("https://api.crossref.org/**", async (route) => {
    const url = route.request().url();
    if (url.includes("missing")) return route.fulfill({ status: 404, headers: cors });
    if (url.includes("limited")) return route.fulfill({ status: 429, headers: cors });
    if (url.includes("garbled")) return route.fulfill({ status: 200, headers: cors, body: "<html>" });
    if (url.includes("stalled")) return void stalled.push(route);
    return route.fulfill({
      headers: cors,
      json: { message: { DOI: "10.5555/found", title: ["A synthetic found work"] } },
    });
  });

  await gotoDemoView(page, "/papers");
  await page.getByRole("button", { name: "Add Paper", exact: true }).first().click();
  const dialog = page.getByRole("dialog", { name: "Add New Paper" });
  const input = dialog.getByLabel(/Enter DOI/);
  const add = dialog.getByRole("button", { name: "Add Paper to Library" });
  const lookUp = async (doi: string) => {
    await input.fill(doi);
    await input.press("Enter");
  };

  for (const [doi, message] of [
    ["10.5555/missing", "the demo checks no other registry"],
    ["10.5555/limited", "Crossref is unavailable right now."],
    ["10.5555/garbled", "Crossref returned a response that could not be read."],
  ] as const) {
    await lookUp(doi);
    await expect(dialog.getByRole("alert")).toContainText(message);
    await expect(add).toHaveCount(0);
  }

  await lookUp("10.5555/stalled");
  await dialog.getByRole("button", { name: "Cancel lookup" }).click();
  await expect(input).toHaveValue("10.5555/stalled");
  await expect(input).toBeFocused();

  await lookUp("10.5555/found");
  await expect(dialog.getByRole("heading", { name: "A synthetic found work" })).toBeVisible();
  await expect(add).toBeEnabled();
  await expect(dialog.getByRole("alert")).toHaveCount(0);
});
