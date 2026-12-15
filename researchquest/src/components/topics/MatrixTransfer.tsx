import { useState } from "react";
import { MAX_MATRIX_DRAFT_BYTES, matrixTransferSourceKey, previewMatrixTransfer, rebaseMatrixTransfer, type DraftClaim } from "../../utils/claimMatrixDraft";
import { Button } from "../ui/button";

const pageSize = 12;

export function MatrixTransfer({ topicName, papers, onImport }: {
  topicName: string;
  papers: readonly { id: string; title: string; doi?: string | null }[];
  onImport: (claims: DraftClaim[]) => void;
}) {
  const [preview, setPreview] = useState<ReturnType<typeof previewMatrixTransfer> | null>(null);
  const [choices, setChoices] = useState(new Map<string, string>());
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  const [paperPage, setPaperPage] = useState(0);
  const recorded = new Map<string, { title: string; doi: string | null; url: string | null; locators: string[] }>();
  preview?.claims.forEach(({ edges }, claimIndex) => edges.forEach((edge, edgeIndex) => {
    const key = matrixTransferSourceKey(edge, claimIndex, edgeIndex);
    const group = recorded.get(key);
    if (group) group.locators.push(edge.locator);
    else recorded.set(key, { ...edge.source, locators: [edge.locator] });
  }));

  return (
    <details className="space-y-2 text-small">
      <summary className="cursor-pointer">Restore a matrix from another topic or account</summary>
      <p>Choose a downloaded matrix. Only papers you select below will link to records in this topic.</p>
      <label className="block">
        Choose a matrix to transfer
        <input type="file" accept=".json,application/json" disabled={reading} className="block max-w-full"
          onChange={async ({ currentTarget: input }) => {
            const file = input.files?.[0];
            input.value = "";
            setPreview(null);
            setChoices(new Map());
            setPaperPage(0);
            setError("");
            if (!file) return;
            if (file.size > MAX_MATRIX_DRAFT_BYTES) { setError("Choose a matrix no larger than 2 MiB."); return; }
            setReading(true);
            try { setPreview(previewMatrixTransfer(await file.text())); }
            catch { setError("Choose a valid ResearchQuest matrix draft. Nothing was added."); }
            finally { setReading(false); }
          }} />
      </label>
      {error && <p role="alert">{error}</p>}
      {preview && (
        <div className="space-y-2">
          <p>From <strong>{preview.topic.name}</strong> into <strong>{topicName}</strong>: {preview.claims.length} {preview.claims.length === 1 ? "claim" : "claims"}.</p>
          {[...recorded].slice(paperPage * pageSize, (paperPage + 1) * pageSize).map(([sourceId, source], index) => (
            <label key={sourceId} className="block">
              Paper {paperPage * pageSize + index + 1}: {source.title}{source.doi && ` (${source.doi})`}{source.locators.length === 1 ? ` · ${source.locators[0]}` : ` · ${source.locators.length} citations`}
              {source.url && <span className="block break-all text-text-secondary">Recorded URL: {source.url}</span>}
              <select className="block max-w-full" value={choices.get(sourceId) ?? ""}
                onChange={(event) => {
                  const selected = event.target.value;
                  setChoices((old) => new Map(old).set(sourceId, selected));
                }}>
                <option value="">Keep recorded evidence without a link</option>
                {papers.map((paper) => <option key={paper.id} value={paper.id}>{paper.title}{paper.doi && ` (${paper.doi})`}</option>)}
              </select>
            </label>
          ))}
          {recorded.size > pageSize && (
            <div className="flex items-center gap-2">
              <Button type="button" variant="ghost" disabled={paperPage === 0}
                onClick={() => setPaperPage((page) => page - 1)}>Previous papers</Button>
              <span>{paperPage + 1} / {Math.ceil(recorded.size / pageSize)}</span>
              <Button type="button" variant="ghost" disabled={(paperPage + 1) * pageSize >= recorded.size}
                onClick={() => setPaperPage((page) => page + 1)}>Next papers</Button>
            </div>
          )}
          <Button type="button" variant="outline" onClick={() => {
            onImport(rebaseMatrixTransfer(preview.claims, choices, new Set(papers.map((paper) => paper.id))));
            setPreview(null);
            setChoices(new Map());
          }}>Add transferred claims to this draft</Button>
          <Button type="button" variant="ghost" onClick={() => { setPreview(null); setChoices(new Map()); }}>Cancel transfer</Button>
        </div>
      )}
    </details>
  );
}
