import { recordMatrixSource, type MatrixEvidence } from "./claimMatrixNote";

const format = "researchquest-claim-evidence-draft";
export const MAX_MATRIX_DRAFT_BYTES = 2 * 1024 * 1024;
export const MATRIX_DRAFT_TOO_LARGE = "This draft exceeds the 2 MiB reopen limit. Nothing was downloaded. Keep this draft open and reopen the original files separately to download smaller copies.";
const fitsDraft = (raw: string) => new TextEncoder().encode(raw).byteLength <= MAX_MATRIX_DRAFT_BYTES;
type DraftClaim = { text: string; edges: MatrixEvidence[] };
const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const checked = (value: unknown, max: number) =>
  typeof value === "string" && value.trim() && value.length <= max ? value : null;

export function encodeMatrixDraft(topic: { id: string; name: string }, claims: readonly { text: string; edges: readonly MatrixEvidence[] }[], pretty = true) {
  const raw = JSON.stringify({
    format, version: 1, topic,
    claims: claims.map(({ text, edges }) => ({
      text,
      evidence: edges.map(({ paperId, direction, confidence, rationale, locator, source }) => ({
        paperId, direction, confidence, rationale, locator,
        paperTitle: source.title, doi: source.doi, sourceUrl: source.url,
      })),
    })),
  }, null, pretty ? 2 : undefined);
  if (!fitsDraft(raw)) throw new Error(MATRIX_DRAFT_TOO_LARGE);
  return raw;
}

export function decodeMatrixDraft(raw: string, topicId: string): DraftClaim[] {
  const invalid = () => new Error("Choose a valid ResearchQuest matrix draft.");
  if (!fitsDraft(raw)) throw invalid();
  let payload: unknown;
  try { payload = JSON.parse(raw); } catch { throw invalid(); }
  if (!isRecord(payload) || payload.format !== format || payload.version !== 1 ||
    !isRecord(payload.topic) || !Array.isArray(payload.claims) || payload.claims.length === 0) throw invalid();
  if (payload.topic.id !== topicId) throw new Error("This draft belongs to a different topic.");
  return payload.claims.map((claim: unknown) => {
    if (!isRecord(claim) || !Array.isArray(claim.evidence)) throw invalid();
    const text = checked(claim.text, 300);
    if (!text) throw invalid();
    const edges = claim.evidence.map((edge: unknown): MatrixEvidence => {
      if (!isRecord(edge)) throw invalid();
      const paperId = checked(edge.paperId, 128);
      const rationale = checked(edge.rationale, 500);
      const locator = checked(edge.locator, 120);
      const { direction, confidence } = edge;
      if (!paperId || !rationale || !locator || (direction !== "supports" && direction !== "disputes") ||
        (confidence !== "low" && confidence !== "moderate" && confidence !== "high")) throw invalid();

      const source = recordMatrixSource({
        title: checked(edge.paperTitle, 2048) ?? "Untitled paper",
        doi: checked(edge.doi, 1024) ?? "",
        source_url: checked(edge.sourceUrl, 8192),
      });
      return { paperId, direction, confidence, rationale, locator, source };
    });
    return { text, edges };
  });
}
