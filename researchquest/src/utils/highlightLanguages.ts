// The note preview highlights lowlight's `common` set. These grammars repeat
// each other's keyword and selector tables, and gzip only finds a repeat within
// 32 KB, so import each family together, ahead of the rest of the set. Import
// this module before `rehype-highlight`, or the order is lost.
import arduino from "highlight.js/lib/languages/arduino";
import cpp from "highlight.js/lib/languages/cpp";
import c from "highlight.js/lib/languages/c";
import javascript from "highlight.js/lib/languages/javascript";
import typescript from "highlight.js/lib/languages/typescript";
import css from "highlight.js/lib/languages/css";
import less from "highlight.js/lib/languages/less";
import scss from "highlight.js/lib/languages/scss";
import { common } from "lowlight";

/** The same languages, under the same names, as `rehype-highlight` uses by default. */
export const highlightLanguages = { ...common, arduino, cpp, c, javascript, typescript, css, less, scss };
