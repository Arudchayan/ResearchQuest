import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { markdownLink } from "../../utils/markdownLink";
import { NoteMarkdown } from "../../components/editor/sub-components/NoteMarkdown";

describe("markdownLink", () => {
  it.each([
    "Plain title",
    "A [bracketed] title",
    "Nested [a [b] c] brackets",
    "Unbalanced ] [ brackets",
    "Back\\slash and trailing \\",
    "Stars *not* _emphasis_ `not code` ~~not struck~~",
    "<b>not a tag</b> &amp; not an entity",
    "a | b",
    "see www.example.com_x",
    "https://example.com/a_(b)_c",
    "Ünïcode 研究 🧪",
  ])("renders the label %s exactly as typed", (label) => {
    render(<NoteMarkdown markdown={markdownLink(label, "https://example.com/").markdown} />);
    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(1);
    expect(links[0]?.textContent).toBe(label);
    expect(links[0]?.getAttribute("href")).toBe("https://example.com/");
  });

  it.each([
    "https://en.wikipedia.org/wiki/Foo_(bar)",
    "https://example.com/unbalanced)paren",
    "https://example.com/open(paren",
    "https://example.com/?a=1&copy;=2&b=3",
    "mailto:a@example.com",
  ])("keeps the destination %s intact", (url) => {
    render(<NoteMarkdown markdown={markdownLink("x", url).markdown} />);
    expect(decodeURI(screen.getByRole("link").getAttribute("href") ?? "")).toBe(decodeURI(url));
  });

  it("encodes spaces so the link stays whole", () => {
    render(<NoteMarkdown markdown={markdownLink("x", "https://example.com/a b>").markdown} />);
    expect(screen.getByRole("link")).toHaveAttribute("href", "https://example.com/a%20b%3E");
  });
});
