/**
 * Headline capitals, which MLA and Chicago ask for in English titles only.
 * Lookups and files rarely say what language a title is in, so its words have
 * to: a title that is not clearly English stays as it was saved.
 */

const ENGLISH =
  /^(?:the|of|and|from|with|without|into|its|their|our|how|what|why|when|who|which|between|through|towards?|not|your?|this|that)$/;
/** Words that other languages have too ("for" is also Danish, "to" Polish), and endings that a few share. */
const MAYBE_ENGLISH =
  /^(?:an?|are|as|by|for|is|on|or|to|[a-z]{2,}(?:ing|ship|ness|less|ful|ity|ies|[eo]ry|try|omy|[ao]?gy|phy|[ae]?ncy|acy|[nlrghst]ical)|[a-z]{3,}(?:[^h]ed|ly))$/;
const FOREIGN =
  /^(?:de|del|della|des|di|du|da|dos|la|las|le|les|los|il|el|et|en|un|une|una|uno|sur|par|pour|avec|dans|ne|pas|con|por|para|per|und|der|das|den|dem|ein|eine|im|zur?|zum|von|mit|van|het|een|voor|och|og|av|af|med|om|til)$/;

/** Articles, conjunctions and prepositions, as citeproc-js lists them for title case. */
const MINOR =
  /^(?:an?|the|and|but|or|nor|so|yet|about|above|across|after|against|al|along|alongside|amid|among|amongst|around|as|at|before|behind|below|beneath|besides?|between|beyond|by|ca?|circa|despite|down|during|et|except|for|from|given|in|inside|into|like|modulo|near|next|of|off|on|onto|out|outside|over|per|plus|pro|qua|sans|since|than|through|throughout|till|to|towards?|under|underneath|until|unto|up|upon|versus|via|vs?|with|within|without|de|von|van)$/;

const WORD = /\\?[\p{L}\p{N}][^\s\-–—/,;?!:()[\]"“”‘\uE000-\uE002]*/gu;

function isEnglish(words: string[]): boolean {
  let score = 0;
  for (const word of words) {
    const lower = word.toLowerCase();
    // "Deep learning" is English, but the term is borrowed into titles in many languages.
    if (ENGLISH.test(lower) || (lower === "learning" && words.length < 4)) score += 2;
    else if (FOREIGN.test(lower)) score -= 2;
    else if (MAYBE_ENGLISH.test(lower)) score += 1;
    // English spells few words with other letters, apart from names.
    else if (/^[^\P{Ll}α-ω][^]*[ß-ɏ]/u.test(word)) score -= 1;
  }
  return score > 1;
}

/** Capitalises the lowercase words of an English title; words with capitals of their own stay. */
export function headline(title: string): string {
  const words = title.match(WORD) ?? [];
  if (!isEnglish(words)) return title;
  let count = 0;
  let end = 0;
  return title.replace(WORD, (word, at: number) => {
    const before = title.slice(end, at);
    const opens = !count++ || /[?!:]/.test(before);
    end = at + word.length;
    // "μ⁺", "x_i" and a "p" in mid-title are symbols, and "coli" in "E. coli" is a species.
    // The letter in "x-ray" and "e-learning" is part of a word.
    const isLetter = opens || (/^[ex]$/.test(word) && /^-\p{Ll}/u.test(title.slice(end)));
    const isWord = /^\p{Ll}[\p{L}\p{M}]/u.test(word) || (isLetter && /^\p{Ll}$/u.test(word));
    const isSpecies = before === " " && /(?:^|[^\p{L}.])\p{Lu}\. $/u.test(title.slice(Math.max(0, at - 4), at));
    if (!isWord || isSpecies || word !== word.toLowerCase() || /^[α-ω]/.test(word)) return word;
    // "In-Group", but "State-of-the-Art".
    const leads = opens || (title[end] === "-" && before !== "-");
    if (MINOR.test(word.replace(/\.$/, "")) && !leads && count < words.length) return word;
    return word.charAt(0).toUpperCase() + word.slice(1);
  });
}
