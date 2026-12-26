import { MORE_AUTHORS, parseAuthorName, storedAuthorName, surname } from "./authorName";
import { importEntry, uniqueIds, type ImportEntry, type ParsedReferences } from "./referenceImport";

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

/** "2021/03/05/", "2021-03" or "2021", as much as it gives. */
function publicationDate(text: string): string | undefined {
  const [, year, month, day] = /^(\d{4})(?:[/-](\d{1,2}))?(?:[/-](\d{1,2}))?(?!\d)/.exec(text) ?? [];
  const parts = [year, month, day];
  const known = parts.findIndex((part, i) => !Number(part) || (i === 1 && Number(part) > 12));
  return parts.slice(0, known < 0 ? 3 : known).map((part) => part!.padStart(2, "0")).join("-") || undefined;
}

function toEntry(record: Map<string, string[]>): Omit<ImportEntry, "id" | "originalId"> {
  const used = new Set<string>();
  const kept = new Set<string>();
  /** The first value of the first tag that has one. */
  const read = (...tags: string[]): string => {
    const tag = tags.find((name) => record.get(name)?.[0]);
    if (!tag) return "";
    used.add(tag);
    kept.add(record.get(tag)![0]!);
    return record.get(tag)![0]!;
  };

  const notes: string[] = [];
  const type = read("TY");
  const authors = ["AU", "A1"].flatMap((tag) => record.get(tag) ?? []).filter(Boolean).map(authorName);
  const start = read("SP");
  const end = read("EP");
  // DA is the fuller date, but some programs put another year in it.
  const [year, full] = [publicationDate(read("PY", "Y1")), publicationDate(read("DA"))];
  const fields = {
    type: RIS_TYPES.get(type) ?? type.toLowerCase(),
    title: read("TI", "T1", "CT") || (type.endsWith("BOOK") ? read("BT") : ""),
    authors,
    date: full && (!year || full.startsWith(year)) ? full : year,
    venue: read("JF", "T2", "BT", "JO", "JA", "J2"),
    publisher: read("PB"),
    volume: read("VL"),
    issue: read("IS"),
    pages: end && end !== start ? `${start}-${end}` : start,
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
    const rest = values.slice(used.has(tag) ? 1 : 0).filter((value) => value && !kept.has(value));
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
    else if (record) record.set(tag, [...(record.get(tag) ?? []), match[2]?.trim() ?? ""]);
  }
  finish();
  return { entries, warnings: ids.warnings() };
}
