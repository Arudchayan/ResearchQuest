export function normalizePhraseText(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ");
}

/** Quoted phrases are literal, adjacent, and bounded by whole words. */
export function parseSearchQuery(query: string) {
  const phrases: RegExp[] = [];
  const remaining = query.replace(/"([^"]*)"/g, (_match, phrase: string) => {
    const normalized = normalizePhraseText(phrase.trim());
    if (normalized) {
      const literal = normalized.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      phrases.push(new RegExp(
        "(?:^|[^\\p{L}\\p{M}\\p{N}_])" + literal + "(?![\\p{L}\\p{M}\\p{N}_])",
        "u",
      ));
    }
    return " ";
  });
  return {
    phrases,
    rest: remaining.trim(),
    unclosedQuote: remaining.includes('"'),
  };
}
