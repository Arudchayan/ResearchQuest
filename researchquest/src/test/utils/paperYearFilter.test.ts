import { describe, it, expect } from "vitest";
import {
  EMPTY_YEAR_FILTER,
  matchesYearFilter,
  paperPublicationYear,
  yearFilterError,
  type PaperYearFilter,
} from "../../utils/paperYearFilter";

const dates = [undefined, "2017-12-31", "2018-01-01", "2020", "2022-12-31", "2023-01-01"];
const select = (filter: PaperYearFilter) =>
  dates.filter((publication_date) => matchesYearFilter({ publication_date }, filter));

describe("year filter", () => {
  it("reads the year from any stored date shape", () => {
    expect(paperPublicationYear({ publication_date: "2020-05-22" })).toBe(2020);
    expect(paperPublicationYear({ publication_date: "Oct 25, 2023" })).toBe(2023);
    expect(paperPublicationYear({ publication_date: undefined })).toBeNull();
  });

  it("shows everything when no filter is set", () => {
    expect(select(EMPTY_YEAR_FILTER)).toHaveLength(dates.length);
  });

  it("includes both ends of a 2018-2022 range and hides undated by default", () => {
    expect(select({ from: "2018", to: "2022", undated: "hide" })).toEqual([
      "2018-01-01",
      "2020",
      "2022-12-31",
    ]);
  });

  it("supports open-ended ranges", () => {
    expect(select({ from: "2022", to: "", undated: "hide" })).toEqual(["2022-12-31", "2023-01-01"]);
    expect(select({ from: "", to: "2017", undated: "hide" })).toEqual(["2017-12-31"]);
  });

  it("can include undated papers alongside the range or show only them", () => {
    expect(select({ from: "2018", to: "2022", undated: "include" })).toEqual([
      undefined,
      "2018-01-01",
      "2020",
      "2022-12-31",
    ]);
    expect(select({ from: "2018", to: "2022", undated: "only" })).toEqual([undefined]);
    expect(select({ from: "", to: "", undated: "only" })).toEqual([undefined]);
  });

  it("reports malformed or reversed ranges and matches nothing", () => {
    expect(yearFilterError({ from: "20x", to: "", undated: "hide" })).toMatch(/four-digit/);
    expect(yearFilterError({ from: "2022", to: "2018", undated: "hide" })).toMatch(/after the end/);
    expect(select({ from: "2022", to: "2018", undated: "hide" })).toEqual([]);
  });
});
