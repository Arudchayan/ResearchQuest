import { compareNewestLibraryRows } from "../../lib/libraryContinuation";
import type { Idea } from "../../types/database";

/** The scale is said in the choices, where it is needed. */
export const IDEA_RATING_FIELDS: readonly {
  key: "priority_impact" | "priority_effort" | "priority_confidence";
  label: string;
  scale: Partial<Record<number, string>>;
}[] = [
  { key: "priority_impact", label: "Impact", scale: { 1: "small", 5: "large" } },
  { key: "priority_effort", label: "Effort", scale: { 1: "cheap", 5: "costly" } },
  { key: "priority_confidence", label: "Confidence", scale: { 1: "low", 5: "high" } },
];

export const PRIORITY_RULE = "Impact × confidence ÷ effort";

/** Null until all three ratings are set. */
export function ideaPriorityScore({ priority_impact: impact, priority_effort: effort, priority_confidence: confidence }: Idea): number | null {
  return impact && effort && confidence ? (impact * confidence) / effort : null;
}

/** Highest score first, the newest edit first among equals, and unrated ideas last. */
export const compareByPriority = (a: Idea, b: Idea) =>
  (ideaPriorityScore(b) ?? -1) - (ideaPriorityScore(a) ?? -1) || compareNewestLibraryRows(a, b);
