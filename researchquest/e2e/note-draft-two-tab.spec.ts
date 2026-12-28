import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";
import { writeNote } from "./inspector";

test("discarding a displayed draft keeps the newer draft from another tab in storage", async ({ context, page: a }) => {
  await enableDemoMode(context);
  const b = await context.newPage();
  const path = "/notes/note-0006";
  const key = "rq:note-draft:demo-user-0001:note-0006";
  await gotoDemoView(b, path);
  await expect(b.getByRole("textbox", { name: "Note title" })).toHaveValue("Weekly reflection");
  // Seed a draft left by a prior visit without opening an editor that could
  // flush the edit on navigation. Legacy records remain recoverable.
  await b.evaluate((storageKey) => localStorage.setItem(storageKey, JSON.stringify({
    title: "Weekly reflection", content: "Older draft from tab A",
  })), key);
  await gotoDemoView(a, path);
  await expect(a.getByRole("button", { name: "Discard draft" })).toBeVisible();

  await b.clock.install({ time: new Date("2026-06-15T12:00:00") });
  await b.clock.pauseAt(new Date("2026-06-15T12:00:01"));
  await writeNote(b.locator(".cm-content"), "Newer draft from tab B");
  await b.clock.runFor(100);
  await expect.poll(() => b.evaluate((storageKey) => localStorage.getItem(storageKey), key))
    .toContain("Newer draft from tab B");

  await a.getByRole("button", { name: "Discard draft" }).click();
  await expect(a.getByRole("button", { name: "Restore draft" })).toHaveCount(0);
  const surviving = await a.evaluate((storageKey) => localStorage.getItem(storageKey), key);
  expect(surviving).toContain("Newer draft from tab B");
});
