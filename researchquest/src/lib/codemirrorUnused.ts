import { NodeType, Parser, Tree, type Input, type PartialParse } from "@lezer/common";

/**
 * Stand-ins for packages the note editor's dependencies always import but the
 * app can do without (aliased in vite.config.ts).
 *
 * Always imported by `@uiw/react-codemirror`:
 *
 * - `@codemirror/lint`: only its keymap is referenced and no linter is
 *   configured, so there are never diagnostics to show.
 * - `@codemirror/theme-one-dark`: used for `theme="dark"`; the editor passes
 *   the GitHub themes instead.
 *
 * Delete the matching alias before adding a linter or using One Dark.
 *
 * Always imported by `@codemirror/lang-html`, which `@codemirror/lang-markdown`
 * uses for HTML typed into a note:
 *
 * - `@codemirror/lang-javascript` and `@codemirror/lang-css`: HTML tags keep
 *   their colouring and completions, but the contents of `<script>`, `<style>`,
 *   `style=` and `on*=` stay uncoloured and get no completions.
 *
 * Delete both aliases to restore that, or before using either language.
 */
export const lintKeymap = [];
export const oneDark = [];

/** Accepts the embedded script or style text and finds nothing in it. */
class PlainTextParser extends Parser {
  configure() {
    return this;
  }

  createParse(input: Input, _fragments: unknown, ranges: readonly { from: number; to: number }[]): PartialParse {
    const from = ranges[0]?.from ?? 0;
    const to = ranges[ranges.length - 1]?.to ?? input.length;
    return {
      parsedPos: to,
      stoppedAt: null,
      stopAt() {},
      advance: () => new Tree(NodeType.none, [], [], to - from),
    };
  }
}

const plainText = { parser: new PlainTextParser() };
export const javascriptLanguage = plainText;
export const typescriptLanguage = plainText;
export const jsxLanguage = plainText;
export const tsxLanguage = plainText;
export const cssLanguage = plainText;
export const javascript = () => ({ support: [] });
export const css = javascript;
