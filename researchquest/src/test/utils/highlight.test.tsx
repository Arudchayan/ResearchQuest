import { render } from "@testing-library/react";
import { expect, it } from "vitest";
import { highlightMatch } from "../../utils/highlight";

it.each([
  [".*+?^${}()|[]\\", ".*+?^${}()|[]\\", [".*+?^${}()|[]\\"]],
  ["Banana", "ana", ["ana"]],
  ["CAFÉ café cafe", " café ", ["CAFÉ", "café"]],
  ["Field Notes", "field\t notes", ["Field Notes"]],
  ["no match", "xyz", []],
  ["anything", "   ", []],
  ["<img src=example.test> & text", "<img src=example.test>", ["<img src=example.test>"]],
  [`${"x".repeat(50_000)}needle`, "needle", ["needle"]],
])("renders case %# as text with literal marks", (text, query, marked) => {
  const { container } = render(<div>{highlightMatch(text, query)}</div>);
  expect(container.textContent).toBe(text);
  expect(Array.from(container.querySelectorAll("mark"), element => element.textContent)).toEqual(marked);
  expect(container.querySelector("img")).toBeNull();
});
