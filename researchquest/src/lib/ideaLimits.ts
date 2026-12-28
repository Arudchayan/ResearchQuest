/** Idea text limits, as published by the API. Lengths are counted after trimming. */
export const IDEA_TITLE_MAX_LENGTH = 255;
export const IDEA_DESCRIPTION_MAX_LENGTH = 5000;
export const IDEA_CRITERIA_MAX_LENGTH = 2000;
/** What one piece of evidence holds; save_idea_with_links cuts longer text. */
export const EVIDENCE_LIMITS = { rationale: 500, locator: 100, quote: 2000 } as const;
