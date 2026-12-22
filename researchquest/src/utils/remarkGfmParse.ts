import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";

interface ParserData {
  micromarkExtensions?: unknown[];
  fromMarkdownExtensions?: unknown[];
}

/**
 * GitHub-flavoured Markdown parsing for react-markdown.
 *
 * Same as `remark-gfm` with default options, minus its Markdown serializer:
 * the app only renders Markdown, so writing it back out was dead weight.
 */
export function remarkGfmParse(this: unknown): void {
  const data = (this as { data(): ParserData }).data();
  (data.micromarkExtensions ??= []).push(gfm());
  (data.fromMarkdownExtensions ??= []).push(gfmFromMarkdown());
}
