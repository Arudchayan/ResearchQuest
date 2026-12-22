import { describe, it, expect } from "vitest";
import { codeBlockChange } from "../../utils/codeBlockInsert";
import { citationAfterSelection } from "../../utils/citationInsert";

function apply(doc: string, from: number, to: number, language = "python") {
  const { changes, selection } = codeBlockChange(doc, from, to, language);
  const next = doc.slice(0, changes.from) + changes.insert + doc.slice(changes.to);
  return { next, selected: next.slice(selection.anchor, selection.head) };
}

describe("codeBlockChange", () => {
  const code = "def f():\n    return 1\nf()";

  it("fences whole selected lines without adding blank lines", () => {
    const doc = `Before\n${code}\nAfter`;
    expect(apply(doc, 7, 7 + code.length)).toEqual({ next: `Before\n\`\`\`python\n${code}\n\`\`\`\nAfter`, selected: code });
  });

  it("puts the fence on its own lines around a mid-line selection", () => {
    expect(apply("run x = 1 now", 4, 9).next).toBe("run \n```python\nx = 1\n```\n now");
  });

  it("keeps the first line's indentation and a trailing newline", () => {
    expect(apply("    a\n    b\nnext", 4, 12).next).toBe("```python\n    a\n    b\n```\nnext");
  });

  it("inserts an empty block with the cursor inside", () => {
    expect(apply("", 0, 0, "")).toEqual({ next: "```\n\n```", selected: "" });
  });

  it("uses a longer fence than any backtick run in the code", () => {
    expect(apply("```\nx\n```", 0, 9).next).toBe("````python\n```\nx\n```\n````");
  });
});

describe("citationAfterSelection", () => {
  const after = (doc: string, from: number, to: number) => {
    const { from: at, insert } = citationAfterSelection(doc, from, to, "(A, 2020)");
    return doc.slice(0, at) + insert + doc.slice(at);
  };

  it("adds the citation after the selected sentence", () => {
    expect(after("It works. Next.", 0, 9)).toBe("It works. (A, 2020) Next.");
  });

  it("stays on the selected line when the selection ends with a newline", () => {
    expect(after("It works.\nNext.", 0, 10)).toBe("It works. (A, 2020)\nNext.");
  });

  it("adds no second space after a selected space", () => {
    expect(after("one two", 0, 4)).toBe("one (A, 2020) two");
  });

  it("handles a whitespace-only selection", () => {
    expect(after("one  two", 3, 5)).toBe("one (A, 2020)  two");
  });
});
