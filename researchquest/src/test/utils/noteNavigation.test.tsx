import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { NoteMarkdown } from "../../components/editor/sub-components/NoteMarkdown";
import { jumpToLine } from "../../components/editor/sub-components/SectionLinks";
import { noteLinkPassages } from "../../utils/noteLinks";
import { taskMarkerChange } from "../../utils/taskMarker";

const source = [
  "# One",
  "",
  "```md",
  "# not a heading",
  "- [ ] not a task",
  "```",
  "",
  "## Two",
  "",
  "- [ ] Parent",
  "  - [x] Child",
  "",
  "- [ ] Loose item",
].join("\n");

// jsdom has no layout to scroll.
Element.prototype.scrollIntoView = () => undefined;

describe("source lines in the rendered note", () => {
  it("stamps true headings only, names each task box and keeps it disabled outside the preview", () => {
    const { container } = render(<NoteMarkdown markdown={source} />);
    expect(Array.from(container.querySelectorAll("h1,h2"), (h) => h.getAttribute("data-line"))).toEqual(["1", "8"]);
    const boxes = screen.getAllByRole("checkbox");
    expect(boxes.map((box) => box.getAttribute("aria-label"))).toEqual(["Parent", "Child", "Loose item"]);
    expect(boxes.every((box) => (box as HTMLInputElement).disabled)).toBe(true);
    expect(boxes.map((box) => box.closest("li")?.getAttribute("data-line"))).toEqual(["10", "11", "13"]);
  });

  it("jumps to the block at or just before the line and focuses it", () => {
    const { container } = render(<NoteMarkdown markdown={source} />);
    jumpToLine(container, null, 9);
    expect(document.activeElement).toHaveTextContent("Two");
    jumpToLine(container, null, 11);
    expect(document.activeElement).toHaveTextContent("Child");
  });
});

describe("task marker edit", () => {
  const change = (text: string) => taskMarkerChange({ from: 100, text });

  it("replaces exactly the one marker character", () => {
    expect(change("- [ ] Review")).toEqual({ from: 103, to: 104, insert: "x" });
    expect(change("  > 12. [X] Review [ ]")).toEqual({ from: 109, to: 110, insert: " " });
    expect(change("- - [ ] nested")).toEqual({ from: 105, to: 106, insert: "x" });
  });

  it("ignores lines that are not tasks", () => {
    expect(change("Review [ ] draft")).toBeNull();
    expect(change("- [a](b)")).toBeNull();
  });
});

describe("note link passages", () => {
  const body = [
    "# Intro",
    "`[code](/notes/n-1)`",
    "```",
    "[fenced](/notes/n-1)",
    "```",
    "## Two",
    "- As **shown** in [the *first* note](/notes/n-1#results), it holds.",
    "[other](/notes/n-10)",
    "Pasted https://app.test/notes/n-1 here",
    "[elsewhere](https://evil.test/notes/n-1)",
  ].join("\n");

  it("gives plain excerpts for real links only, with their lines", () => {
    expect(noteLinkPassages(body, "n-1", "https://app.test")).toEqual([
      { line: 7, excerpt: "As shown in the first note, it holds." },
      { line: 9, excerpt: "Pasted https://app.test/notes/n-1 here" },
    ]);
  });

  it("is empty without a link in the text", () => {
    expect(noteLinkPassages("About n-1 only", "n-1", "https://app.test")).toEqual([]);
  });
});
