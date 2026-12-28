import { expect, test, type Page } from "@playwright/test";

import { AXE_THEMES, enableDemoMode, expectAxeTheme, gotoDemoView } from "./a11y";

/**
 * The layout every view has to keep at every size: nothing wider than the
 * window, no control cut off or covered by another, search wide enough to read
 * what you typed, and a focus ring on everything that takes focus. The same with
 * enlarged text and in forced colours.
 */
const WIDTHS = [320, 390, 768, 1024, 1280, 1440, 1920];

const VIEWS = {
  today: "/today",
  tasks: "/tasks",
  focus: "/focus",
  papers: "/papers",
  paper: "/papers/paper-0001",
  notes: "/notes",
  note: "/notes/note-0001",
  ideas: "/ideas",
  idea: "/ideas/idea-0001",
  topics: "/topics",
  topic: "/topics/topic-ai-agents",
  feeds: "/feeds",
  insights: "/insights",
} as const;

type View = keyof typeof VIEWS;

/**
 * Views still being rebuilt. Only the page width is checked for these. Finish the
 * view, then delete its name: this list may only get shorter.
 */
const PENDING: readonly View[] = [];

const height = (width: number) => (width < 768 ? 844 : 800);

/** What is wrong with the controls on screen, in words. Empty when all is well. */
function controlProblems(page: Page, scope = "body") {
  return page.evaluate((selector) => {
    const CONTROL = "a[href], button, input:not([type=hidden]), select, textarea, [role=tab], [role=menuitem], [role=menuitemradio], [role=menuitemcheckbox], [role=option]";
    const problems = new Set<string>();
    const name = (element: Element) =>
      `${element.tagName.toLowerCase()} “${(element.getAttribute("aria-label") || element.textContent?.trim() || element.getAttribute("placeholder") || element.id).slice(0, 50)}”`;

    for (const control of document.querySelector(selector)!.querySelectorAll<HTMLElement>(CONTROL)) {
      if (!control.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || control.closest("[inert], [aria-hidden=true]")) continue;
      control.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
      const box = control.getClientRects()[0];
      // Visually hidden: the skip link until it has focus, the radio inside a segment.
      if (!box || box.width <= 1 || box.height <= 1 || getComputedStyle(control).clipPath !== "none") continue;

      if (box.left < -1 || box.right > innerWidth + 1 || box.top < -1 || box.bottom > innerHeight + 1) problems.add(`${name(control)} leaves the window`);
      // Only the window can cut off what is fixed, and what sits inside it.
      const fixed = (element: Element) => getComputedStyle(element).position === "fixed";
      for (let at: HTMLElement = control; !fixed(at) && at.parentElement && at.parentElement !== document.body; at = at.parentElement) {
        const parent = at.parentElement;
        const { overflowX, overflowY } = getComputedStyle(parent);
        if (overflowX === "visible" && overflowY === "visible") continue;
        const edge = parent.getBoundingClientRect();
        if (box.left < edge.left - 1 || box.right > edge.right + 1 || box.top < edge.top - 1 || box.bottom > edge.bottom + 1) {
          problems.add(`${name(control)} is cut off by its container`);
          break;
        }
      }

      const middle = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
      for (const [x, y] of [[middle.x, middle.y], [box.left + 4, middle.y], [box.right - 4, middle.y], [middle.x, box.top + 4], [middle.x, box.bottom - 4]] as const) {
        const hit = document.elementFromPoint(x, y);
        if (!hit || hit === control || control.contains(hit) || hit.contains(control)) continue;
        // A field may hold its own clear button.
        if (control instanceof HTMLInputElement && hit.closest("button")?.parentElement?.contains(control)) continue;
        problems.add(`${name(control)} is covered by ${name(hit.closest(CONTROL) ?? hit)}`);
      }
    }

    // A row is one control with text beside it, which has to stay clear of its title.
    for (const row of document.querySelectorAll<HTMLElement>("[data-row-main]")) {
      const title = row.getBoundingClientRect();
      for (const id of (row.getAttribute("aria-describedby") ?? "").split(" ")) {
        const part = document.getElementById(id)?.getBoundingClientRect();
        if (!part?.width) continue;
        if (part.left < 0 || part.right > innerWidth) problems.add(`${name(row)}: “${document.getElementById(id)?.textContent}” leaves the window`);
        if (Math.min(part.right, title.right) - Math.max(part.left, title.left) > 1 && Math.min(part.bottom, title.bottom) - Math.max(part.top, title.top) > 1)
          problems.add(`${name(row)}: “${document.getElementById(id)?.textContent}” runs into the title`);
      }
    }

    // Scrolling to a control can move its pane sideways, which would hide that it did not fit.
    for (const pane of document.querySelectorAll<HTMLElement>("[data-scroll-pane]")) {
      const spare = pane.scrollWidth - pane.clientWidth;
      if (pane.checkVisibility({ visibilityProperty: true }) && spare > 1) problems.add(`a pane scrolls ${spare}px sideways`);
    }

    // The facts of a row share a line only while there is room for both.
    for (const row of document.querySelectorAll<HTMLElement>("[data-row-key]")) {
      const parts = [...row.querySelectorAll<HTMLElement>("[data-row-fact]")].map((part) => {
        const range = document.createRange();
        range.selectNodeContents(part);
        return { text: part.textContent, box: range.getBoundingClientRect() };
      });
      const [a, b] = parts;
      if (a && b && Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left) > 1 && Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top) > 1)
        problems.add(`row: “${a.text}” runs into “${b.text}”`);
    }

    for (const search of document.querySelectorAll<HTMLElement>("main input[type=search]")) {
      if (search.checkVisibility() && search.offsetWidth < 200) problems.add(`search is ${search.offsetWidth}px wide`);
    }
    return [...problems];
  }, scope);
}

const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);

for (const theme of AXE_THEMES) {
  test.describe(`${theme} layout`, () => {
    test.use({ colorScheme: theme });

    for (const [view, path] of Object.entries(VIEWS) as [View, string][]) {
      test(`${view} fits every width`, async ({ page, context }) => {
        await enableDemoMode(context);
        await page.setViewportSize({ width: WIDTHS[0]!, height: height(WIDTHS[0]!) });
        await gotoDemoView(page, path);
        await expectAxeTheme(page, theme);
        await expect(page.locator("#main-content h1:visible, #main-content h2:visible").first()).toBeVisible();

        for (const width of WIDTHS) {
          await page.setViewportSize({ width, height: height(width) });
          await expect.poll(() => overflow(page), { message: `page overflow at ${width}px` }).toBeLessThanOrEqual(0);
          if (PENDING.includes(view)) continue;
          await expect.poll(() => controlProblems(page), { message: `controls at ${width}px` }).toEqual([]);
        }
      });
    }

    test("sign-in fits every width", async ({ page }) => {
      await page.goto("/");
      await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: height(width) });
        await expect.poll(() => overflow(page), { message: `page overflow at ${width}px` }).toBeLessThanOrEqual(0);
        await expect.poll(() => controlProblems(page), { message: `controls at ${width}px` }).toEqual([]);
      }
    });
  });
}

/** The browser's own text size, which only rem follows. */
const enlarge = (page: Page, percent: number) => page.addStyleTag({ content: `html { font-size: ${percent}% !important }` });

for (const [width, percent] of [[390, 200], [320, 200], [1280, 200]] as const) {
  test(`everything stays on screen at ${width}px with ${percent}% text`, async ({ page, context }) => {
    test.setTimeout(90_000);
    await enableDemoMode(context);
    for (const [view, path] of Object.entries(VIEWS) as [View, string][]) {
      if (PENDING.includes(view)) continue;
      // The view measures itself on the way back to this width.
      await page.setViewportSize({ width: width - 20, height: height(width) });
      await gotoDemoView(page, path);
      await enlarge(page, percent);
      await page.setViewportSize({ width, height: height(width) });
      const title = page.locator("#main-content [data-view-heading]").filter({ visible: true }).last();
      await expect(title).toBeVisible();
      expect(await title.evaluate((heading) => heading.scrollWidth - heading.clientWidth), `the title of ${view} is cut`).toBeLessThanOrEqual(0);
      await expect.poll(() => overflow(page), { message: `${view} overflows the page` }).toBeLessThanOrEqual(0);
      await expect.poll(() => controlProblems(page), { message: view }).toEqual([]);
    }
  });
}

test("dialogs can be read and used at 320 × 568 with 200% text", async ({ page, context }) => {
  test.setTimeout(120_000);
  await enableDemoMode(context);
  await page.setViewportSize({ width: 320, height: 568 });
  const dialog = page.getByRole("dialog").filter({ visible: true });
  const button = (name: string | RegExp) => page.getByRole("button", { name }).filter({ visible: true }).first();
  const fits = async (what: string, scope = "[role=dialog]") => {
    // While it fades in, nothing in it counts as visible.
    await expect(page.locator(scope)).toHaveCSS("opacity", "1");
    await expect.poll(() => controlProblems(page, scope), { message: what }).toEqual([]);
    expect(await page.locator(scope).evaluate((element) => [element, ...element.querySelectorAll("*")]
      .filter((part) => !part.matches("[role=tablist]") && /auto|scroll/.test(getComputedStyle(part).overflowX) && part.scrollWidth - part.clientWidth > 1).length), `${what} scrolls sideways`).toBe(0);
  };

  const opened: [string, string, () => Promise<void>][] = [
    ["cite", "/papers/paper-0001", () => button("Cite paper").click()],
    ["draft", "/ideas/idea-0003", () => button("Draft from evidence").click()],
    ["add evidence", "/ideas/idea-0003", () => button("Add evidence").click()],
    ["new idea", "/ideas", () => button("New idea").click()],
    ["new task", "/tasks", () => button("New task").click()],
    ["use as evidence", "/papers/paper-0001", () => button("Use as evidence").click()],
  ];
  for (const [what, path, open] of opened) {
    await gotoDemoView(page, path);
    await enlarge(page, 200);
    await open();
    await expect(dialog).toBeVisible();
    await fits(what);
  }

  // The form for one idea, and the question on leaving it, which starts at its first word.
  await dialog.getByRole("option").first().click();
  await dialog.getByRole("textbox", { name: "Reason" }).fill("Typed and not saved.");
  await fits("evidence form");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("alertdialog", { name: "Save your changes?" })).toBeVisible();
  // Before anything is scrolled to.
  expect(await page.getByText("Not saved yet:").evaluate((message) => message.parentElement!.scrollTop)).toBe(0);
  await fits("leave question", "[role=alertdialog]");
});

test("a question too long for the window is read with the arrow keys", async ({ page, context }) => {
  await enableDemoMode(context);
  await page.setViewportSize({ width: 320, height: 568 });
  await gotoDemoView(page, "/topics/topic-ai-agents");
  await enlarge(page, 200);
  await page.locator("#main-content").getByRole("button", { name: /^Delete/ }).first().press("Enter");
  const question = page.getByRole("alertdialog");
  await expect(question).toHaveCSS("opacity", "1");
  const top = () => question.locator(":focus").evaluate((pane) => pane.scrollTop);
  expect(await top()).toBe(0);
  await page.keyboard.press("PageDown");
  await expect.poll(top).toBeGreaterThan(0);
});

test("a note can be written and a backup made at 320 × 568 with 200% text", async ({ page, context }) => {
  await enableDemoMode(context);
  await page.setViewportSize({ width: 320, height: 568 });
  await gotoDemoView(page, "/notes/note-0001");
  await enlarge(page, 200);
  const text = page.locator(".cm-content");
  await text.click();
  await page.keyboard.press("Control+End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Still room to write");
  // All but the space between two lines.
  await expect(text.getByText("Still room to write")).toBeInViewport({ ratio: 0.9 });
  expect((await page.locator(".cm-scroller").boundingBox())!.height).toBeGreaterThan(200);

  await page.keyboard.press("Control+Shift+R");
  const picker = page.getByRole("dialog", { name: "Insert Citation" });
  await expect(picker.getByRole("combobox")).toBeInViewport({ ratio: 1 });
  await expect(picker.getByRole("option").first()).toBeInViewport({ ratio: 1 });
  for (let row = 0; row < 12; row += 1) await page.keyboard.press("ArrowDown");
  await expect(picker.getByRole("combobox")).toBeInViewport({ ratio: 1 });
  await expect(picker.locator("[cmdk-item][data-selected=true]")).toBeInViewport({ ratio: 0.95 });
  await page.keyboard.press("Escape");
  await expect(text).toBeFocused();

  await page.getByRole("button", { name: /^More actions/ }).filter({ visible: true }).last().click();
  await expect(page.getByRole("menu")).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Escape");

  await page.keyboard.press("Control+k");
  const search = page.locator("[cmdk-input]");
  await search.fill("retrieval");
  const found = page.locator("[cmdk-item][data-selected=true]");
  await expect(page.locator("[cmdk-item]").filter({ hasText: /retrieval/i }).nth(3)).toBeVisible();
  for (const key of ["ArrowDown", "ArrowUp"]) {
    for (let row = 0; row < 12; row += 1) await page.keyboard.press(key);
  }
  await expect(search).toBeInViewport({ ratio: 0.95 });
  await expect(found).toBeInViewport({ ratio: 0.95 });
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: /account/i }).click();
  await page.getByRole("menuitem", { name: /Data and backup/ }).click();
  const download = page.getByRole("button", { name: /Download Backup/ });
  await download.scrollIntoViewIfNeeded();
  await expect(download).toBeInViewport({ ratio: 1 });
});

test.describe("forced colours", () => {
  test.use({ colorScheme: "light", contextOptions: { forcedColors: "active" } });

  test("nothing is boxed that has no focus, and every button has an edge", async ({ page, context }) => {
    test.setTimeout(90_000);
    await enableDemoMode(context);
    for (const [view, path] of Object.entries(VIEWS) as [View, string][]) {
      if (PENDING.includes(view)) continue;
      await gotoDemoView(page, path);
      await expect(page.locator("#main-content [data-view-heading]").filter({ visible: true }).last()).toBeVisible();
      await page.waitForLoadState("networkidle");
      const problems = await page.evaluate(() => {
        (document.activeElement as HTMLElement | null)?.blur();
        const found: string[] = [];
        for (const element of document.querySelectorAll<HTMLElement>("#main-content, #main-content *, aside *, header *, nav *")) {
          if (!element.checkVisibility({ visibilityProperty: true })) continue;
          const style = getComputedStyle(element);
          const name = `${element.tagName.toLowerCase()} “${(element.getAttribute("aria-label") || element.textContent || "").trim().slice(0, 40)}”`;
          if (style.outlineStyle !== "none" && parseFloat(style.outlineWidth) > 0) found.push(`${name} is boxed`);
          // A filled button is its fill, which this mode takes away.
          if (element.matches("button") && [...element.classList].some((name) => /^bg-(primary-500|destructive)$/.test(name)) && parseFloat(style.borderTopWidth) === 0) found.push(`${name} has no edge`);
        }
        return found;
      });
      expect(problems, path).toEqual([]);
    }
  });
});

for (const width of WIDTHS) {
  test(`every destination is reachable at ${width}px`, async ({ page, context }) => {
    await enableDemoMode(context);
    await page.setViewportSize({ width, height: height(width) });
    await gotoDemoView(page, "/papers");
    const planning = ["Today", "Tasks", "Focus"];
    const library = ["Papers", "Notes", "Ideas", "Topics", "Feeds"];
    const nav = page.getByRole("navigation", { name: "Primary" });
    for (const name of width >= 1024 ? [...planning, ...library] : planning) {
      await expect(nav.getByRole("link", { name, exact: true })).toBeInViewport({ ratio: 1 });
    }
    if (width < 1024) {
      await nav.getByRole("button", { name: "Library" }).click();
      const sheet = page.getByRole("dialog", { name: "Library" });
      for (const name of library) await expect(sheet.getByRole("link", { name, exact: true })).toBeInViewport({ ratio: 1 });
    }
  });

  test(`menus, sheets and dialogs stay in the window at ${width}px`, async ({ page, context }) => {
    await enableDemoMode(context);
    await page.setViewportSize({ width, height: height(width) });
    for (const [view, path] of [["tasks", "/tasks"], ["papers", "/papers"], ["notes", "/notes"], ["ideas", "/ideas"], ["topics", "/topics"]] as const) {
      if (PENDING.includes(view)) continue;
      await gotoDemoView(page, path);
      const header = page.getByRole("banner").or(page.locator("#main-content header")).last();
      // "More", or "Export" where that is all the menu holds.
      await header.locator("button[aria-haspopup=menu]").last().click();
      const menu = page.getByRole("menu").first();
      await expect(menu).toBeInViewport({ ratio: 0.99 });
      const submenus = menu.locator("[role=menuitem]:is([aria-haspopup=menu], [aria-expanded])");
      if (await submenus.count()) {
        await submenus.first().click();
        await expect(page.getByRole("menu").last()).toBeInViewport({ ratio: 0.99 });
        await page.keyboard.press("Escape");
      }
      await page.keyboard.press("Escape");
      await expect(page.getByRole("menu")).toHaveCount(0);

      const filter = page.locator("#main-content").getByRole("button", { name: /^Filter/ });
      if (await filter.count()) {
        await filter.click();
        await expect(page.getByRole("dialog")).toBeInViewport({ ratio: 0.99 });
        await expect.poll(() => controlProblems(page, "[role=dialog]")).toEqual([]);
        await page.keyboard.press("Escape");
      }
    }
  });
}

test("everything that takes focus shows it", async ({ page, context }) => {
  test.setTimeout(120_000);
  await enableDemoMode(context);
  for (const path of Object.values(VIEWS)) {
    await gotoDemoView(page, path);
    await expect(page.locator("#main-content h1:visible, #main-content h2:visible").first()).toBeVisible();
    // From here on the browser treats focus as moved by keyboard.
    await page.keyboard.press("Tab");
    const missing = await page.evaluate(() => {
      const ring = (element: Element | null, pseudo?: string) => {
        if (!element) return "";
        const style = getComputedStyle(element, pseudo);
        const outline = style.outlineStyle !== "none" && parseFloat(style.outlineWidth) >= 2 && !/, 0\)$|\/ 0\)$|^transparent$/.test(style.outlineColor);
        return `${outline ? `${style.outlineWidth} ${style.outlineColor}` : ""}|${style.boxShadow}`;
      };
      const look = (element: HTMLElement) =>
        [ring(element), ring(element, "::after"), ring(element, "::before"), ring(element.parentElement), ring(element.parentElement?.parentElement ?? null)].join();
      const failed: string[] = [];
      for (const control of document.querySelectorAll<HTMLElement>("a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex='0']:not([data-radix-focus-guard])")) {
        if (!control.checkVisibility({ visibilityProperty: true }) || control.closest("[inert], [aria-hidden=true]")) continue;
        (document.activeElement as HTMLElement | null)?.blur();
        const before = look(control);
        control.focus({ preventScroll: true });
        if (document.activeElement === control && look(control) === before)
          failed.push(`${control.tagName.toLowerCase()} “${(control.getAttribute("aria-label") || control.textContent || control.id).trim().slice(0, 50)}”`);
      }
      return failed;
    });
    expect(missing, `no focus ring in ${path}`).toEqual([]);
  }
});
