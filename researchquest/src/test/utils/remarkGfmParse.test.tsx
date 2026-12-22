import { render } from "@testing-library/react";
import ReactMarkdown from "react-markdown";
import { describe, expect, it } from "vitest";
import { remarkGfmParse } from "../../utils/remarkGfmParse";

function renderMarkdown(markdown: string): HTMLElement {
  return render(
    <ReactMarkdown remarkPlugins={[remarkGfmParse]}>{markdown}</ReactMarkdown>,
  ).container;
}

describe("remarkGfmParse", () => {
  it("renders tables with column alignment", () => {
    const container = renderMarkdown("| a | b |\n| - | -: |\n| 1 | 2 |");
    expect(container.querySelectorAll("th")).toHaveLength(2);
    expect(container.querySelectorAll("td")[1]).toHaveStyle({ textAlign: "right" });
  });

  it("renders strikethrough with one or two tildes", () => {
    const container = renderMarkdown("~one~ and ~~two~~");
    expect([...container.querySelectorAll("del")].map((el) => el.textContent)).toEqual(["one", "two"]);
  });

  it("renders task list checkboxes", () => {
    const container = renderMarkdown("- [x] done\n- [ ] open");
    const boxes = [...container.querySelectorAll<HTMLInputElement>("input[type=checkbox]")];
    expect(boxes.map((box) => box.checked)).toEqual([true, false]);
  });

  it("links bare URLs", () => {
    const container = renderMarkdown("See https://example.com/paper now");
    expect(container.querySelector("a")).toHaveAttribute("href", "https://example.com/paper");
  });

  it("renders footnotes with back references", () => {
    const container = renderMarkdown("Claim[^1]\n\n[^1]: Source");
    expect(container.querySelector("[data-footnote-ref]")).not.toBeNull();
    expect(container.querySelector("[data-footnote-backref]")).not.toBeNull();
  });
});
