import { paperPathFromTopic } from "../lib/paperTopicOrigin";
import { evidenceSource } from "./evidenceClip";

export const CLAIM_MATRIX_NOTE_TAG = "claim-evidence-matrix";

export type MatrixEvidence = {
  paperId: string;
  direction: "supports" | "disputes";
  confidence: "low" | "moderate" | "high";
  rationale: string;
  locator: string;
};

const literal = (value: string) =>
  value.replace(/\r\n?|\n/g, " ").replace(/[\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e]/g, "\\$&");

export function buildClaimMatrixNote(
  topic: { id: string; name: string },
  claims: readonly { text: string; edges: readonly MatrixEvidence[] }[],
  papers: ReadonlyMap<string, { title: string; doi?: string; source_url?: string | null }>,
) {
  const lines = [`# Claim-to-evidence matrix: ${literal(topic.name)}`];
  const ids = new Set([topic.id]);

  for (const claim of claims) {
    lines.push("", `## ${literal(claim.text)}`);
    if (claim.edges.length === 0) lines.push("", "No evidence linked.");
    for (const edge of claim.edges) {
      const { paperId, direction, confidence, locator, rationale } = edge;
      const paper = papers.get(paperId);
      const label = direction === "supports" ? "Supports" : "Disputes";
      const source = paper
        ? `[${literal(paper.title || "Open paper")}](<..${paperPathFromTopic(encodeURIComponent(paperId), topic.id)}>)`
        : "Paper no longer linked to this topic";
      if (paper) ids.add(paperId);
      const original = paper && !paper.doi ? evidenceSource(paper) : "";
      const trace = paper?.doi ? ` · DOI: ${literal(paper.doi)}` :
        original ? ` · Original URL: ${literal(original)}` : "";
      lines.push("", `- **${label}** · ${confidence} confidence · Locator: ${literal(locator)}`,
        `  ${literal(rationale)}`, `  Source: ${source}${trace}`);
    }
  }

  return {
    title: `Evidence matrix: ${topic.name}`.slice(0, 255),
    markdown_body: lines.join("\n") + "\n",
    tags: [CLAIM_MATRIX_NOTE_TAG],
    linked_entity_ids: [...ids],
  };
}
