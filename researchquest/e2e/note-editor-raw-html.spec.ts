import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

const body = [
  "# Heading",
  "",
  "<em>tag</em>",
  "",
  "<script>",
  "const scriptText = 1;",
  "</script>",
  "",
  "<script type=\"application/json\">",
  "{\"jsonText\": 1}",
  "</script>",
  "",
  "<style>",
  ".styleText { color: red }",
  "</style>",
  "",
  "<p style=\"color: red\" onclick=\"run(1)\">attributes</p>",
  "",
  "```js",
  "const fenced = 1;",
  "```",
  "",
  "- first",
].join("\n");

// The bundle ships without JavaScript and CSS parsers (see vite.config.ts), so
// raw HTML carrying either must still edit, colour its tags and save.
test("a note with raw script and style stays editable and saves", async ({ context, page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await enableDemoMode(context);
  await gotoDemoView(page, "/notes/note-0006");
  await expect(page.getByRole("textbox", { name: "Note title" })).toHaveValue("Weekly reflection");

  const editor = page.locator(".cm-content");
  await editor.fill(body);
  await editor.press("Control+End");
  await editor.press("Enter");
  await editor.pressSequentially("second");

  const line = (text: string) => editor.locator(".cm-line").filter({ hasText: text });
  await expect(line("second")).toHaveText("- second");
  await expect(line("# Heading").locator("span").first()).toBeVisible();
  await expect(line("<em>tag</em>").locator("span").first()).toBeVisible();
  await expect(line("const scriptText").locator("span")).toHaveCount(0);
  await expect(line(".styleText").locator("span")).toHaveCount(0);

  await page.getByRole("button", { name: "Save now" }).click();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await page.reload();
  await expect(line("const scriptText")).toBeVisible();
  await expect(line("second")).toHaveText("- second");
  // Logged on any note, parsers or not: demo mode, the headless browser and the
  // dev server's source-identifier plugin.
  const known = /award_xp RPC failed|unload is not allowed|React\.Fragment/;
  expect(errors.filter((message) => !known.test(message))).toEqual([]);
});
