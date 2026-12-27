/**
 * Author names are stored as plain strings and read here, the only place that
 * guesses. The spellings that need no guess are
 *
 *   "Family, Given", "Family, Jr., Given", "Family, Given, Jr."
 *   "{Name}"    an organization, printed whole
 *   "others"    BibTeX's "and others": the list is known to be incomplete
 *
 * and every import and lookup stores one of them whenever "Given Family" would
 * read back differently. In a name without a comma:
 *
 *   - a word such as "Consortium" or "University" makes it an organization;
 *   - a last "Jr.", "Sr.", "II", "III" or "IV" is a suffix;
 *   - the surname starts at the first lowercase word ("van der Berg"), at a
 *     capitalised prefix ("De Morgan"), or before a Spanish "y" ("Ramón y
 *     Cajal"), and is otherwise the last word;
 *   - a name in Chinese, Japanese or Korean script has the family name first.
 *
 * A two-word surname typed as "Gabriel García Márquez" is still read wrongly;
 * only a comma can say so.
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
  /\b(?:academy|agency|association|bureau|centre|collaborat(?:ion|ors)|college|commission|committee|consortium|corporation|council|department|federation|foundation|group|initiative|institut(?:e|ion)|laboratory|ministry|nations|network|organi[sz]ation|programme|society|team|university)\b/i;
// Lowercase words, then a prefix joined to the name: "de la", "'t", "de l'", "al-".
const PARTICLE = /^(?:['’]?\p{Ll}[\p{L}'’]*\s+)*(?:(?:d|l|dell|dall|nell)['’]|(?:a[lnrstdz]|el|ash)-)?(?=[^\p{Ll}\s])/u;
const CAPITAL_PREFIX = /^(?:Van|Von|De|Den|Der|Del|Della|Di|Da|Du|Dos|Das|La|Le|El|Al|Bin|Ibn|St\.?)$/;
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
    (word, i) => i > 0 && i < last && (lowercase(word) || CAPITAL_PREFIX.test(word)),
  );
  if (at < 0) return last;
  return /^(?:y|e|i)$/.test(words[at]!) && at > 1 ? at - 1 : at;
}

export function parseAuthorName(name: string): AuthorName {
  const text = name.trim().replace(/\s+/g, " ");
  const braced = /^\{(.*)\}$/.exec(text);
  if (braced) return literalName(braced[1]!.trim());

  const parts = text.split(",").map((part) => part.trim());
  let suffix = "";
  const at = parts.findIndex((part, i) => i > 0 && SUFFIX.test(part));
  if (at > 0) [suffix] = parts.splice(at, 1) as [string];
  if (parts.length > 2 && !parts[parts.length - 1]) parts.pop();
  if (parts.length > 1) {
    const [family, given] = parts as [string, string];
    // A closing comma is how EndNote and RIS files mark an organization.
    if (parts.length > 2 || !given || COMPANY.test(given)) return literalName(text.replace(/,$/, ""));
    return personName(family, given, suffix);
  }

  const words = parts[0]!.split(" ");
  if (words.length > 2 && !suffix && SUFFIX.test(words[words.length - 1]!)) suffix = words.pop()!;
  if (words.length > 1 && CJK.test(text)) return personName(words[0]!, words.slice(1).join(" "));
  if (words.length > 1 && !suffix && ORGANIZATION.test(text)) return literalName(text);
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
  if (isCjkName(name)) return name.family + name.given;
  const full = name.given ? `${name.given} ${surname(name)}` : surname(name);
  return name.suffix ? `${full}, ${name.suffix}` : full;
}

export function displayAuthors(authors: string[]): string {
  return authors.map(displayAuthor).join(", ");
}

/**
 * The stored spelling of a structured author from a lookup or a reference
 * file. Mirrored by `authorName` in the fetch-paper Edge function.
 */
export function storedAuthorName(author: {
  given?: string;
  family?: string;
  suffix?: string;
  name?: string;
}): string {
  const tidy = (part = "") => part.trim();
  const [given, family] = [tidy(author.given), tidy(author.family)];
  // Crossref also puts degrees here.
  const suffix = SUFFIX.test(tidy(author.suffix)) ? tidy(author.suffix) : "";
  // An organization arrives as `name`; a lone multiword family is one name too.
  const whole = family ? (given ? "" : family) : tidy(author.name);
  const listed = (...parts: string[]) => parts.filter(Boolean).join(", ");
  if (whole) return whole.includes(" ") ? `{${whole}}` : listed(whole, suffix);
  const plain = listed(`${given} ${family}`.trim(), suffix);
  // Only "Family, Given" keeps a multiword surname together, unless it opens
  // with a lowercase particle that is recognised without help.
  const read = parseAuthorName(plain);
  const readable =
    !(family.includes(" ") && !/^['’]?\p{Ll}/u.test(family)) &&
    !read.literal && surname(read) === family && read.given === given && read.suffix === suffix;
  return readable ? plain : listed(family, suffix, given);
}
