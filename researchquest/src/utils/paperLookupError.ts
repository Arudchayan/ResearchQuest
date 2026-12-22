/**
 * A lookup that got no usable answer. A DOI or query that simply matches
 * nothing is not an error; these two states must never read as "not found".
 */
export const LOOKUP_UNAVAILABLE =
  "Crossref is unavailable right now. Try again in a few minutes.";
export const LOOKUP_INVALID_RESPONSE =
  "Crossref returned a response that could not be read. Try again later.";

export class PaperLookupError extends Error {
  constructor(readonly code: "PROVIDER_UNAVAILABLE" | "PROVIDER_INVALID_RESPONSE") {
    super(code === "PROVIDER_UNAVAILABLE" ? LOOKUP_UNAVAILABLE : LOOKUP_INVALID_RESPONSE);
  }
}
