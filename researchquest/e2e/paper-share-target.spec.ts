import { expect, test } from "@playwright/test";

const { RQ_BACKUP_HEALTH_EMAIL: email, RQ_BACKUP_HEALTH_PASSWORD: password } = process.env;

test("Android-shaped share survives sign-in without lookup or save and is consumed once", async ({ page, context }) => {
  test.skip(!email || !password, "Requires a disposable signed-in fixture account");
  await context.route("**/*", route => new URL(route.request().url()).hostname === "127.0.0.1"
    ? route.continue() : route.abort());
  const mutations: string[] = [];
  page.on("request", request => {
    const path = new URL(request.url()).pathname;
    if ((path === "/rest/v1/papers" && request.method() === "POST") || path.endsWith("/fetch-paper")) {
      mutations.push(path);
    }
  });
  const payload = new URLSearchParams({ text: "Sample paper\nhttps://doi.org/10.48550/arXiv.1706.03762" });
  await page.goto(`/add-paper?${payload}`);
  await expect(page).toHaveURL(/\/papers$/);
  await page.getByLabel(/^Email$/).fill(email!);
  await page.getByLabel(/^Password$/).fill(password!);
  await page.getByRole("button", { name: "Sign in" }).click();
  const dialog = page.getByRole("dialog", { name: "Add paper" });
  await expect(dialog.getByLabel("DOI or arXiv link")).toHaveValue("10.48550/arxiv.1706.03762");
  await expect(page).toHaveURL(/\/papers$/);
  await dialog.getByRole("button", { name: "Close dialog" }).click();
  await page.getByRole("button", { name: "Add paper", exact: true }).first().click();
  await expect(dialog.getByLabel("DOI or arXiv link")).toHaveValue("");
  await expect.poll(() => mutations).toEqual([]);

  await page.goto("/add-paper?url=https%3A%2F%2Fdoi.org%2F10.1000%2Fxyz&title=T");
  await expect(dialog.getByLabel("DOI or arXiv link")).toHaveValue("10.1000/xyz");
  await expect(page).toHaveURL(/\/papers$/);
  await page.goto("/add-paper?url=https%3A%2F%2Farxiv.org%2Fabs%2F1706.03762&title=Sample");
  await expect(dialog.getByRole("textbox", { name: "Title", exact: true })).toHaveValue("Sample");
  await expect(dialog.getByLabel("URL", { exact: true })).toHaveValue("https://arxiv.org/abs/1706.03762");
  await page.goto("/add-paper?url=data%3Atext%2Fplain%2Csample");
  await expect(dialog.getByRole("alert")).toContainText("Could not use the shared link.");
  await expect(page).toHaveURL(/\/papers$/);
  expect(mutations).toEqual([]);
});

test("Chromium recognizes the manifest share target", async ({ page, context, browserName }) => {
  test.skip(browserName !== "chromium", "CDP is Chromium only");
  await page.goto("/");
  const cdp = await context.newCDPSession(page);
  const manifest = await cdp.send("Page.getAppManifest");
  expect(manifest.errors).toEqual([]);
  expect(JSON.parse(manifest.data ?? "{}").share_target).toMatchObject({
    action: "/add-paper", method: "GET", enctype: "application/x-www-form-urlencoded",
    params: { title: "title", text: "text", url: "url" },
  });
});
