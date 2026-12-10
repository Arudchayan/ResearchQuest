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
