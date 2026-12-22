import { common } from "lowlight";
import { describe, expect, it } from "vitest";
import { highlightLanguages } from "../../utils/highlightLanguages";

describe("highlightLanguages", () => {
  it("is exactly lowlight's common set, only reordered for compression", () => {
    expect(Object.keys(highlightLanguages)).toEqual(Object.keys(common));
    for (const [name, grammar] of Object.entries(common)) {
      expect(highlightLanguages[name as keyof typeof highlightLanguages]).toBe(grammar);
    }
  });
});
