/** Prefix on heading element ids, so note text can never claim an app id or a global name. */
export const HEADING_ID_PREFIX = "user-content-";

export interface HastNode {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
  position?: { start: { line: number } };
}

export function headingSlug(text: string): string {
  const slug = text.trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s_-]/gu, "").replace(/\s+/g, "-");
  return slug || "section";
}

function textOf(node: HastNode): string {
  return node.type === "text" ? node.value ?? "" : (node.children ?? []).map(textOf).join("");
}

/** Names a task's checkbox after its own text, not that of tasks nested under it. */
function nameTaskCheckbox(item: HastNode) {
  const isBox = (node: HastNode) => node.tagName === "input";
  // A loose list wraps the item's content in a paragraph.
  const holder = item.children?.some(isBox) ? item : item.children?.find((child) => child.tagName === "p");
  const box = holder?.children?.find(isBox);
  if (!holder || !box) return;
  const text = textOf({ ...holder, children: holder.children?.filter((child) => child.tagName !== "ul" && child.tagName !== "ol") ?? [] });
  box.properties = { ...box.properties, ariaLabel: text.trim() };
}

/** The blocks a jump can land on. */
const BLOCK_TAG = /^(h[1-6]|p|li|pre|blockquote|tr)$/;

/**
 * Rehype plugin: stamps blocks with their source line, and gives every heading a deterministic id from its text, in
 * document order. A repeated label gets -1, -2, so each occurrence has its own
 * anchor. Run it after sanitizing.
 */
export function rehypeHeadingAnchors() {
  return (tree: unknown) => {
    const used = new Set<string>();
    const visit = (node: HastNode) => {
      if (node.position && BLOCK_TAG.test(node.tagName ?? "")) {
        node.properties = { ...node.properties, dataLine: node.position.start.line };
      }
      if (node.tagName === "li") nameTaskCheckbox(node);
      if (node.type === "element" && /^h[1-6]$/.test(node.tagName ?? "")) {
        const base = headingSlug(textOf(node));
        let slug = base;
        for (let repeat = 1; used.has(slug); repeat++) slug = `${base}-${repeat}`;
        used.add(slug);
        node.properties = { ...node.properties, id: `${HEADING_ID_PREFIX}${slug}`, ariaLabel: textOf(node).trim() };
        return;
      }
      node.children?.forEach(visit);
    };
    visit(tree as HastNode);
  };
}
