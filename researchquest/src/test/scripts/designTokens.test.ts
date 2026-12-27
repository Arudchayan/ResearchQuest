import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// @ts-expect-error -- plain script without type declarations
import { checkLine, readTokens } from "../../../scripts/check-design-tokens.mjs";

const tokens = readTokens(readFileSync("src/index.css", "utf8"));
const problems = (line: string) => checkLine(line, tokens).token;

describe("the design-token gate", () => {
  it.each([
    ['className="text-[#0E5566]"', "text-[#0E5566]"],
    ['className="bg-[rgb(1,2,3)]"', "bg-[rgb(1,2,3)]"],
    ['className="md:text-[11px]"', "text-[11px]"],
    ['className="text-gray-500"', "text-gray-500"],
    ['className="hover:bg-primary-700"', "bg-primary-700"],
    ['className="text-view"', "text-view"],
    ["className={`border-gold ${x}`}", "border-gold"],
    ['className="rounded-2xl"', "rounded-2xl"],
    ['className="rounded-[10px]"', "rounded-[10px]"],
    ['className="dark:bg-bg-base"', "dark:bg-bg-base"],
    ['style={{ color: "#9ca3af" }}', "#9ca3af"],
  ])("refuses %s", (line, named) => {
    expect(problems(line)).toContainEqual(expect.stringContaining(named));
  });

  it.each([
    'className="border-l-2 border-primary-500/40 bg-bg-surface text-small text-text-secondary"',
    'className="text-left outline-none focus-visible:outline-2 focus-visible:outline-focus rounded-control"',
    'className="forced-colors:bg-[Highlight] forced-colors:text-[HighlightText] shadow-md"',
    '// Writes run one at a time, see #999 and text-view',
    'path="/research#1134"',
  ])("accepts %s", (line) => {
    expect(problems(line)).toEqual([]);
  });

  it("names styling the design does not have", () => {
    expect(checkLine('className="uppercase text-caption"', tokens).chrome).toBe("uppercase");
  });
});
