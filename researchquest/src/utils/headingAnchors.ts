/** Prefix on heading element ids, so note text can never claim an app id or a global name. */
export const HEADING_ID_PREFIX = "user-content-";

export interface HastNode {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

export function headingSlug(text: string): string {
  const slug = text.trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s_-]/gu, "").replace(/\s+/g, "-");
  return slug || "section";
}

function textOf(node: HastNode): string {
  return node.type === "text" ? node.value ?? "" : (node.children ?? []).map(textOf).join("");
}

/**
 * Rehype plugin: gives every heading a deterministic id from its text, in
 * document order. A repeated label gets -1, -2, so each occurrence has its own
 * anchor. Run it after sanitizing.
 */
export function rehypeHeadingAnchors() {
  return (tree: unknown) => {
    const used = new Set<string>();
    const visit = (node: HastNode) => {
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
