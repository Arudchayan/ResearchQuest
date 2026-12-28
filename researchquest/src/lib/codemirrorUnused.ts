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
 * Always imported by `@codemirror/lang-markdown`:
 *
 * - `@codemirror/lang-html`: colours and completes HTML typed into a note. Notes
 *   never render raw HTML, so it stays plain text in the editor too.
 *
 * Delete the matching alias to restore it.
 */
export const lintKeymap = [];
export const oneDark = [];

/** Accepts the raw HTML and finds nothing in it. */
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

export const html = () => ({ language: { parser: new PlainTextParser() }, support: [] });
export const htmlCompletionSource = () => null;
