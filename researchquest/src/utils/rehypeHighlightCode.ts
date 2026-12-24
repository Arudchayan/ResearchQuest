import { createLowlight } from "lowlight";
import type { HastNode } from "./headingAnchors";
import { highlightAliases, highlightLanguages } from "./highlightLanguages";

const lowlight = createLowlight(highlightLanguages);
lowlight.registerAlias(highlightAliases);

function highlight(code: HastNode) {
  const className = code.properties?.className;
  const classes = Array.isArray(className) ? className.map(String) : [];
  const language = classes.find((name) => name.startsWith("language-"))?.slice(9);
  if (!language) return;
  code.properties = { ...code.properties, className: ["hljs", ...classes] };
  if (!lowlight.registered(language)) return;
  // Markdown code holds text only.
  const text = (code.children ?? []).map((child) => child.value ?? "").join("");
  const { children } = lowlight.highlight(language, text);
  if (children.length > 0) code.children = children as HastNode[];
}

/**
 * Colours fenced code that names its language. Stands in for `rehype-highlight`,
 * which always bundles 37 grammars, whichever languages it is given.
 */
export function rehypeHighlightCode() {
  const visit = (parent: HastNode) => {
    for (const child of parent.children ?? []) {
      if (child.tagName === "code" && parent.tagName === "pre") highlight(child);
      else visit(child);
    }
  };
  return (tree: unknown) => visit(tree as HastNode);
}
