/**
 * Author names are stored as plain strings. Three spellings carry structure:
 * "Family, Given" (optionally with a Jr./III suffix), "{Literal name}" for an
 * organization, and the legacy "Given Family" form, which is split on a
 * lowercase particle ("van Beethoven") or else on the last word.
 */
export interface AuthorName {
  family: string;
  given: string;
  suffix?: string;
  /** An organization or other name that is never inverted or initialised. */
  literal?: boolean;
}

const SUFFIX = /^(?:jr\.?|sr\.?|ii|iii|iv)$/i;
// Words that mark an organization saved without braces.
const ORGANIZATION =
  /\b(?:consortium|collaboration|collaborators|institute|university|organi[sz]ation|committee|laboratory|initiative|agency|ministry|commission|foundation|association|society|network|group|team)\b/i;

export function parseAuthorName(name: string): AuthorName {
  const text = name.trim().replace(/\s+/g, " ");
  const braced = /^\{(.*)\}$/.exec(text);
  if (braced) return { family: braced[1]!.trim(), given: "", literal: true };

  const parts = text.split(",").map((part) => part.trim()).filter(Boolean);
  let suffix: string | undefined;
  // "Given Family, Jr." and BibTeX's "Family, Jr., Given".
  if (parts.length === 2 && SUFFIX.test(parts[1]!)) suffix = parts.pop();
  else if (parts.length === 3 && SUFFIX.test(parts[1]!)) [suffix] = parts.splice(1, 1);
  if (parts.length === 2) return { family: parts[0]!, given: parts[1]!, suffix };

  const plain = parts.join(", ");
  const words = plain.split(" ");
  if (words.length > 1 && ORGANIZATION.test(plain)) {
    return { family: plain, given: "", literal: true };
  }
  const particle = words.findIndex(
    (word, i) => i > 0 && i < words.length - 1 && /^\p{Ll}/u.test(word),
  );
  const start = particle > 0 && /^\p{Lu}/u.test(words[0]!) ? particle : words.length - 1;
  return { family: words.slice(start).join(" "), given: words.slice(0, start).join(" "), suffix };
}

/** The name as it reads in a byline: no braces, given name first. */
export function displayAuthor(name: string): string {
  const { family, given, suffix } = parseAuthorName(name);
  const full = given ? `${given} ${family}` : family;
  return suffix ? `${full}, ${suffix}` : full;
}

export function displayAuthors(authors: string[]): string {
  return authors.map(displayAuthor).join(", ");
}

/**
 * The stored spelling of a provider's structured author. Mirrored by
 * `authorName` in the fetch-paper Edge function.
 */
export function storedAuthorName(author: {
  given?: string;
  family?: string;
  name?: string;
}): string {
  const given = author.given?.trim() ?? "";
  const family = author.family?.trim() ?? "";
  // An organization arrives as `name`; a lone multiword family is one name too.
  const whole = family ? (given ? "" : family) : (author.name?.trim() ?? "");
  if (whole) return whole.includes(" ") ? `{${whole}}` : whole;
  // Only "Family, Given" keeps a multiword surname together, unless it opens
  // with a lowercase particle that is recognised without help.
  if (family.includes(" ") && !/^\p{Ll}/u.test(family)) return `${family}, ${given}`;
  return `${given} ${family}`.trim();
}
