import ReactMarkdown from "react-markdown";
import { remarkGfmParse } from "../../utils/remarkGfmParse";
import rehypeSanitize from "rehype-sanitize";
import { sanitizeMarkdownUrl } from "../../utils/sanitizeMarkdown";

const REMARK_PLUGINS = [remarkGfmParse];
const REHYPE_PLUGINS = [rehypeSanitize];

/**
 * Read-mode view of an idea description. Rendered as Markdown through the
 * app's sanitised pipeline (raw HTML is never interpreted); the stored string
 * stays literal Markdown for edit mode.
 */
export function IdeaDescription({ markdown }: { markdown: string }) {
  return (
    <div className="text-body text-text-secondary">
      <ReactMarkdown
        remarkPlugins={REMARK_PLUGINS}
        rehypePlugins={REHYPE_PLUGINS}
        urlTransform={sanitizeMarkdownUrl}
        components={{
          a: ({ href, children }) => (
            <a href={href} target="_blank" rel="noopener noreferrer">
              {children}
            </a>
          ),
          img: ({ alt }) => alt || null,
        }}
      >
        {markdown}
      </ReactMarkdown>
    </div>
  );
}
