import { useState } from "react";
import { Button } from "../ui/button";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { useTopicContext } from "../topics/topicContext";
import { useTopics } from "../../hooks/useTopics";
import { supabase } from "../../lib/supabase";
import { useAppStore } from "../../store/appStore";
import { logger } from "../../utils/logger";

const normalize = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();

type Props = { ideaId: string; keywords: string[] };

/**
 * Suggested keywords stay text until the reader picks some: each then links an
 * existing topic of the same name, or creates one after confirmation.
 */
export function KeywordReview(props: Props) {
  const [open, setOpen] = useState(false);
  const count = new Set(props.keywords.map(normalize).filter(Boolean)).size;
  return (
    <div className="space-y-2">
      <Button type="button" variant="outline" size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>
        Review {count} keyword suggestion(s) as topics
      </Button>
      {open && <KeywordChoices {...props} />}
    </div>
  );
}

function KeywordChoices({ ideaId, keywords }: Props) {
  const userId = useAppStore((state) => state.user?.id);
  const { topics, loading, createTopic, attachTopicToEntity } = useTopics(userId, { owner: false });
  const context = useTopicContext(topics);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [confirming, setConfirming] = useState(false);
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState("");

  const unique = [...new Map(keywords.filter((k) => k.trim()).map((k) => [normalize(k), k.trim()]))];
  const matches = (key: string) => topics.filter((topic) => normalize(topic.name) === key);
  const toCreate = unique.filter(([key]) => chosen.has(key) && matches(key).length === 0);

  const apply = async () => {
    if (!userId) return;
    setConfirming(false);
    setWorking(true);
    setMessage("");
    const confirmed = new Set(toCreate.map(([key]) => key));
    try {
      // Re-read the names: another tab may have created one of them meanwhile.
      const { data, error } = await supabase.from("topics").select("id,name").eq("user_id", userId);
      if (error) throw new Error(error.message);
      const rows = (data ?? []) as { id: string; name: string }[];
      let linked = 0;
      let failed = 0;
      for (const [key, name] of unique.filter(([k]) => chosen.has(k))) {
        const same = rows.filter((row) => normalize(row.name) === key);
        const existing = same.find((row) => row.id === picked[key]) ?? same[0];
        const id = existing?.id ?? (confirmed.has(key) ? (await createTopic({ name }))?.id : undefined);
        if (id && (await attachTopicToEntity(id, ideaId, "idea"))) linked += 1;
        else failed += 1;
      }
      setChosen(new Set());
      setMessage(`${linked} topic(s) linked to this idea.${failed ? ` ${failed} could not be linked.` : ""}`);
    } catch (error) {
      logger.error("Linking suggested topics failed", error);
      setMessage("Topics could not be read. Nothing was linked; try again.");
    } finally {
      setWorking(false);
    }
  };

  const toggle = (key: string) =>
    setChosen((current) => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  return (
    <div className="space-y-2">
      <ul aria-label="Keyword suggestions" className="space-y-1">
        {unique.map(([key, name]) => {
          const found = matches(key);
          const tooLong = found.length === 0 && name.length > 50;
          return (
            <li key={key} className="flex flex-wrap items-center gap-2 text-small text-text-secondary">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={chosen.has(key)}
                  disabled={loading || working || tooLong}
                  onChange={() => toggle(key)}
                />
                {name}
              </label>
              <span className="text-caption text-text-tertiary">
                {found.length
                  ? `existing topic “${found[0]!.name}”`
                  : tooLong
                    ? "too long for a topic name"
                    : "new topic"}
              </span>
              {found.length > 1 && (
                <select
                  aria-label={`Which topic for ${name}`}
                  value={picked[key] ?? found[0]!.id}
                  onChange={(event) => setPicked({ ...picked, [key]: event.target.value })}
                  className="rounded-control border border-border-subtle bg-bg-surface px-2 py-1 text-caption text-text-primary"
                >
                  {found.map((topic) => (
                    <option key={topic.id} value={topic.id}>
                      {topic.name} ({context.describe(topic)})
                    </option>
                  ))}
                </select>
              )}
            </li>
          );
        })}
      </ul>
      <Button
        type="button"
        size="sm"
        disabled={loading || working || chosen.size === 0}
        onClick={() => (toCreate.length ? setConfirming(true) : void apply())}
      >
        {working ? "Linking…" : `Link ${chosen.size} topic(s)`}
      </Button>
      <p role="status" className="text-small text-text-secondary">
        {message}
      </p>
      <ConfirmDialog
        isOpen={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={() => void apply()}
        title="Create new topics?"
        message={`This creates ${toCreate.map(([, name]) => `“${name}”`).join(", ")} and links every checked keyword to this idea.`}
        confirmText="Create and link"
        variant="info"
      />
    </div>
  );
}
