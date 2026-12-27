import { render } from "@testing-library/react";
import ReactMarkdown from "react-markdown";
import { describe, expect, it } from "vitest";
import { rehypeHighlightCode } from "../../utils/rehypeHighlightCode";

const renderCode = (info: string, body: string) =>
  render(<ReactMarkdown rehypePlugins={[rehypeHighlightCode]}>{`\`\`\`${info}\n${body}\n\`\`\``}</ReactMarkdown>)
    .container.querySelector("pre > code")!;

describe("rehypeHighlightCode", () => {
  it.each([
    ["python", "def mean(xs): return 1"],
    ["py", "def mean(xs): return 1"],
    ["r", "x <- function(a) 1"],
    ["ts", "const a: number = 1"],
    ["html", "<p class=\"a\">Hi</p>"],
    ["sql", "SELECT id FROM papers"],
    ["arduino", "int led = 13;"],
  ])("colours %s and keeps its text", (language, body) => {
    const code = renderCode(language, body);
    expect(code.querySelector("[class^='hljs-']")).not.toBeNull();
    expect(code).toHaveClass("hljs", `language-${language}`);
    expect(code.textContent).toBe(`${body}\n`);
  });

  it.each(["swift", "css", "not-a-language"])("shows %s as plain code", (language) => {
    const code = renderCode(language, "let a = \"<b>\"");
    expect(code.children).toHaveLength(0);
    expect(code.textContent).toBe("let a = \"<b>\"\n");
  });

  it("leaves unlabelled fences and inline code alone", () => {
    expect(renderCode("", "const a = 1").className).toBe("");
    const { container } = render(
      <ReactMarkdown rehypePlugins={[rehypeHighlightCode]}>{"Use `const a = 1`"}</ReactMarkdown>,
    );
    expect(container.querySelector("code")?.innerHTML).toBe("const a = 1");
  });
});
