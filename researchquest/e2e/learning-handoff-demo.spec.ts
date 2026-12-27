import { expect, test } from "./demoNetwork";
import { seededTopicDetailHeading } from "./a11y";

const lessonUrl = "https://lp.arudchayan.com/learn/bioinformatics-algorithms-lab/sequence-to-alignment/";
const prompt = "Compare two DNA sequences and explain what a gap represents.";
const handoff = `/tasks?source=learning-platform&subject=Biology&lesson=Cells&title=Review%20cells&lessonUrl=${encodeURIComponent(lessonUrl)}&prompt=${encodeURIComponent(prompt)}`;

test("a demo visitor reaches an editable lesson task draft", async ({ page }) => {
  await page.goto(handoff);
  const demoEntry = page.locator("[data-rq-demo-entry]").first();
  await expect(demoEntry).toBeVisible();
  await expect(demoEntry).toHaveAttribute("href", handoff);
  await demoEntry.click();

  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByRole("heading", { name: "New task" })).toBeVisible();
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("Review cells");
  await expect(page.getByLabel("Description (Optional)")).toHaveValue(/Subject: Biology/);
  await expect(page.getByLabel("Description (Optional)")).toHaveValue(/Suggested investigation: Compare two DNA sequences/);
  await expect(page.getByLabel("Category", { exact: true })).toHaveValue("Study");
  await expect(page.getByRole("link", { name: "Back to lesson" })).toHaveAttribute("href", lessonUrl);
  await expect(page).toHaveURL(/\/tasks$/);

  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "New task" }).first().click();
  await expect(page.getByRole("link", { name: "Back to lesson" })).toHaveCount(0);
});

test("a retired Atlas handoff returns to the canonical lesson", async ({ page }) => {
  const retiredLessonUrl = lessonUrl.replace("lp.arudchayan.com", "learning-platform-chi-ten.vercel.app");
  const retiredHandoff = handoff.replace(encodeURIComponent(lessonUrl), encodeURIComponent(retiredLessonUrl));
  await page.goto(retiredHandoff);
  await page.locator("[data-rq-demo-entry]").first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("link", { name: "Back to lesson" })).toHaveAttribute("href", lessonUrl);
  await expect(dialog.getByLabel("Description (Optional)")).toHaveValue(new RegExp(lessonUrl.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
});

test("a saved demo task retains the exact Atlas return link", async ({ page }) => {
  await page.goto(handoff);
  await page.locator("[data-rq-demo-entry]").first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Title", { exact: true }).fill("Review cells and explain the gap");
  await dialog.locator("form").evaluate((form: HTMLFormElement) => {
    form.requestSubmit();
    form.requestSubmit();
  });
  await expect(dialog).toHaveCount(0);
  const savedTask = page.getByRole("heading", { name: "Review cells and explain the gap" });
  await expect(savedTask).toBeVisible();
  await expect(savedTask).toHaveCount(1);
  const returnLinks = page.getByRole("link", { name: "Return to lesson" });
  await expect(returnLinks).toHaveCount(1);
  await expect(returnLinks).toHaveAttribute("href", lessonUrl);
});

test("a failed save keeps the handoff draft editable", async ({ page }) => {
  await page.goto(handoff);
  await page.locator("[data-rq-demo-entry]").first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Description (Optional)").fill("x".repeat(1001));
  await dialog.getByRole("button", { name: "Create", exact: true }).click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("alert")).toContainText("Description must be 1000 characters or fewer");
  await expect(dialog.getByLabel("Title", { exact: true })).toHaveValue("Review cells");
  await expect(dialog.getByLabel("Description (Optional)")).toHaveValue("x".repeat(1001));
  await dialog.getByLabel("Description (Optional)").fill("A shorter investigation.");
  await dialog.getByRole("button", { name: "Create", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Review cells", exact: true })).toHaveCount(1);
});

test("the static demo link preserves the handoff before React mounts", async ({ page }) => {
  let firstModule = true;
  await page.route("**/src/main.tsx", (route) => {
    if (firstModule) {
      firstModule = false;
      return route.abort();
    }
    return route.continue();
  });
  await page.goto(handoff, { waitUntil: "domcontentloaded" });
  const staticEntry = page.locator("#rq-static-gate [data-rq-demo-entry]");
  await expect(staticEntry).toHaveAttribute("href", handoff);
  await staticEntry.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("Review cells");
  await expect(page.getByRole("link", { name: "Back to lesson" })).toHaveAttribute("href", lessonUrl);
});

test("ordinary demo entry still opens the seeded topic", async ({ page }) => {
  await page.goto("/");
  const demoEntry = page.locator("[data-rq-demo-entry]").first();
  await expect(demoEntry).toHaveAttribute("href", "/topics/topic-ai-agents");
  await demoEntry.click();
  await expect(page).toHaveURL(/\/topics\/topic-ai-agents$/);
  await expect(seededTopicDetailHeading(page)).toBeVisible();
});

const otherLessonUrl = "https://lp.arudchayan.com/learn/analysis-2/12-5/";
const otherHandoff = `/tasks?source=learning-platform&title=Second%20lesson&lessonUrl=${encodeURIComponent(otherLessonUrl)}`;

async function enterDemo(page: import("@playwright/test").Page, path: string) {
  await page.goto(path);
  await page.locator("[data-rq-demo-entry]").first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
}

test("a reloaded unsubmitted handoff can be resumed and discarded for good", async ({ page }) => {
  await enterDemo(page, handoff);
  await page.getByLabel("Title", { exact: true }).fill("Edited before reload");
  await page.reload();
  const notice = page.getByRole("status").filter({ hasText: "Unfinished Learning Atlas task: Edited before reload" });
  await expect(notice).toBeVisible();
  await notice.getByRole("button", { name: "Resume" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Title", { exact: true })).toHaveValue("Edited before reload");
  await expect(dialog.getByRole("link", { name: "Back to lesson" })).toHaveAttribute("href", lessonUrl);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Tasks", exact: true })).toBeVisible();
  await expect(page.getByText("Unfinished Learning Atlas task")).toHaveCount(0);

});

test("a second handoff for a queued lesson offers the first task before any duplicate", async ({ page }) => {
  await enterDemo(page, handoff);
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.evaluate((path) => {
    window.history.pushState({}, "", path);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }, handoff);
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(/Already queued: Review cells/)).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Create", exact: true })).toBeDisabled();
  await dialog.getByRole("button", { name: "Open existing task" }).click();
  await expect(page.getByRole("heading", { name: "Edit task" })).toBeVisible();
  await expect(dialog.getByLabel("Title", { exact: true })).toHaveValue("Review cells");
  // The existing task opens pristine, so closing it asks nothing.
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Review cells", exact: true })).toHaveCount(1);
});

test("a new handoff is staged while the composer holds unsaved edits", async ({ page }) => {
  await enterDemo(page, handoff);
  await page.getByLabel("Title", { exact: true }).fill("My unsaved edit");
  await page.evaluate((path) => {
    window.history.pushState({}, "", path);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }, otherHandoff);
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(/New lesson waiting: Second lesson/)).toBeVisible();
  await expect(dialog.getByLabel("Title", { exact: true })).toHaveValue("My unsaved edit");
  await dialog.getByRole("button", { name: "Replace my draft" }).click();
  await expect(dialog.getByLabel("Title", { exact: true })).toHaveValue("Second lesson");
  // The replacement is a new starting point; only edits to it need confirming.
  await dialog.getByLabel("Title", { exact: true }).fill("Second lesson, edited");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  const confirm = page.getByRole("alertdialog", { name: "Discard changes?" });
  await confirm.getByRole("button", { name: "Keep editing" }).click();
  await dialog.getByLabel("Title", { exact: true }).fill("Second lesson");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("lesson tasks group by course with counts and a manual Study task stays outside", async ({ page }) => {
  await enterDemo(page, handoff);
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  for (const [title, url] of [
    ["Analysis A", otherLessonUrl],
    ["Analysis B", "https://lp.arudchayan.com/learn/analysis-2/12-6/"],
  ]) {
    await page.evaluate((path) => {
      window.history.pushState({}, "", path);
      window.dispatchEvent(new PopStateEvent("popstate"));
    }, `/tasks?source=learning-platform&title=${encodeURIComponent(title)}&lessonUrl=${encodeURIComponent(url)}`);
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
  await page.getByRole("button", { name: "New task" }).first().click();
  await page.getByLabel("Title", { exact: true }).fill("Manual study");
  await page.getByLabel("Category", { exact: true }).selectOption("Study");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  const course = page.getByLabel("Filter by course");
  await expect(course.locator("option")).toHaveText(["All courses", "Analysis 2 (2)", "Bioinformatics algorithms lab (1)"]);
  await course.selectOption({ label: "Analysis 2 (2)" });
  await expect(page.getByRole("heading", { name: /^Analysis [AB]$/ })).toHaveCount(2);
  await expect(page.getByRole("heading", { name: "Manual study" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Review cells", exact: true })).toHaveCount(0);
});
