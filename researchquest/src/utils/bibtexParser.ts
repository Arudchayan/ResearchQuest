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

/** Where the string opened at `start` closes; a quotation mark in braces does not close it. */
function closingQuote(input: string, start: number, limit: number): number {
  let depth = 0;
  for (let i = start + 1; i < limit; i++) {
    const c = input[i];
    if (c === "\\") i++;
    else if (c === "{") depth++;
    else if (c === "}") depth--;
    else if (c === '"' && depth <= 0) return i;
  }
  return -1;
}

/** Reads one `@type{…}` whose contents start at `at`. */
function readBlock(input: string, type: string, at: number, closer: string, macros: Fields) {
  NEXT_ENTRY.lastIndex = at;
  const limit = NEXT_ENTRY.exec(input)?.index ?? input.length;
  const block: Block = { type, key: "", fields: new Map(), repeated: [], notes: [] };
  const skip = (pattern: RegExp) => {
    while (at < limit && pattern.test(input[at]!)) at++;
  };

  const readKey = () => {
    const pattern = closer === ")" ? /^[^,{}=)]*/ : /^[^,{}=]*/;
    const [key = ""] = pattern.exec(input.slice(at, Math.min(limit, at + 500))) ?? [];
    // "@article{title = {…}" has no key.
    if (input[at + key.length] !== "=") {
      block.key = key.trim();
      at += key.length;
    }
  };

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

  const readValue = (name: string): string => {
    let value = "";
    for (;;) {
      if (input[at] === "{") value += delimited(name, closingBrace(input, at, limit));
      else if (input[at] === '"') value += delimited(name, closingQuote(input, at, limit));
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

  const store = (name: string, value: string) => {
    if (type === "string") macros.set(name, value);
    // BibTeX takes the first of two values.
    else if (!block.fields.get(name)?.trim()) block.fields.set(name, value);
    else if (value.trim() && value !== block.fields.get(name)) block.repeated.push(`second ${name}`);
  };

  if (type !== "string") readKey();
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
    store(name, readValue(name));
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
  return withMonth(year, read, notes);
}

function withMonth(year: string, read: (name: string) => string, notes: string[]): string {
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

const ARXIV_JOURNAL = /^(?:arxiv\b|corr$)/i;
const LINK = /\\url|^\s*\{?https?:/;

/** How the "not imported" note names fields whose own name says little. */
const LABELS = new Map([
  ["urldate", "access date"],
  ["langid", "language"],
  ["issn", "ISSN"],
  ["isbn", "ISBN"],
  ["pmid", "PubMed ID"],
  ["bdsk-url-1", "second link"],
]);

/** Gives an entry the fields it takes from its `crossref`; its own come first. */
function inherit({ fields }: Block, parent: Block) {
  for (const [name, value] of parent.fields) {
    // The title of the parent is the book its chapters are in.
    const inherited = name === "title" ? "booktitle" : name;
    if (name === "title" && parent.fields.has("booktitle")) continue;
    if (!fields.has(inherited)) fields.set(inherited, value);
  }
  fields.delete("crossref");
}

/** Reads the fields of one entry and remembers which of them were used. */
class EntryReader {
  readonly notes: string[];
  /** Commands met on the way that have no known meaning. */
  readonly unknown = new Set<string>();
  private readonly used = new Set<string>();

  constructor(readonly block: Block) {
    this.notes = [...block.notes];
  }

  raw(...names: string[]): string {
    for (const name of names) this.used.add(name);
    return names.map((name) => this.block.fields.get(name)?.trim()).find(Boolean) ?? "";
  }

  decode = (tex: string) => decodeTeX(tex, this.unknown).replace(/\s+/g, " ").trim();

  /** The first of these fields that has a value; the others count as not imported. */
  read = (...names: string[]): string => {
    const name = names.find((candidate) => this.block.fields.get(candidate)?.trim());
    return name ? this.decode(this.raw(name)) : "";
  };

  /** The field, but only once `test` finds what it is for in it. */
  peek(name: string, test: RegExp): boolean {
    const found = test.test(this.decode(this.block.fields.get(name) ?? ""));
    if (found) this.used.add(name);
    return found;
  }

  /** The fields no part of the draft came from. One that repeats an imported value loses nothing. */
  dropped(imported: object): string[] {
    const kept = new Set<unknown>(Object.values(imported));
    return [...this.block.fields].flatMap(([name, value]) =>
      this.used.has(name) || !value.trim() || kept.has(decodeTeX(value).trim()) || kept.has(decodeVerbatim(value))
        ? []
        : [LABELS.get(name) ?? name],
    );
  }
}

/** The arXiv page of the entry, from `eprint` or, on Google Scholar's preprints, the journal. */
function arxivPage(entry: EntryReader, journal: string): string | undefined {
  const { fields } = entry.block;
  const server = entry.decode(fields.get("eprinttype") ?? fields.get("archiveprefix") ?? "arxiv");
  const eprint = /^arxiv$/i.test(server) ? resolveIdentifier(decodeVerbatim(fields.get("eprint") ?? "")) : null;
  if (eprint) {
    entry.raw("eprint", "eprinttype", "archiveprefix", "eprintclass", "primaryclass");
    return eprint.arxivUrl;
  }
  const number = /\d{4}\.\d{4,5}|[a-z-]+(?:\.[a-z]{2})?\/\d{7}/i.exec(journal)?.[0];
  return resolveIdentifier(number ?? "")?.arxivUrl;
}

/** Where the work appeared: a journal, a book, a series or, failing those, wherever `howpublished` says. */
function venue(entry: EntryReader, type: string): string {
  return (
    entry.read("journaltitle", "journal") ||
    entry.read("booktitle") ||
    (/book|report|collection|proceedings|thesis/.test(type) ? entry.read("series") : "") ||
    (LINK.test(entry.block.fields.get("howpublished") ?? "") ? "" : entry.read("howpublished")) ||
    entry.read("eventtitle")
  );
}

/** The address in `howpublished = {\url{…}}`, the old place for one. */
function publishedLink(entry: EntryReader): string {
  if (!LINK.test(entry.block.fields.get("howpublished") ?? "")) return "";
  return /https?:\S+/.exec(decodeVerbatim(entry.raw("howpublished")))?.[0] ?? "";
}

/** BibTeX has no type for a preprint; an arXiv identifier or a note of that name marks one. */
function isPreprint(entry: EntryReader, identifiers: string[]): boolean {
  if (!/^(?:misc|online|unpublished)$/.test(entry.block.type)) return false;
  return entry.peek("note", /^preprint$/i) || identifiers.some((id) => resolveIdentifier(id)?.doi.startsWith("10.48550/arxiv."));
}

function toEntry(block: Block): Omit<ImportEntry, "id" | "originalId"> {
  const entry = new EntryReader(block);
  const { read, notes } = entry;
  const title = read("title");
  const subtitle = title && read("subtitle");
  const volume = read("volume");
  // Google Scholar and DBLP write arXiv papers as articles in "arXiv" or "CoRR".
  const onServer = entry.peek("journal", ARXIV_JOURNAL) || entry.peek("journaltitle", ARXIV_JOURNAL);
  const eprint = arxivPage(entry, onServer ? `${read("journaltitle", "journal")} ${volume}` : "");

  const doi = decodeVerbatim(entry.raw("doi"));
  const url = decodeVerbatim(entry.raw("url")) || publishedLink(entry);
  const type = onServer || isPreprint(entry, [doi, url, eprint ?? ""]) ? "preprint" : block.type;

  const imported = {
    type,
    title: subtitle ? `${title}${/[?!:]$/.test(title) ? "" : ":"} ${subtitle}` : title,
    authors: splitOutside(entry.raw("author"), /\s+and\s+/iy).map((name) => authorName(name, entry.decode, notes)),
    date: publicationDate(read, notes),
    venue: onServer ? "" : venue(entry, type),
    publisher: read("publisher", "institution", "school", "organization") || (onServer ? "arXiv" : ""),
    volume: onServer ? "" : volume,
    issue: read("number", "issue"),
    pages: read("pages", "eid", "articleno"),
    doi,
    eprint,
    url,
    // Blank lines separate paragraphs, so this one keeps its line breaks.
    abstract: decodeTeX(entry.raw("abstract"), entry.unknown),
    key: block.key,
    source: "bibtex" as const,
  };
  if (imported.date && block.fields.has("date")) entry.raw("year", "month", "day");
  const dropped = [...entry.dropped(imported), ...block.repeated];
  if (entry.unknown.size) {
    notes.push(`Left as written, because the command is not known: ${[...entry.unknown].join(", ")}.`);
  }
  return importEntry(imported, dropped, notes);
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
    if (parent && parent !== block) inherit(block, parent);
    const entry = toEntry(block);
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
