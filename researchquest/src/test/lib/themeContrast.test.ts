import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const css = () => readFileSync(resolve(__dirname, "../../index.css"), "utf8");

// Parses `--token: #hex` declarations out of the `:root { ... }` and
// `.dark { ... }` blocks of index.css.
function parseThemeVars(blockSelector: ":root" | ".dark") {
  const text = css();
  // Match the rule itself (line-start selector + `{`), not mentions such as
  // Tailwind v4's `@custom-variant dark (&:is(.dark *))`.
  const escaped = blockSelector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const start = text.search(new RegExp(`^\\s*${escaped}\\s*\\{`, "m"));
  if (start === -1) throw new Error(`missing ${blockSelector} block`);
  const open = text.indexOf("{", start);
  let depth = 0;
  let end = open;
  for (let i = open; i < text.length; i++) {
    if (text[i] === "{") depth++;
    if (text[i] === "}") {
      depth--;
      if (depth === 0) {
        end = i;
        break;
      }
    }
  }
  const block = text.slice(open, end);
  const vars = new Map<string, string>();
  for (const match of block.matchAll(/--([\w-]+)\s*:\s*(#[0-9a-fA-F]{6})\b/g)) {
    vars.set(match[1], match[2]);
  }
  return vars;
}

function luminance(hex: string) {
  const rgb = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) =>
      v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4),
    );
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

function contrastRatio(a: string, b: string) {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

describe("theme colours", () => {
  it("keep key text and background pairs at WCAG AA contrast", () => {
    const light = parseThemeVars(":root");
    const dark = parseThemeVars(".dark");
    const pairs: Array<[Map<string, string>, string, string]> = [
      [light, "text-primary", "bg-base"],
      [light, "text-secondary", "bg-base"],
      [light, "text-tertiary", "bg-base"],
      [light, "text-tertiary", "bg-elevated"],
      [dark, "text-primary", "bg-base"],
      [dark, "text-secondary", "bg-base"],
      [dark, "text-tertiary", "bg-base"],
      [dark, "text-tertiary", "bg-elevated"],
    ];
    for (const [vars, fg, bg] of pairs) {
      const ratio = contrastRatio(vars.get(fg)!, vars.get(bg)!);
      expect(ratio).toBeGreaterThanOrEqual(4.5);
    }
  });
});
