import { describe, expect, it } from "vitest";
import { readLearningTaskHandoff } from "../../components/tasks/learningHandoff";
import { savedAtlasLessonUrl } from "../../components/tasks/savedLessonLink";

// Regression for #1550: Algorithms A6 and Analysis II lessons fell back to the Atlas homepage.
const draftFor = (lessonUrl: string) =>
  readLearningTaskHandoff(new URL(
    "https://rq.arudchayan.com/tasks?source=learning-platform&title=Study&lessonUrl=" + encodeURIComponent(lessonUrl),
  ));

describe("Atlas return links for Algorithms and Analysis II", () => {
  it.each([
    "https://lp.arudchayan.com/learn/algorithms-and-data-structures/a06/",
    "https://lp.arudchayan.com/learn/analysis-2/12-5/",
    "https://lp.arudchayan.com/learn/analysis-2/12-6/?ref=notes#proof",
    "https://lp.arudchayan.com/learn/bioinformatics-algorithms-lab/sequence-to-alignment/",
  ])("keeps the exact lesson in the draft and the saved task: %s", (lessonUrl) => {
    const draft = draftFor(lessonUrl);
    expect(draft?.lessonUrl).toBe(lessonUrl);
    // Simulated save and reload: the saved description is parsed again.
    expect(savedAtlasLessonUrl(draft?.description)).toBe(lessonUrl);
  });

  it.each([
    "https://evil.example/learn/analysis-2/12-5/",
    "https://lp.arudchayan.com:444/learn/algorithms-and-data-structures/a06/",
    "https://lp.arudchayan.com/learn/analysis-2/",
    "https://lp.arudchayan.com/learn/algorithms-and-data-structures/a06/admin/",
    "https://lp.arudchayan.com/learn/analysis-2/Bad_Slug/",
    "https://lp.arudchayan.com/learn/analysis-3/12-5/",
  ])("still rejects unrelated origins and invalid paths: %s", (lessonUrl) => {
    const draft = draftFor(lessonUrl);
    expect(draft?.lessonUrl ?? null).toBeNull();
    expect(savedAtlasLessonUrl(draft?.description)).toBeNull();
    expect(savedAtlasLessonUrl(`From Learning Platform\nOpen lesson: ${lessonUrl}`)).toBeNull();
  });
});

describe("Atlas course identity and unsaved draft storage", () => {
  it("derives the course from shared and legacy lesson paths only", async () => {
    const { atlasCourseSlug, atlasCourseLabel } = await import("../../components/tasks/savedLessonLink");
    expect(atlasCourseSlug("https://lp.arudchayan.com/learn/analysis-2/12-5/")).toBe("analysis-2");
    expect(atlasCourseSlug("https://lp.arudchayan.com/random-processes-lab/index.html")).toBe("random-processes-lab");
    expect(atlasCourseSlug("https://evil.example/learn/analysis-2/12-5/")).toBeNull();
    expect(atlasCourseSlug(null)).toBeNull();
    expect(atlasCourseLabel("analysis-2")).toBe("Analysis 2");
  });

  it("restores a workspace draft, revalidates its link and forgets it once cleared", async () => {
    const { saveLearningDraft, loadLearningDraft, clearLearningDraft } = await import("../../components/tasks/learningHandoff");
    const lessonUrl = "https://lp.arudchayan.com/learn/analysis-2/12-5/";
    saveLearningDraft("u1", { title: "T", description: "d", lessonUrl });
    expect(loadLearningDraft("u1")).toEqual({ title: "T", description: "d", lessonUrl });
    expect(loadLearningDraft("u2")).toBeNull();
    localStorage.setItem("rq_learning_handoff_draft_u3", JSON.stringify({ title: "T", description: "", lessonUrl: "https://evil.example/x" }));
    expect(loadLearningDraft("u3")?.lessonUrl).toBeNull();
    clearLearningDraft("u1");
    expect(loadLearningDraft("u1")).toBeNull();
  });
});
