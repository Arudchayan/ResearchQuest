import { Fragment, type ReactNode } from "react";

function normalizeQuery(query: string) {
  return query.trim().replace(/\s+/g, " ");
}

/** Marks every case-insensitive occurrence of the query (or of any term) as text nodes. */
export function highlightMatch(text: string, query: string | string[]): ReactNode {
  const terms = [query].flat().map(normalizeQuery).filter(Boolean);
  if (!terms.length) {
    return text;
  }

  // Longest first, so a whole phrase wins over one of its words.
  const escaped = terms
    .sort((a, b) => b.length - a.length)
    .map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const parts = text.split(new RegExp(`(${escaped.join("|")})`, "gi"));

  // split() puts the captured matches at the odd positions.
  return parts.map((part, index) =>
    index % 2 ? (
      <mark
        key={`highlight-${index}`}
        className="rounded-sm bg-primary-50 px-0.5 py-0.5 text-text-primary"
      >
        {part}
      </mark>
    ) : (
      <Fragment key={`text-${index}`}>{part}</Fragment>
    ),
  );
}
