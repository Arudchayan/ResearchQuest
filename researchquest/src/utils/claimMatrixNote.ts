import { paperPathFromTopic } from "../lib/paperTopicOrigin";
import type { Paper } from "../types/database";
import { evidenceSource } from "./evidenceClip";

export const CLAIM_MATRIX_NOTE_TAG = "claim-evidence-matrix";

type PaperSource = Pick<Paper, "title" | "doi" | "source_url">;
type RecordedSource = { title: string; doi: string | null; url: string | null };

export function recordMatrixSource(paper: PaperSource): RecordedSource {
  return {
    title: paper.title,
    doi: paper.doi?.trim() || null,
    url: evidenceSource({ source_url: paper.source_url ?? null }) || null,
  };
}

export type MatrixEvidence = {
  source: RecordedSource;
  paperId: string | null;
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
  linkedPaperIds: ReadonlySet<string>,
) {
  const lines = [`# Claim-to-evidence matrix: ${literal(topic.name)}`];
  const ids = new Set([topic.id]);

  for (const claim of claims) {
    lines.push("", `## ${literal(claim.text)}`);
    if (claim.edges.length === 0) lines.push("", "No evidence linked.");
    for (const edge of claim.edges) {
      const { paperId, direction, confidence, locator, rationale, source } = edge;
      const label = direction === "supports" ? "Supports" : "Disputes";
      const live = paperId !== null && linkedPaperIds.has(paperId);
      const currentRecord = live
        ? `[Open current paper record](<..${paperPathFromTopic(encodeURIComponent(paperId), topic.id)}>)`
        : "Paper no longer linked to this topic";
      if (live) ids.add(paperId);
      const doi = source.doi ? ` · DOI: ${literal(source.doi)}` : "";
      const url = source.url ? ` · Original URL: ${literal(source.url)}` : "";
      lines.push("", `- **${label}** · ${confidence} confidence · Locator: ${literal(locator)}`,
        `  ${literal(rationale)}`, `  Recorded at attachment: ${literal(source.title || "Untitled paper")}${doi}${url}`,
        `  ${currentRecord}`);
    }
  }

  return {
    title: `Evidence matrix: ${topic.name}`.slice(0, 255),
    markdown_body: lines.join("\n") + "\n",
    tags: [CLAIM_MATRIX_NOTE_TAG],
    linked_entity_ids: [...ids],
  };
}
