/**
 * Production stand-ins for packages `@uiw/react-codemirror` always imports but
 * the note editor cannot use (aliased in vite.config.ts):
 *
 * - `@codemirror/lint`: only its keymap is referenced and no linter is
 *   configured, so there are never diagnostics to show.
 * - `@codemirror/theme-one-dark`: used for `theme="dark"`; the editor passes
 *   the GitHub themes instead.
 *
 * Delete the matching alias before adding a linter or using One Dark.
 */
export const lintKeymap = [];
export const oneDark = [];
