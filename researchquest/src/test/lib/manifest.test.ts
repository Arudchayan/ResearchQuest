import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { parseRoute } from "../../lib/router";

const publicDir = resolve("public");
const manifest = JSON.parse(readFileSync(resolve(publicDir, "manifest.json"), "utf8")) as {
  id: string;
  start_url: string;
  scope: string;
  display: string;
  name: string;
  short_name: string;
  lang: string;
  categories: string[];
  icons: { src: string; type: string; sizes: string; purpose: string }[];
  screenshots: { src: string; type: string; sizes: string; form_factor: string; label: string }[];
  share_target: { action: string; method: string; enctype: string; params: Record<string, string> };
  shortcuts: { name: string; url: string }[];
};

it("declares a stable root identity and install metadata", () => {
  expect(manifest).toMatchObject({
    id: "/", start_url: "/", scope: "/", display: "standalone",
    name: "ResearchQuest", short_name: "ResearchQuest", lang: "en",
    categories: ["productivity", "education"],
  });
  expect(parseRoute(manifest.start_url).isValid).toBe(true);
});

it("ships valid icon assets and separates maskable from standard icons", () => {
  expect(manifest.icons.filter(icon => icon.purpose === "maskable")).toEqual([
    { src: "/icon-maskable-512.png", type: "image/png", sizes: "512x512", purpose: "maskable" },
  ]);
  expect(manifest.icons.filter(icon => icon.purpose === "any").map(icon => icon.sizes))
    .toEqual(expect.arrayContaining(["192x192", "512x512"]));
  expect(manifest.icons.every(icon => ["image/png", "image/svg+xml"].includes(icon.type))).toBe(true);
});

function readIcon(src: string) {
  expect(src).toMatch(/^\/[\w.-]+$/);
  return readFileSync(resolve(publicDir, src.slice(1)));
}

it.each(manifest.icons.filter(icon => icon.type === "image/png"))(
  "ships the declared PNG dimensions for $src", ({ src, sizes }) => {
    const asset = readIcon(src);
    expect(asset.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    expect(`${asset.readUInt32BE(16)}x${asset.readUInt32BE(20)}`).toBe(sizes);
  },
);

it.each(manifest.icons.filter(icon => icon.type === "image/svg+xml"))(
  "ships a scalable image for $src", ({ src, sizes }) => {
    expect(sizes).toBe("any");
    expect(readIcon(src).toString("utf8")).toMatch(/<svg\b/);
  },
);

it("links shortcuts to real views within scope", () => {
  expect(manifest.shortcuts.map(shortcut => shortcut.name)).toEqual(["Notes", "Research Library", "Focus Studio"]);
  expect(manifest.shortcuts.map(({ url }) => {
    expect(url).toMatch(/^\/[a-z]+$/);
    expect(url.startsWith(manifest.scope)).toBe(true);
    return parseRoute(url);
  })).toEqual(["notes", "papers", "focus"].map(view => ({ view, itemId: null, isValid: true })));
});

it("registers the read-only share landing route within scope", () => {
  expect(manifest.share_target).toEqual({
    action: "/add-paper", method: "GET", enctype: "application/x-www-form-urlencoded",
    params: { title: "title", text: "text", url: "url" },
  });
  expect(manifest.share_target.action.startsWith(manifest.scope)).toBe(true);
  expect(parseRoute(manifest.share_target.action)).toEqual({ view: "papers", itemId: null, isValid: true });
});

it("ships one labeled manifest screenshot per install layout", () => {
  expect(manifest.screenshots.map(({ form_factor }) => form_factor)).toEqual(["wide", "narrow"]);
  for (const { src, type, sizes, form_factor, label } of manifest.screenshots) {
    expect(type).toBe("image/png");
    expect(label).toMatch(/ResearchQuest demo library/);
    const asset = readIcon(src);
    expect(asset.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    const [width, height] = [asset.readUInt32BE(16), asset.readUInt32BE(20)];
    expect(`${width}x${height}`).toBe(sizes);
    expect(Math.min(width, height)).toBeGreaterThanOrEqual(320);
    expect(Math.max(width, height) / Math.min(width, height)).toBeLessThanOrEqual(2.3);
    expect(width > height).toBe(form_factor === "wide");
  }
});
