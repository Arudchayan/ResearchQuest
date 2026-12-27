/**
 * Author names are stored as plain strings and read here, the only place that
 * guesses. The spellings that need no guess are
 *
 *   "Family, Given", "Family, Jr., Given", "Family, Given, Jr."
 *   "{Name}"    an organization, printed whole
 *   "others"    BibTeX's "and others": the list is known to be incomplete
 *
 * and every import and lookup stores one of them whenever "Given Family" could
 * be read differently. In a name without a comma the given name comes first, in
 * every script, because that is how lookups and imports have always stored it:
 *
 *   - a word such as "Consortium" or "University" makes it an organization, and
 *     so does "Council" or "Bureau", which are surnames too, beside "National"
 *     or "of";
 *   - a last "Jr.", "Sr.", "II", "III" or "IV" is a suffix;
 *   - the surname starts at the first lowercase word ("van der Berg"), at a
 *     capitalised prefix ("De Morgan", "Ó Briain"), or before a Spanish "y"
 *     ("Ramón y Cajal"), and is otherwise the last word;
 *   - "Van" and the like are part of the given name before a common East Asian
 *     surname ("Cuong Van Pham").
 *
 * "Gabriel García Márquez" and "村上 春樹" are still read wrongly; only a comma
 * can say where such a surname starts.
 */
export interface AuthorName {
  /** The surname without its particle, or the whole of a literal name. */
  family: string;
  given: string;
  /** A lowercase "van der", "de" or "al-" that some styles move or sort past. */
  particle: string;
  suffix: string;
  /** An organization or other name that is never inverted or initialised. */
  literal: boolean;
}

/** The stored entry that stands for authors a source did not name. */
export const MORE_AUTHORS = "others";

const SUFFIX = /^(?:jr\.?|sr\.?|ii|iii|iv)$/i;
const COMPANY = /^(?:inc|ltd|llc|corp|gmbh)\.?$/i;
// Words that mark an organization saved without braces.
const ORGANIZATION =
  /\b(?:agency|association|collaborat(?:ion|ors)|commission|committee|consortium|corporation|department|federation|foundation|group|initiative|institut(?:e|ion)|laboratory|ministry|network|organi[sz]ation|programme|society|team|university)\b/i;
// These are surnames too, so a second word has to agree.
const MAYBE_ORGANIZATION = /\b(?:academy|bureau|cent(?:re|er)|college|council|nations)\b/i;
const OFFICIAL = /\b(?:of|for|and|the|national|international|european|american|british|royal|world|united|state|federal|research|medical|health)\b/i;
// Lowercase words, then a prefix joined to the name: "de la", "'t", "de l'", "al-".
const PARTICLE = /^(?:['’]?\p{Ll}[\p{L}'’]*\s+)*(?:(?:d|l|dell|dall|nell)['’]|(?:a[lnrstdz]|el|ash)-)?(?=[^\p{Ll}\s])/u;
const PREFIXES = "Van|Von|De|Den|Der|Del|Della|Di|Da|Du|Dos|Das|La|Le|El|Al|Ibn|St\\.?|Ó|Ua|Uí|N[ií]c?|Mac";
const CAPITAL_PREFIX = new RegExp(`^(?:${PREFIXES})$`);
/** A given name with a word that would be taken for the start of the surname. */
const PARTICLE_IN_GIVEN = new RegExp(`(?:^|\\s)(?:['’]?\\p{Ll}|(?:${PREFIXES})(?:\\s|$))`, "u");
/** Surnames whose given names contain syllables such as "Van", "Da" and "Di". */
const EAST_ASIAN =
  /^(?:Bui|Cai|Cao|Chen|Cheng|Dang|Deng|Ding|Dong|Duong|Fan|Feng|Gao|Guo|Han|Ho|Hoang|Hu|Huang|Huynh|Jiang|Jin|Le|Li|Liang|Lin|Liu|Lu|Luo|Ly|Ma|Ngo|Nguyen|Pan|Peng|Pham|Phan|Shen|Shi|Song|Sun|Tan|Tang|Tran|Truong|Vo|Vu|Wang|Wei|Wu|Xie|Xu|Yang|Yao|Ye|Yu|Yuan|Zeng|Zhang|Zhao|Zheng|Zhou|Zhu)$/;
const CJK = /^[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}ー・\s]+$/u;

const literalName = (family: string): AuthorName => ({
  family,
  given: "",
  particle: "",
  suffix: "",
  literal: true,
});

function personName(surname: string, given: string, suffix = ""): AuthorName {
  const particle = PARTICLE.exec(surname)?.[0] ?? "";
  return { family: surname.slice(particle.length), given, particle: particle.trim(), suffix, literal: false };
}

/** Where the surname starts in a name without commas. */
function surnameStart(words: string[]): number {
  const last = words.length - 1;
  const lowercase = (word: string) => /^['’]?\p{Ll}/u.test(word);
  // "bell hooks" is not a surname of two words.
  if (lowercase(words[0]!)) return last;
  // The prefix joined to "ibn Mūsā al-Khwārizmī" or "de l'Hôpital" is the one that counts.
  if (/^\p{Ll}+['’-]\p{Lu}/u.test(words[last]!)) {
    let start = last;
    while (lowercase(words[start - 1]!)) start--;
    return start;
  }
  const at = words.findIndex(
    (word, i) =>
      i > 0 && i < last && (lowercase(word) || (CAPITAL_PREFIX.test(word) && !EAST_ASIAN.test(words[last]!))),
  );
  if (at < 0) return last;
  return /^(?:y|e|i)$/.test(words[at]!) && at > 1 ? at - 1 : at;
}

const isOrganization = (text: string) =>
  ORGANIZATION.test(text) || (MAYBE_ORGANIZATION.test(text) && OFFICIAL.test(text));

export function parseAuthorName(name: string): AuthorName {
  const text = name.trim().replace(/\s+/g, " ");
  const braced = /^\{(.*)\}$/.exec(text);
  if (braced) return literalName(braced[1]!.trim());

  const parts = text.split(",").map((part) => part.trim());
  let suffix = "";
  const at = parts.findIndex((part, i) => i > 0 && SUFFIX.test(part));
  if (at > 0) [suffix] = parts.splice(at, 1) as [string];
  const words = parts[0]!.split(" ");
  // "Robert Downey Jr." and "Downey Jr., Robert".
  if (words.length > (parts.length > 1 ? 1 : 2) && !suffix && SUFFIX.test(words[words.length - 1]!)) {
    suffix = words.pop()!;
    parts[0] = words.join(" ");
  }
  if (parts.length > 2 && !parts[parts.length - 1]) parts.pop();
  if (parts.length > 1) {
    const [family, given] = parts as [string, string];
    // A closing comma is how EndNote and RIS files mark an organization.
    if (parts.length > 2 || !given || COMPANY.test(given)) return literalName(text.replace(/,$/, ""));
    return personName(family, given, suffix);
  }

  if (words.length > 1 && !suffix && isOrganization(text)) return literalName(text);
  const start = surnameStart(words);
  return personName(words.slice(start).join(" "), words.slice(0, start).join(" "), suffix);
}

/** The particle and family name together: "van der Berg", "al-Khwarizmi". */
export function surname({ particle, family }: AuthorName): string {
  return particle && !/['’-]$/.test(particle) ? `${particle} ${family}` : particle + family;
}

/** Chinese, Japanese and Korean names run together, family name first. */
export function isCjkName({ family, given }: AuthorName): boolean {
  return CJK.test(family + given);
}

/** The name as it reads in a byline: no braces, given name first. */
export function displayAuthor(author: string): string {
  if (author === MORE_AUTHORS) return "et al.";
  const name = parseAuthorName(author);
  // Without a comma nobody knows which half is the surname, so it stays as saved.
  if (isCjkName(name)) return author.includes(",") ? name.family + name.given : author.trim();
  const full = name.given ? `${name.given} ${surname(name)}` : surname(name);
  return name.suffix ? `${full}, ${name.suffix}` : full;
}

export function displayAuthors(authors: string[]): string {
  return authors.map(displayAuthor).join(", ");
}

/**
 * The first authors of a long list: "First, Second, Third and 57 more". A list
 * no longer than `most` is shown whole.
 */
export function shortAuthors(authors: string[], most = 4): string {
  const incomplete = authors[authors.length - 1] === MORE_AUTHORS;
  const known = incomplete ? authors.slice(0, -1) : authors;
  if (known.length <= most) return displayAuthors(authors);
  const first = displayAuthors(known.slice(0, 3));
  return incomplete ? `${first}, et al.` : `${first} and ${known.length - 3} more`;
}

/**
 * The stored spelling of a structured author from a lookup or a reference
 * file. `authorName` in the fetch-paper Edge function is its copy, and both are
 * tested on the same names.
 */
export function storedAuthorName(author: {
  given?: string;
  family?: string;
  suffix?: string;
  name?: string;
}): string {
  const tidy = (part = "") => part.trim();
  const [given, family] = [tidy(author.given), tidy(author.family)];
  const suffix = SUFFIX.test(tidy(author.suffix)) ? tidy(author.suffix) : "";
  // An organization arrives as `name`; a lone multiword family is one name too.
  const whole = family ? (given || suffix ? "" : family) : tidy(author.name) || given;
  if (whole) return whole.includes(" ") ? `{${whole}}` : whole;
  const clear =
    !suffix && !CJK.test(family + given) && !SUFFIX.test(family) && !PARTICLE_IN_GIVEN.test(given) &&
    (!family.includes(" ") || /^['’]?\p{Ll}/u.test(family));
  return clear ? `${given} ${family}`.trim() : [family, suffix, given].filter(Boolean).join(", ");
}
