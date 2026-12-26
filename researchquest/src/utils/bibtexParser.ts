/** Reads BibTeX and biblatex files, in the forms programs and people write them. */
import { MORE_AUTHORS, parseAuthorName, storedAuthorName, surname } from "./authorName";
import { resolveIdentifier } from "./identifier";
import { importEntry, uniqueIds, type ImportEntry, type ParsedReferences } from "./referenceImport";
import { closingBrace, decodeTeX, decodeVerbatim } from "./tex";

const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");

/** A field value as written: joined pieces, macros resolved, still in TeX. */
type Fields = Map<string, string>;

interface Block {
  type: string;
  key: string;
  fields: Fields;
  /** Names given a second, different value. */
  repeated: string[];
  notes: string[];
}

const ENTRY = /@\s*([a-zA-Z]+)\s*([{(])/g;
/** Where the next entry begins, for an entry that is never closed. */
const NEXT_ENTRY = /^[ \t]*@\s*[a-zA-Z]+\s*[{(]/gm;
const FIELD = /([a-zA-Z_][\w\-.:+]*)\s*=\s*/y;
const NEXT_FIELD = /\n\s*[a-zA-Z_][\w\-.:+]*\s*=\s*[{"\w]/g;

/** Reads one `@type{…}` whose contents start at `at`. */
function readBlock(input: string, type: string, at: number, closer: string, macros: Fields) {
  NEXT_ENTRY.lastIndex = at;
  const limit = NEXT_ENTRY.exec(input)?.index ?? input.length;
  const block: Block = { type, key: "", fields: new Map(), repeated: [], notes: [] };
  const skip = (pattern: RegExp) => {
    while (at < limit && pattern.test(input[at]!)) at++;
  };

  if (type !== "string") {
    const pattern = closer === ")" ? /^[^,{}=)]*/ : /^[^,{}=]*/;
    const [key = ""] = pattern.exec(input.slice(at, Math.min(limit, at + 500))) ?? [];
    // "@article{title = {…}" has no key.
    if (input[at + key.length] !== "=") {
      block.key = key.trim();
      at += key.length;
    }
  }

  /** Text up to `end`, or to the next field when the value is never closed. */
  const delimited = (name: string, end: number): string => {
    const start = at + 1;
    NEXT_FIELD.lastIndex = start;
    const next = NEXT_FIELD.exec(input)?.index ?? limit;
    // A value that takes in other fields and the entry's own closing brace was never closed.
    if (end >= 0 && (next > end || /\S/.test(input.slice(end + 1, limit)))) {
      at = end + 1;
      return input.slice(start, end);
    }
    block.notes.push(`The ${name} is never closed. Check this entry against the file.`);
    at = Math.min(next, limit);
    return input.slice(start, at).replace(/[\s,)}"]+$/, "");
  };

  const quote = (): number => {
    let depth = 0;
    for (let i = at + 1; i < limit; i++) {
      const c = input[i];
      if (c === "\\") i++;
      else if (c === "{") depth++;
      else if (c === "}") depth--;
      else if (c === '"' && depth <= 0) return i;
    }
    return -1;
  };

  const readValue = (name: string): string => {
    let value = "";
    for (;;) {
      if (input[at] === "{") value += delimited(name, closingBrace(input, at, limit));
      else if (input[at] === '"') value += delimited(name, quote());
      else {
        const start = at;
        skip(closer === ")" ? /[^\s,{}()"#]/ : /[^\s,{}"#]/);
        const word = input.slice(start, at);
        const month = MONTHS.indexOf(word.toLowerCase()) + 1;
        const known = macros.get(word.toLowerCase()) ?? (month ? MONTHS[month - 1] : undefined);
        if (known === undefined && /[a-z]/i.test(word)) {
          block.notes.push(`The ${name} is the abbreviation “${word}”, which this file does not define.`);
        }
        value += known ?? word;
      }
      const before = at;
      skip(/\s/);
      if (input[at] !== "#") {
        at = before;
        return value;
      }
      at++;
      skip(/\s/);
    }
  };

  let stray = "";
  for (;;) {
    skip(/[\s,]/);
    if (at >= limit) {
      block.notes.push("The entry is never closed. Check it against the file.");
      break;
    }
    if (input[at] === closer) {
      at++;
      break;
    }
    FIELD.lastIndex = at;
    const name = FIELD.exec(input)?.[1]?.toLowerCase();
    if (!name) {
      const end = input[at] === "{" ? closingBrace(input, at, limit) : -1;
      const next = end < 0 ? at + 1 : end + 1;
      stray += input.slice(at, next);
      at = next;
      continue;
    }
    at = FIELD.lastIndex;
    const value = readValue(name);
    if (type === "string") macros.set(name, value);
    // BibTeX takes the first of two values.
    else if (!block.fields.get(name)?.trim()) block.fields.set(name, value);
    else if (value.trim() && value !== block.fields.get(name)) block.repeated.push(`second ${name}`);
  }
  if (stray.trim() && type !== "string") {
    block.notes.push(`Text without a field name is left out: “${stray.trim().slice(0, 60)}”.`);
  }
  return { block, end: at, limit };
}

/** Splits outside braces, so "{Barnes and Noble}" stays in one piece. */
function splitOutside(text: string, separator: RegExp): string[] {
  const parts: string[] = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "{") {
      const end = closingBrace(text, i);
      if (end > 0) i = end;
      continue;
    }
    if (text[i] === "\\") {
      i++;
      continue;
    }
    separator.lastIndex = i;
    const match = separator.exec(text);
    if (!match) continue;
    parts.push(text.slice(start, i));
    start = i + match[0].length;
    i = start - 1;
  }
  return [...parts, text.slice(start)].map((part) => part.trim()).filter(Boolean);
}

/** The contents of a value that is one group, but not of `{\"O}`. */
const wholeGroup = (text: string) =>
  text.startsWith("{") && text[1] !== "\\" && closingBrace(text, 0) === text.length - 1
    ? text.slice(1, -1)
    : undefined;

/** One stored author from a BibTeX name; braces around a word group keep it together. */
function authorName(raw: string, decode: (tex: string) => string, notes: string[]): string {
  const whole = wholeGroup(raw);
  if (whole !== undefined) return storedAuthorName({ name: decode(whole) });
  const parts = splitOutside(raw, /,/y).map(decode);
  const plain = parts.join(", ");
  if (/^(?:others|et al\.?)$/i.test(plain)) return MORE_AUTHORS;
  if (parts.length > 1) {
    const name = parseAuthorName(plain);
    if (!name.literal) return storedAuthorName({ ...name, family: surname(name) });
    if (parts.length > 2) notes.push(`“${plain}” is kept as one name. BibTeX separates authors with “and”.`);
    return plain;
  }
  const words = splitOutside(raw, /\s+/y);
  const family = wholeGroup(words.pop() ?? "");
  return words.length && family && /\s/.test(family)
    ? storedAuthorName({ family: decode(family), given: decode(words.join(" ")) })
    : plain;
}

/** "2020-05-22", as much of it as `date`, or `year` with `month` and `day`, gives. */
function publicationDate(read: (name: string) => string, notes: string[]): string | undefined {
  const date = read("date");
  const [, start] = /^(\d{4}(?:-\d{2}(?:-\d{2})?)?)(?:$|T|\/)/.exec(date) ?? [];
  if (start) {
    if (/\/./.test(date)) notes.push(`Of the dates “${date}” only the first is kept.`);
    return start;
  }
  const year = read("year");
  for (const text of [date, year]) {
    if (text && !/^\d{4}$/.test(text)) notes.push(`The date “${text}” does not start with a four-digit year and is left out.`);
  }
  if (!/^\d{4}$/.test(year)) return undefined;
  const text = read("month").toLowerCase();
  const month = MONTHS.findIndex((name) => text.includes(name)) + 1 || Number(/^\d{1,2}$/.exec(text)?.[0] ?? 0);
  if (month < 1 || month > 12) {
    if (text) notes.push(`The month “${text}” is left out.`);
    return year;
  }
  const day = Number(/\d{1,2}/.exec(read("day") || (/[a-z]/.test(text) ? text : ""))?.[0] ?? 0);
  const two = (n: number) => String(n).padStart(2, "0");
  return day >= 1 && day <= 31 ? `${year}-${two(month)}-${two(day)}` : `${year}-${two(month)}`;
}

/** How the "not imported" note names fields whose own name says little. */
const LABELS = new Map([
  ["urldate", "access date"],
  ["langid", "language"],
  ["issn", "ISSN"],
  ["isbn", "ISBN"],
  ["pmid", "PubMed ID"],
  ["bdsk-url-1", "second link"],
]);

function toEntry(block: Block, parent: Block | undefined): Omit<ImportEntry, "id" | "originalId"> {
  const { fields } = block;
  const notes = [...block.notes];
  if (parent) {
    for (const [name, value] of parent.fields) {
      // The title of the parent is the book its chapters are in.
      const inherited = name === "title" && !parent.fields.has("booktitle") ? "booktitle" : name;
      if (name !== "title" || inherited === "booktitle") {
        if (!fields.has(inherited)) fields.set(inherited, value);
      }
    }
    fields.delete("crossref");
  }

  const used = new Set<string>();
  const unknown = new Set<string>();
  const decode = (tex: string) => decodeTeX(tex, unknown).replace(/\s+/g, " ").trim();
  /** The first of these fields that has a value; the others count as not imported. */
  const read = (...names: string[]): string => {
    const name = names.find((candidate) => fields.get(candidate)?.trim());
    if (!name) return "";
    used.add(name);
    return decode(fields.get(name)!);
  };
  const verbatim = (name: string): string => {
    used.add(name);
    return decodeVerbatim(fields.get(name) ?? "");
  };

  let type = block.type;
  const title = read("title");
  const subtitle = title && read("subtitle");
  const authors = splitOutside(fields.get("author") ?? "", /\s+and\s+/iy).map((name) => authorName(name, decode, notes));
  used.add("author");

  // Google Scholar and DBLP write arXiv papers as articles in "arXiv" or "CoRR".
  const container = read("journaltitle", "journal");
  const preprintServer = /^(?:arxiv\b|corr$)/i.test(container);
  const volume = read("volume");
  const server = decode(fields.get("eprinttype") ?? fields.get("archiveprefix") ?? "arxiv");
  let eprint = /^arxiv$/i.test(server) ? resolveIdentifier(decodeVerbatim(fields.get("eprint") ?? "")) : null;
  if (eprint) {
    for (const name of ["eprint", "eprinttype", "archiveprefix", "eprintclass", "primaryclass"]) used.add(name);
  } else if (preprintServer) {
    const number = /\d{4}\.\d{4,5}|[a-z-]+(?:\.[a-z]{2})?\/\d{7}/i.exec(`${container} ${volume}`)?.[0];
    eprint = resolveIdentifier(number ?? "");
  }
  const doi = verbatim("doi");
  const url = verbatim("url");
  if (preprintServer) type = "preprint";
  else if (/^(?:misc|online|unpublished)$/.test(type)) {
    const onArxiv = eprint ?? [doi, url].some((id) => /^10\.48550\/arxiv\./.test(resolveIdentifier(id)?.doi ?? ""));
    const labelled = /^preprint$/i.test(decode(fields.get("note") ?? ""));
    if (labelled) used.add("note");
    if (onArxiv || labelled) type = "preprint";
  }

  const howpublished = fields.get("howpublished") ?? "";
  const linked = /\\url|^\s*\{?https?:/.test(howpublished);
  const venue = preprintServer
    ? ""
    : container ||
      read("booktitle") ||
      (/book|report|collection|proceedings|thesis/.test(type) ? read("series") : "") ||
      (linked ? "" : read("howpublished")) ||
      read("eventtitle");
  const publisher = read("publisher", "institution", "school", "organization") || (preprintServer ? "arXiv" : "");

  const imported = {
    type,
    title: subtitle ? `${title}${/[?!:]$/.test(title) ? "" : ":"} ${subtitle}` : title,
    authors,
    date: publicationDate(read, notes),
    venue,
    publisher,
    volume: preprintServer ? "" : volume,
    issue: read("number", "issue"),
    pages: read("pages", "eid", "articleno"),
    doi,
    eprint: eprint?.arxivUrl,
    url: url || (linked ? /https?:\S+/.exec(verbatim("howpublished"))?.[0] : ""),
    // Blank lines separate paragraphs, so this one keeps its line breaks.
    abstract: decodeTeX((fields.get("abstract") ?? "").replace(/\r\n?/g, "\n"), unknown),
    key: block.key,
    source: "bibtex" as const,
  };
  used.add("abstract");

  if (imported.date && fields.has("date")) used.add("year").add("month").add("day");
  // A second field that repeats an imported value loses nothing.
  const kept = new Set<unknown>(Object.values(imported));
  const dropped = [...fields].flatMap(([name, value]) =>
    used.has(name) || !value.trim() || kept.has(decodeTeX(value).trim()) || kept.has(decodeVerbatim(value))
      ? []
      : [LABELS.get(name) ?? name],
  );
  if (unknown.size) notes.push(`Left as written, because the command is not known: ${[...unknown].join(", ")}.`);
  return importEntry(imported, [...dropped, ...block.repeated], notes);
}

export function parseBibTeX(source: string): ParsedReferences {
  const input = source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const macros: Fields = new Map();
  const blocks: Block[] = [];
  let outside = false;

  // Abbreviations first: a file may define them after the entries that use them.
  for (const pass of ["string", "entries"]) {
    let at = 0;
    for (;;) {
      ENTRY.lastIndex = at;
      const match = ENTRY.exec(input);
      if (!match) break;
      const type = match[1]!.toLowerCase();
      const start = ENTRY.lastIndex;
      // An email address in the text between entries.
      if (/\w/.test(input[match.index - 1] ?? "")) {
        at = start;
        continue;
      }
      if (type === "comment" || type === "preamble") {
        const end = match[2] === "{" ? closingBrace(input, start - 1) : -1;
        at = end < 0 ? start : end + 1;
        continue;
      }
      if ((type === "string") !== (pass === "string")) {
        // Entries are read once, in the second pass.
        at = start;
        continue;
      }
      const { block, end, limit } = readBlock(input, type, start, match[2] === "{" ? "}" : ")", macros);
      if (type !== "string") {
        blocks.push(block);
        outside ||= /^\s*[a-zA-Z]+\s*=\s*[{"\d]/m.test(input.slice(end, limit));
      }
      at = end;
    }
  }

  const ids = uniqueIds();
  const byKey = new Map(blocks.map((block) => [block.key.toLowerCase(), block]));
  const entries = blocks.map((block, index) => {
    const id = ids.take(block.key || `entry-${index + 1}`);
    const crossref = (block.fields.get("crossref") ?? "").trim().toLowerCase();
    const parent = crossref ? byKey.get(crossref) : undefined;
    const entry = toEntry(block, parent === block ? undefined : parent);
    // The library keeps the renamed key, so two papers never share one.
    if (id.originalId && entry.draft.citation_key) entry.draft.citation_key = id.id;
    return { ...id, ...entry };
  });
  return {
    entries,
    warnings: [
      ...ids.warnings(),
      ...(outside ? ["Some fields stand after the closing brace of their entry and were not read."] : []),
    ],
  };
}
