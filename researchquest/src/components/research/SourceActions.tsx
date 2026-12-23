import { useState } from "react";
import { Button } from "../ui/button";
import { useIdeas } from "../../hooks/useIdeas";
import { usePapers } from "../../hooks/usePapers";
import { supabase } from "../../lib/supabase";
import { useAppStore } from "../../store/appStore";
import type { Idea, Paper, PaperDraft } from "../../types/database";
import type { DeepResearchData } from "../../utils/deepResearch";
import { buildSearchReceipt, paperDraftFrom } from "../../utils/deepResearchRun";
import { downloadFile } from "../../utils/export";
import { logger } from "../../utils/logger";
import { findLibraryPaperByDoi } from "../../utils/paperUtils";

type Known = Pick<Paper, "id" | "doi" | "source_url">;

const matching = (draft: PaperDraft, papers: Known[]) =>
  findLibraryPaperByDoi(papers, draft.doi) ??
  (draft.source_url ? papers.find((p) => p.source_url === draft.source_url) : undefined);

/** Library rows that already hold one of these works, including ones not loaded in this tab. */
async function findStored(drafts: PaperDraft[], userId: string): Promise<Known[]> {
  const rows: Known[] = [...useAppStore.getState().papers];
  const unknown = drafts.filter((draft) => !matching(draft, rows));
  for (const column of ["doi", "source_url"] as const) {
    const values = unknown.flatMap((draft) => draft[column] ?? []);
    if (values.length === 0) continue;
    const { data, error } = await supabase
      .from("papers")
      .select("id,doi,source_url")
      .eq("user_id", userId)
      .in(column, values);
    // Creating without knowing what is stored could duplicate a paper.
    if (error) throw new Error(error.message);
    rows.push(...((data ?? []) as Known[]));
  }
  return rows;
}

/** Keep the chosen works, or take a record of the search away. */
export function SourceActions({
  idea,
  found,
  draft,
  disabled,
}: {
  idea: Idea;
  found: DeepResearchData;
  draft: DeepResearchData;
  disabled: boolean;
}) {
  const userId = useAppStore((state) => state.user?.id);
  const { createPapers } = usePapers(userId);
  const { updateIdea } = useIdeas(userId);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [withIdea, setWithIdea] = useState(false);
  const selected = draft.papers ?? [];
  // Older search services return no DOI, so matching the library would miss.
  const canSave = found.nextOffset !== undefined;

  const save = async () => {
    if (!userId) return;
    setSaving(true);
    setMessage("");
    try {
      const drafts = selected.map(paperDraftFrom);
      const stored = await findStored(drafts, userId);
      const missing = drafts.filter((d) => !matching(d, stored));
      const created = missing.length ? await createPapers(missing) : [];
      const ids = drafts.flatMap((d) => matching(d, [...stored, ...created])?.id ?? []);
      const state = useAppStore.getState();
      if (state.user?.id !== userId) return;
      const linked = (state.ideas.find((i) => i.id === idea.id) ?? idea).linked_paper_ids ?? [];
      const summary = `${created.length} added to your library, ${new Set(ids).size - created.length} already there.`;
      const failed = drafts.length - ids.length;
      const ok = ids.length === 0 || (await updateIdea(idea.id, { linked_paper_ids: [...new Set([...linked, ...ids])] }, idea.stage));
      setMessage(
        `${summary}${failed ? ` ${failed} could not be saved.` : ""}${
          ok ? (ids.length ? " Linked to this idea." : "") : " Not linked to this idea; save again to retry."
        }`,
      );
    } catch (error) {
      logger.error("Saving research sources failed", error);
      setMessage("Could not check your library. Nothing was saved; try again.");
    } finally {
      setSaving(false);
    }
  };

  const exportReceipt = () =>
    downloadFile(
      JSON.stringify(buildSearchReceipt(found, draft, withIdea ? idea : undefined), null, 2),
      `search-receipt-${found.timestamp.slice(0, 10)}.json`,
      "application/json",
    );

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled || saving || !canSave || selected.length === 0}
          onClick={() => void save()}
        >
          {saving ? "Saving to library…" : `Add ${selected.length} selected to library`}
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={exportReceipt}>
          Export search receipt
        </Button>
        <label className="flex items-center gap-2 text-caption text-text-secondary">
          <input type="checkbox" checked={withIdea} onChange={(event) => setWithIdea(event.target.checked)} />
          Include the idea’s title and description
        </label>
      </div>
      <p className="text-caption text-text-tertiary">
        {canSave
          ? "Adding matches papers you already have by DOI and links them to this idea."
          : "Adding to the library needs an updated search service: these results carry no DOI to match."}
      </p>
      <p role="status" className="text-small text-text-secondary">
        {message}
      </p>
    </div>
  );
}
