import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";
import { inspector } from "./inspector";

const topicPath = "/topics/topic-ai-agents";
const paperPath = "/papers/paper-0001";
const paperTitle =
  "Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks";
const noteTitle = `Notes on: ${paperTitle}`;
const originTopic = "AI Agents for Research";
const otherTopic = "Memory & Attention";

test.beforeEach(async ({ context }) => {
  await enableDemoMode(context);
});

test("a note from a topic paper inherits just its origin and it stays editable", async ({
  page,
}) => {
  await gotoDemoView(page, topicPath);
  await page
    .getByRole("button", { name: /Retrieval-Augmented Generation/ })
    .click();
  await expect(page).toHaveURL(
    /\/papers\/paper-0001\?fromTopic=topic-ai-agents$/,
  );
  const paper = inspector(page);
  await expect(
    paper.getByRole("button", { name: `Remove ${originTopic}` }),
  ).toBeVisible();

  await paper.getByRole("button", { name: "Add topic" }).click();
  await paper
    .getByRole("combobox", { name: "Add an existing topic" })
    .fill(otherTopic);
  await page.keyboard.press("Enter");
  await expect(
    paper.getByRole("button", { name: `Remove ${otherTopic}` }),
  ).toBeVisible();

  await page.reload();
  await expect(
    paper.getByRole("button", { name: `Remove ${otherTopic}` }),
  ).toBeVisible();
  await paper.getByRole("button", { name: "New note about this paper" }).click();
  await expect(page).toHaveURL(/\/notes\//);
  const noteUrl = page.url();
  // A note's topics are under Details.
  const details = page.locator("summary").filter({ hasText: "Details" });
  await details.click();
  await expect(
    page.getByRole("button", { name: `Remove ${originTopic}` }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: `Remove ${otherTopic}` }),
  ).toHaveCount(0);

  await gotoDemoView(page, topicPath);
  await expect(
    page.getByRole("button", { name: new RegExp(noteTitle) }),
  ).toBeVisible();

  await gotoDemoView(page, noteUrl);
  await details.click();
  await page.getByRole("button", { name: `Remove ${originTopic}` }).click();
  await page.getByRole("button", { name: "Add topic" }).click();
  await page
    .getByRole("combobox", { name: "Add an existing topic" })
    .fill(otherTopic);
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("button", { name: `Remove ${otherTopic}` }),
  ).toBeVisible();
  await page.reload();
  await details.click();
  await expect(
    page.getByRole("button", { name: `Remove ${otherTopic}` }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: `Remove ${originTopic}` }),
  ).toHaveCount(0);
});

test("reopening the same paper from the Papers list clears the origin", async ({
  page,
}) => {
  await gotoDemoView(page, `${paperPath}?fromTopic=topic-ai-agents`);
  const paper = inspector(page);
  await expect(paper).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(paper).toBeHidden();
  await expect(page).toHaveURL(/\/papers$/);

  await page.getByRole("button", { name: `Open paper: ${paperTitle}` }).click();
  // The note written before is listed; another starts beside it.
  await paper.getByRole("button", { name: "New note about this paper" }).click();
  await expect(page).toHaveURL(/\/notes\//);
  await page.locator("summary").filter({ hasText: "Details" }).click();
  await expect(page.getByRole("button", { name: "Add topic" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Back to topic/ })).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: `Remove ${originTopic}` }),
  ).toHaveCount(0);
});

test("retrying a newly created topic links it once without creating it again", async ({ page, context }) => {
  await page.route("https://example.supabase.co/**", (route) => route.abort());
  await context.route("**/src/lib/demoSupabase.ts", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      body: `${await response.text()}
        const originalFrom = demoSupabase.from.bind(demoSupabase);
        const writes = { creates: 0, links: [] };
        window.topicRetryWrites = writes;
        demoSupabase.from = (table) => {
          const builder = originalFrom(table);
          if (table === "topics") {
            const insert = builder.insert.bind(builder);
            builder.insert = (...args) => { writes.creates++; return insert(...args); };
          }
          if (table === "topic_papers") {
            const upsert = builder.upsert.bind(builder);
            builder.upsert = (row, ...args) => {
              writes.links.push(row);
              if (writes.links.length === 1) {
                builder.then = (resolve, reject) => Promise.resolve({
                  data: null, error: { message: "Synthetic attachment failure" }
                }).then(resolve, reject);
                return builder;
              }
              return upsert(row, ...args);
            };
          }
          return builder;
        };
      `,
    });
  });
  await gotoDemoView(page, paperPath);
  const paper = inspector(page);
  const name = "Attachment retry fixture";
  await paper.getByRole("button", { name: "Add topic" }).click();
  await paper.getByLabel("Create and link new topic").fill(name);
  const add = paper.getByRole("button", { name: "Add", exact: true });
  await expect(add).toHaveAttribute("aria-disabled", "false");
  await add.press("Enter");
  const retry = paper.getByRole("button", { name: "Retry attachment" });
  await expect(paper.getByText(`${name} was created but is not linked.`)).toBeVisible();
  await expect(retry).toBeFocused();
  await expect(paper.getByRole("button", { name: `Remove ${name}` })).toHaveCount(0);

  await page.keyboard.press("Enter");
  await expect(paper.getByRole("button", { name: `Remove ${name}` })).toBeVisible();
  await expect(paper.getByRole("button", { name: "Done", exact: true })).toBeFocused();
  await expect(retry).toHaveCount(0);
  const writes = await page.evaluate(() => Reflect.get(window, "topicRetryWrites"));
  expect(writes.creates).toBe(1);
  expect(writes.links).toHaveLength(2);
  expect(writes.links[1]).toEqual(writes.links[0]);
  expect(writes.links[1]).toMatchObject({ paper_id: "paper-0001", topic_id: expect.any(String) });
  await page.reload();
  await expect(paper.getByRole("button", { name: `Remove ${name}` })).toHaveCount(1);
});
