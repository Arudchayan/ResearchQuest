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
import { isValidUrl } from "../../utils/security";

type Known = Pick<Paper, "id" | "doi" | "source_url">;

/** DOI is authoritative: a shared URL must never bridge distinct known DOIs. */
const urlMatches = (draft: PaperDraft, papers: Known[]) =>
  draft.source_url ? [...new Map(papers.filter((p) => p.source_url === draft.source_url).map((p) => [p.id, p])).values()] : [];

function matching(draft: PaperDraft, papers: Known[]): Known | undefined {
  if (draft.doi) return findLibraryPaperByDoi(papers, draft.doi);
  const matches = urlMatches(draft, papers);
  return matches.length === 1 ? matches[0] : undefined;
}

/** Do not infer a DOI-less identity from a URL shared by distinct loaded works. */
function identifiedDrafts(drafts: PaperDraft[], loaded: PaperDraft[]) {
  const identitiesByUrl = new Map<string, Set<string>>();
  loaded.forEach((draft, index) => {
    if (!draft.source_url) return;
    const identities = identitiesByUrl.get(draft.source_url) ?? new Set<string>();
    // DOI aliases are normalized by paperDraftFrom; DOI-less results remain distinct.
    identities.add(draft.doi ? `doi:${draft.doi}` : `result:${index}`);
    identitiesByUrl.set(draft.source_url, identities);
  });
  const seenDois = new Set<string>();
  const distinct = drafts.filter((draft) => {
    if (!draft.doi) return true;
    if (seenDois.has(draft.doi)) return false;
    seenDois.add(draft.doi);
    return true;
  });
  const eligible: PaperDraft[] = [];
  const unresolved: PaperDraft[] = [];
  for (const draft of distinct) {
    const url = draft.source_url;
    // A literature result needs an external HTTP(S) source, not a relative path or mail address.
    const hasUniqueUrl = url && /^https?:\/\//i.test(url) && isValidUrl(url) &&
      identitiesByUrl.get(url)?.size === 1;
    (draft.doi || hasUniqueUrl ? eligible : unresolved).push(draft);
  }
  return { eligible, duplicates: drafts.length - distinct.length, unresolved };
}

/** Library rows that already hold one of these works, including ones not loaded in this tab. */
async function findStored(drafts: PaperDraft[], userId: string, current: () => boolean): Promise<Known[] | null> {
  let rows: Known[] = useAppStore.getState().papers.filter((paper) => paper.user_id === userId);
  const dois = [...new Set(drafts.flatMap((draft) =>
    draft.doi && !matching(draft, rows) ? [draft.doi] : []))];
  // Even a loaded URL-only match may be ambiguous with an unloaded library row.
  const urls = [...new Set(drafts.flatMap((draft) => !draft.doi && draft.source_url ? [draft.source_url] : []))];
  for (const [column, values] of [["doi", dois], ["source_url", urls]] as const) {
    if (values.length === 0) continue;
    if (!current()) return null;
    const { data, error } = await supabase
      .from("papers")
      .select("id,doi,source_url")
      .eq("user_id", userId)
      .in(column, values);
    if (!current()) return null;
    // Creating without knowing what is stored could duplicate a paper.
    if (error) throw new Error(error.message);
    // The scoped URL lookup is authoritative, including for deleted cached rows.
    if (column === "source_url") rows = rows.filter((row) => !values.includes(row.source_url ?? ""));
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
    if (!userId || idea.user_id !== userId || saving) return;
    setSaving(true);
    setMessage("");
    // Once the owner leaves, this operation must not resume even on an A→B→A switch.
    let active = true;
    const unsubscribe = useAppStore.subscribe((state) => {
      if (state.user?.id !== userId) active = false;
    });
    const current = () => active && useAppStore.getState().user?.id === userId;
    let lookupComplete = false;
    try {
      const { eligible, duplicates, unresolved } = identifiedDrafts(selected.map(paperDraftFrom), (found.papers ?? []).map(paperDraftFrom));
      const stored = await findStored(eligible, userId, current);
      if (!stored || !current()) return;
      lookupComplete = true;
      const resolvable = eligible.filter((draft) => {
        if (draft.doi || urlMatches(draft, stored).length <= 1) return true;
        unresolved.push(draft);
        return false;
      });
      const unverified = unresolved.length;
      const missing = resolvable.filter((d) => !matching(d, stored));
      const created = missing.length ? await createPapers(missing) : [];
      if (!current()) return;
      const matched = resolvable.flatMap((d) => matching(d, [...stored, ...created])?.id ?? []);
      const ids = [...new Set(matched)];
      const newIds = new Set(created.map((paper) => paper.id));
      const added = ids.filter((id) => newIds.has(id)).length;
      const state = useAppStore.getState();
      const linked = (state.ideas.find((i) => i.id === idea.id) ?? idea).linked_paper_ids ?? [];
      const summary = `${added} added to your library, ${ids.length - added} already there.`;
      const failed = resolvable.length - matched.length;
      const ok = ids.length === 0 || (await updateIdea(idea.id, { linked_paper_ids: [...new Set([...linked, ...ids])] }, idea.stage));
      if (!current()) return;
      setMessage(
        `${summary}${failed ? ` ${failed} could not be saved.` : ""}${
          unverified ? ` ${unverified} source${unverified === 1 ? "" : "s"} could not be matched safely. Review the DOI or source URL for: ${unresolved.map((draft) => draft.title).join("; ")}.` : ""
        }${duplicates ? ` ${duplicates} duplicate selection${duplicates === 1 ? "" : "s"} combined.` : ""}${
          ok ? (ids.length ? " Linked to this idea." : "") : " Not linked to this idea; save again to retry."
        }`,
      );
    } catch (error) {
      if (!current()) return;
      logger.error("Saving research sources failed", error);
      setMessage(lookupComplete
        ? "Could not finish saving or linking these sources. Try again to recheck your library."
        : "Could not check your library. Nothing was saved; try again.");
    } finally {
      unsubscribe();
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
          ? "Adding matches papers by DOI first, or an unambiguous source URL, and links them to this idea."
          : "Adding to the library needs an updated search service: these results carry no DOI to match."}
      </p>
      <p role="status" className="text-small text-text-secondary">
        {message}
      </p>
    </div>
  );
}
