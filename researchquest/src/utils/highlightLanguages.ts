// The languages coloured in the note preview: the ones research notes tend to
// hold. Anything else still shows as plain code. Each grammar costs bundle
// budget. Grammars that repeat each other's tables sit together, because gzip
// only finds a repeat within 32 KB.
import cpp from "highlight.js/lib/languages/cpp";
import c from "highlight.js/lib/languages/c";
import javascript from "highlight.js/lib/languages/javascript";
import typescript from "highlight.js/lib/languages/typescript";
import css from "highlight.js/lib/languages/css";
import bash from "highlight.js/lib/languages/bash";
import csharp from "highlight.js/lib/languages/csharp";
import diff from "highlight.js/lib/languages/diff";
import go from "highlight.js/lib/languages/go";
import ini from "highlight.js/lib/languages/ini";
import java from "highlight.js/lib/languages/java";
import json from "highlight.js/lib/languages/json";
import makefile from "highlight.js/lib/languages/makefile";
import markdown from "highlight.js/lib/languages/markdown";
import perl from "highlight.js/lib/languages/perl";
import plaintext from "highlight.js/lib/languages/plaintext";
import python from "highlight.js/lib/languages/python";
import pythonRepl from "highlight.js/lib/languages/python-repl";
import r from "highlight.js/lib/languages/r";
import ruby from "highlight.js/lib/languages/ruby";
import rust from "highlight.js/lib/languages/rust";
import shell from "highlight.js/lib/languages/shell";
import sql from "highlight.js/lib/languages/sql";
import xml from "highlight.js/lib/languages/xml";
import yaml from "highlight.js/lib/languages/yaml";

export const highlightLanguages = {
  cpp, c, javascript, typescript, css, bash, csharp, diff, go, ini, java, json,
  makefile, markdown, perl, plaintext, python, "python-repl": pythonRepl, r, ruby,
  rust, shell, sql, xml, yaml,
};

/** Close relatives that read well under another language's grammar. */
export const highlightAliases = { css: ["scss", "less"], cpp: ["arduino", "ino"] };
