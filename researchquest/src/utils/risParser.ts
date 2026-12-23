import { normalizeAuthorName, type BibTeXEntry } from "./bibtexParser";

/** RIS reference types to the vocabulary `normalizePaperWorkType` understands. */
const RIS_TYPES: Record<string, string> = {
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
};

/** First tag wins, in the order listed. */
const FIELDS = {
  title: ["TI", "T1", "CT", "BT"],
  journal: ["JO", "JF", "T2", "JA"],
  publisher: ["PB"],
  doi: ["DO"],
  url: ["UR", "L2"],
  abstract: ["AB", "N2"],
  year: ["PY", "Y1", "DA"],
  volume: ["VL"],
  issue: ["IS"],
} as const;

/**
 * Parse a RIS file into the same entries the BibTeX parser yields, so both
 * formats share one preview and write path. A record runs from `TY` to `ER`;
 * an untagged line continues the field above it.
 */
export function parseRIS(input: string): BibTeXEntry[] {
  const entries: BibTeXEntry[] = [];
  const keys = new Set<string>();
  let record: Map<string, string[]> | null = null;
  let tag = "";

  const finish = () => {
    if (!record) return;
    const read = (tags: readonly string[]) =>
      tags.map((name) => record!.get(name)?.[0]?.trim()).find(Boolean);
    const source = read(["ID"]);
    let id = source ?? `record-${entries.length + 1}`;
    for (let n = 2; keys.has(id); n++) id = `${source ?? "record"}-${n}`;
    keys.add(id);
    const type = read(["TY"]) ?? "";
    const entry: BibTeXEntry = {
      id,
      // A UUID is a database id (our own RIS export), not a citation key.
      risKey: source && !/^[\da-f]{8}-([\da-f]{4}-){3}[\da-f]{12}$/i.test(source) ? source : "",
      type: RIS_TYPES[type] ?? type.toLowerCase(),
      authors: [...(record.get("AU") ?? []), ...(record.get("A1") ?? [])]
        .map(normalizeAuthorName)
        .filter(Boolean),
    };
    for (const [field, tags] of Object.entries(FIELDS)) {
      const value = read(tags);
      if (value) entry[field] = value;
    }
    const start = read(["SP"]);
    const end = read(["EP"]);
    if (start) entry.pages = end && end !== start ? `${start}-${end}` : start;
    // "2021/03/05/" and "2021-03" both begin with the year.
    entry.year = /^\d{4}\b/.exec(entry.year ?? "")?.[0];
    entries.push(entry);
    record = null;
  };

  for (const line of input.replace(/^\uFEFF/, "").split(/\r\n?|\n/)) {
    const match = /^([A-Z][A-Z0-9]) {1,2}-(?: (.*))?$/.exec(line);
    if (!match) {
      const values = record?.get(tag);
      if (values && line.trim()) values[values.length - 1] += ` ${line.trim()}`;
      continue;
    }
    tag = match[1]!;
    if (tag === "TY") {
      finish();
      record = new Map();
    }
    if (tag === "ER") finish();
    else if (record) record.set(tag, [...(record.get(tag) ?? []), match[2]?.trim() ?? ""]);
  }
  finish();
  return entries;
}
