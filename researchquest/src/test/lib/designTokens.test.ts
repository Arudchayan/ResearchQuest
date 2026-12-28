import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const css = readFileSync(resolve(__dirname, "../../index.css"), "utf8");

/** Every custom property the theme ends up with: dark inherits what it does not override. */
function palette(theme: ":root" | ".dark"): (name: string) => string {
  const vars = new Map<string, string>();
  for (const [, selector, body] of css.matchAll(/^\s*(:root|\.dark)\s*\{([^}]*)\}/gm)) {
    if (selector === ".dark" && theme !== ".dark") continue;
    for (const [, name, value] of body.matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)) vars.set(name, value.trim());
  }
  const resolveColour = (name: string): string => {
    const value = vars.get(name);
    if (!value) throw new Error(`${theme} does not define ${name}`);
    const alias = /^var\(--([\w-]+)\)$/.exec(value);
    return alias ? resolveColour(alias[1]) : value;
  };
  return resolveColour;
}

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const surfaces = ["bg-base", "bg-surface", "bg-elevated", "primary-50"];
const text = ["text-primary", "text-secondary", "text-tertiary", "primary-500"];
const semantic = [
  "success", "warning", "destructive",
  "stage-seed", "stage-developing", "stage-supported", "stage-mature",
  "priority-high", "priority-medium", "priority-low", "priority-overdue",
];

describe.each([":root", ".dark"] as const)("palette %s", (selector) => {
  const colour = palette(selector);
  const ratio = (fg: string, bg: string) => contrast(colour(fg), colour(bg));

  it("keeps every text colour readable on every surface (WCAG 1.4.3)", () => {
    for (const bg of surfaces) {
      for (const fg of text) expect(ratio(fg, bg), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
    expect(ratio("text-primary", "highlight"), "marked text").toBeGreaterThanOrEqual(4.5);
  });

  it("keeps every status colour readable on its own fill and on a sheet", () => {
    for (const fg of semantic) {
      expect(ratio(fg, `${fg}-bg`), `${fg} on its fill`).toBeGreaterThanOrEqual(4.5);
      expect(ratio(fg, "bg-surface"), `${fg} on bg-surface`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("keeps control boundaries and focus rings visible (WCAG 1.4.11)", () => {
    for (const bg of surfaces) {
      expect(ratio("border-moderate", bg), `border-moderate on ${bg}`).toBeGreaterThanOrEqual(3);
      expect(ratio("focus", bg), `focus on ${bg}`).toBeGreaterThanOrEqual(3);
    }
  });

  it("keeps button text readable on filled buttons", () => {
    for (const bg of ["primary-500", "primary-600", "destructive", "destructive-hover"]) {
      expect(ratio("bg-base", bg), `label on ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});

it("never defines a theme token in terms of itself", () => {
  // `--shadow-sm: var(--shadow-sm)` is invalid at computed time and silently
  // removes every shadow and ring composed with it.
  const cycles = [...css.matchAll(/--([\w-]+)\s*:\s*var\(--([\w-]+)\)/g)].filter(([, name, source]) => name === source);
  expect(cycles.map(([declaration]) => declaration)).toEqual([]);
});
