import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { navigateToView } from "../lib/softNavigation";
import { isDemoMode, supabase } from "../lib/supabase";
import { askBeforeLeaving } from "../lib/unsavedText";
import { useAppStore } from "../store/appStore";
import type { Idea, IdeaStage, Task } from "../types/database";
import { createdToastId } from "./useEntityCrud";

type CreateTask = (fields: Partial<Task>) => Promise<Task | null>;
type UpdateIdea = (id: string, updates: Partial<Idea>, oldStage: IdeaStage) => Promise<boolean>;

function openTask(task: Task) {
  askBeforeLeaving(() => {
    const store = useAppStore.getState();
    store.setSelectedTask(task);
    store.setSelectedIdea(null);
    navigateToView("tasks", `/tasks/${task.id}`);
  });
}

export function useIdeaTaskPromotion(createTask: CreateTask, updateIdea: UpdateIdea) {
  const tasks = useAppStore((state) => state.tasks);
  const userId = useAppStore((state) => state.user?.id);
  const byIdea = useMemo(() => new Map(
    (tasks ?? [])
      .filter((task) => task.user_id === userId && task.source_idea_id)
      .map((task) => [task.source_idea_id, task]),
  ), [tasks, userId]);
  const inFlight = useRef(false);
  const [pendingIdeaId, setPendingIdeaId] = useState<string | null>(null);

  const promote = async (idea: Idea) => {
    if (inFlight.current || !userId || idea.user_id !== userId) return;
    const existing = byIdea.get(idea.id);
    if (existing) {
      openTask(existing);
      return;
    }

    inFlight.current = true;
    setPendingIdeaId(idea.id);
    try {
      if (!isDemoMode) {
        const { error } = await supabase.from("tasks")
          .select("source_idea_id", { head: true })
          .eq("user_id", userId)
          .limit(0);
        if (useAppStore.getState().user?.id !== userId) return;
        if (error) {
          toast.error("Idea promotion is unavailable right now. Try again later; you can still create tasks in Tasks.");
          return;
        }
      }
      // Never create an unlinked task as a fallback: a second click could
      // duplicate it, and the next migration cannot safely recover its source.
      const created = await createTask({
        title: idea.title,
        ...(idea.description ? { description: idea.description.slice(0, 1000) } : {}),
        priority: "medium",
        category: "Research",
        completed: false,
        source_idea_id: idea.id,
      });
      if (useAppStore.getState().user?.id !== userId) return;
      if (!created) {
        // A different tab may have promoted the same idea before this request.
        const { data } = await supabase.from("tasks").select("*")
          .eq("user_id", userId).eq("source_idea_id", idea.id).maybeSingle();
        if (useAppStore.getState().user?.id !== userId) return;
        if (data) openTask(data as Task);
        else toast.error("Failed to create task");
        return;
      }

      // Replaces the message about the new task, which has no way to it.
      toast.success("Task added", { id: createdToastId(created.id), action: { label: "Open task", onClick: () => openTask(created) } });
      // A seed that is worked on is developing. Later stages claim evidence, which a task is not.
      if (idea.stage === "Seed") await updateIdea(idea.id, { stage: "Developing" }, idea.stage);
    } finally {
      inFlight.current = false;
      setPendingIdeaId(null);
    }
  };

  return { byIdea, pendingIdeaId, promote };
}
