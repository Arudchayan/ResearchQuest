import { describe, expect, it } from "vitest";
// @ts-expect-error -- plain script without type declarations
import { judge } from "../../../scripts/check-ratchets.mjs";

const baseline = { strictErrors: 10, lintWarnings: 5 };

describe("debt ratchets", () => {
  it("passes only when the counts match the record", () => {
    expect(judge({ strictErrors: 10, lintWarnings: 5 }, baseline, false).code).toBe(0);
    expect(judge({ strictErrors: 11, lintWarnings: 5 }, baseline, false).code).toBe(1);
    expect(judge({ strictErrors: 9, lintWarnings: 5 }, baseline, false).code).toBe(1);
  });

  it("lowers the record on update and never raises it", () => {
    const result = judge({ strictErrors: 9, lintWarnings: 8 }, baseline, true);
    expect(result.code).toBe(1);
    expect(result.next).toEqual({ strictErrors: 9, lintWarnings: 5 });
  });

  it("fails when a count has no record", () => {
    expect(judge({ strictErrors: 1 }, {}, false).code).toBe(1);
  });
});
