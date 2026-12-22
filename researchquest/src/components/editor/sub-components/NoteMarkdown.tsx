import ReactMarkdown, { type Components, type Options } from "react-markdown";
// Before rehype-highlight, so its grammar order wins.
import { highlightLanguages } from "../../../utils/highlightLanguages";
import rehypeSanitize from "rehype-sanitize";
import rehypeHighlight from "rehype-highlight";
import { remarkGfmParse } from "../../../utils/remarkGfmParse";
import { sanitizeMarkdownUrl } from "../../../utils/sanitizeMarkdown";
import { rehypeHeadingAnchors } from "../../../utils/headingAnchors";

const REMARK_PLUGINS = [remarkGfmParse];
// Anchors come after sanitizing, which would otherwise rewrite their ids.
const REHYPE_PLUGINS: Options["rehypePlugins"] = [
  rehypeSanitize,
  rehypeHeadingAnchors,
  [rehypeHighlight, { languages: highlightLanguages }],
];

const COMPONENTS: Components = {
  img: ({ src, alt, title }) => {
    if (!src || src === "#") return alt || null;
    const url = new URL(src, window.location.href);
    if (url.origin === window.location.origin) return <img src={src} alt={alt ?? ""} title={title} />;
    if (url.protocol !== "http:" && url.protocol !== "https:") return alt || null;
    return <a href={url.href} target="_blank" rel="noopener noreferrer">{alt || "Open linked image"}</a>;
  },
};

/**
 * The one Markdown rendering of a note body, used by the preview and by copy
 * and print. `components` adds preview-only chrome on top.
 */
export function NoteMarkdown({ markdown, components }: { readonly markdown: string; readonly components?: Components }) {
  return (
    <ReactMarkdown
      remarkPlugins={REMARK_PLUGINS}
      rehypePlugins={REHYPE_PLUGINS}
      urlTransform={sanitizeMarkdownUrl}
      components={{ ...COMPONENTS, ...components }}
    >
      {markdown}
    </ReactMarkdown>
  );
}
