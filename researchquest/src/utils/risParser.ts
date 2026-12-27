import { MORE_AUTHORS, parseAuthorName, storedAuthorName, surname } from "./authorName";
import { importEntry, leadingDate, uniqueIds, type ImportEntry, type ParsedReferences } from "./referenceImport";

/** RIS reference types to the vocabulary `normalizePaperWorkType` understands. */
const RIS_TYPES = new Map(Object.entries({
  JOUR: "article",
  EJOUR: "article",
  MGZN: "article",
  CONF: "inproceedings",
  CPAPER: "inproceedings",
  BOOK: "book",
  EBOOK: "book",
  CHAP: "incollection",
  ECHAP: "incollection",
  THES: "thesis",
  RPRT: "report",
  UNPB: "preprint",
  GEN: "misc",
}));

/** What the tags that have no place in the library hold. */
const LABELS: Record<string, string> = {
  A2: "editors",
  DA: "date",
  ED: "editors",
  KW: "keywords",
  N1: "notes",
  SN: "ISSN or ISBN",
  L1: "file",
  Y2: "access date",
  LA: "language",
  CY: "place",
  ET: "edition",
  JA: "short journal name",
  JO: "short journal name",
  J2: "short journal name",
};

/** Tags that say how the record was stored, not what the work is. */
const HOUSEKEEPING = /^(?:TY|ID|DB|DP|ER|M3)$/;

function authorName(raw: string): string {
  if (/^(?:others|et al\.?),?$/i.test(raw)) return MORE_AUTHORS;
  const name = parseAuthorName(raw);
  return name.literal
    ? storedAuthorName({ name: name.family })
    : storedAuthorName({ ...name, family: surname(name) });
}

/** The fuller of the two dates a record gives, unless they disagree: some programs put another year in DA. */
function publicationDate(year: string, full: string, notes: string[]) {
  // "2021/03/05/" and "2021///" end in the season, which is mostly empty.
  const plain = (text: string) => text.replace(/\/{1,3}$/, "");
  const first = leadingDate(plain(year), notes) ?? "";
  const second = full.startsWith(first.slice(0, 4)) ? (leadingDate(plain(full), notes) ?? "") : "";
  const date = second.startsWith(first) ? second : first;
  return { date: date || undefined, usedFull: !!second && date.startsWith(second) };
}

function toEntry(record: Map<string, string[]>): Omit<ImportEntry, "id" | "originalId"> {
  const used = new Set<string>();
  /** The first value of the first tag that has one. Another of the tags loses nothing if it has the same. */
  const read = (...tags: string[]): string => {
    const value = tags.map((tag) => record.get(tag)?.[0]).find(Boolean) ?? "";
    for (const tag of tags) if (record.get(tag)?.[0] === value) used.add(tag);
    return value;
  };

  const notes: string[] = [];
  const type = read("TY");
  const authors = ["AU", "A1"].flatMap((tag) => record.get(tag) ?? []).filter(Boolean).map(authorName);
  const start = read("SP");
  const end = read("EP");
  const date = publicationDate(read("PY", "Y1"), record.get("DA")?.[0] ?? "", notes);
  if (date.usedFull) used.add("DA");
  const fields = {
    type: RIS_TYPES.get(type) ?? type.toLowerCase(),
    title: read("TI", "T1", "CT") || (type.endsWith("BOOK") ? read("BT") : ""),
    authors,
    date: date.date,
    venue: read("JF", "T2", "BT", "JO", "JA", "J2"),
    publisher: read("PB"),
    volume: read("VL"),
    issue: read("IS"),
    pages: start && end && end !== start ? `${start}-${end}` : start || end,
    doi: read("DO"),
    url: read("UR", "L2"),
    abstract: read("AB", "N2"),
    key: read("ID"),
    source: "ris" as const,
  };
  // A UUID is a database id (our own export), not a citation key.
  if (/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(fields.key)) fields.key = "";

  const dropped = [...record].flatMap(([tag, values]) => {
    if (HOUSEKEEPING.test(tag) || tag === "AU" || tag === "A1") return [];
    const rest = values.filter((value, i) => value && !(used.has(tag) && (!i || value === values[0])));
    if (!rest.length) return [];
    return [used.has(tag) ? `second ${tag}` : LABELS[tag] ? `${LABELS[tag]} (${tag})` : tag];
  });
  return importEntry(fields, dropped, notes);
}

/** Reads a RIS file. A record runs from `TY` to `ER`; an untagged line continues the field above it. */
export function parseRIS(input: string): ParsedReferences {
  const entries: ImportEntry[] = [];
  const ids = uniqueIds();
  let record: Map<string, string[]> | null = null;
  let tag = "";
  let blank = false;

  const finish = () => {
    if (!record) return;
    const entry = toEntry(record);
    entries.push({ ...ids.take(record.get("ID")?.[0] || `record-${entries.length + 1}`), ...entry });
    record = null;
  };

  for (const line of input.replace(/^\uFEFF/, "").split(/\r\n?|\n/)) {
    const match = /^([A-Z][A-Z0-9]) {1,2}-(?: (.*))?$/.exec(line);
    if (!match) {
      const values = record?.get(tag);
      const text = line.trim();
      if (values && text) values[values.length - 1] += (blank && /^(?:AB|N2)$/.test(tag) ? "\n\n" : " ") + text;
      blank = !text;
      continue;
    }
    blank = false;
    tag = match[1]!;
    if (tag === "TY") {
      finish();
      record = new Map();
    }
    if (tag === "ER") finish();
    else if (record) {
      const values = record.get(tag) ?? [];
      values.push(match[2]?.trim() ?? "");
      record.set(tag, values);
    }
  }
  finish();
  return { entries, warnings: ids.warnings() };
}
