import { describe, expect, it } from "vitest";
import { displayAuthor, displayAuthors, parseAuthorName, storedAuthorName, surname } from "../../utils/authorName";

describe("author names", () => {
  it.each([
    ["Ludwig van Beethoven", "van Beethoven", "Ludwig", ""],
    ["Juan de la Cruz", "de la Cruz", "Juan", ""],
    ["Jane Q. Smith", "Smith", "Jane Q.", ""],
    ["King, Jr., Martin Luther", "King", "Martin Luther", "Jr."],
    ["King, Martin Luther, Jr.", "King", "Martin Luther", "Jr."],
    ["Robert Downey Jr.", "Downey", "Robert", "Jr."],
    ["Sammy Davis, Jr.", "Davis", "Sammy", "Jr."],
    ["Vincent Van Gogh", "Van Gogh", "Vincent", ""],
    ["Santiago Ramón y Cajal", "Ramón y Cajal", "Santiago", ""],
    ["Muḥammad ibn Mūsā al-Khwārizmī", "al-Khwārizmī", "Muḥammad ibn Mūsā", ""],
    ["d'Alembert, Jean le Rond", "d'Alembert", "Jean le Rond", ""],
    ["bell hooks", "hooks", "bell", ""],
    ["村上 春樹", "村上", "春樹", ""],
    ["Plato", "Plato", "", ""],
  ])("splits %s", (name, family, given, suffix) => {
    const parsed = parseAuthorName(name);
    expect([surname(parsed), parsed.given, parsed.suffix, parsed.literal]).toEqual([family, given, suffix, false]);
  });

  it.each([
    "{Synthetic Genome Project}", "ATLAS Collaboration", "United Nations", "World Health Organization",
    "Barnes & Noble, Inc.", "Ministry of Health,", "National Academies of Sciences, Engineering, and Medicine",
  ])("keeps the organization %s whole", (name) => {
    expect(parseAuthorName(name)).toMatchObject({ given: "", literal: true });
  });

  it("reads back in byline order without braces", () => {
    expect(displayAuthor("García Márquez, Gabriel")).toBe("Gabriel García Márquez");
    expect(displayAuthor("{Synthetic Genome Project}")).toBe("Synthetic Genome Project");
    expect(displayAuthor("King, Jr., Martin")).toBe("Martin King, Jr.");
    expect(displayAuthor("村上, 春樹")).toBe("村上春樹");
    expect(displayAuthors(["Ada Fixture", "others"])).toBe("Ada Fixture, et al.");
  });

  it("stores provider structure only where the plain form would lose it", () => {
    expect(storedAuthorName({ given: "Ada", family: "Fixture" })).toBe("Ada Fixture");
    expect(storedAuthorName({ given: "Vincent", family: "Van Gogh" })).toBe("Van Gogh, Vincent");
    expect(storedAuthorName({ given: "Vincent", family: "van Gogh" })).toBe("Vincent van Gogh");
    expect(storedAuthorName({ name: "ATLAS Collaboration" })).toBe("{ATLAS Collaboration}");
    expect(storedAuthorName({ given: "Martin Luther", family: "King", suffix: "Jr." })).toBe("Martin Luther King, Jr.");
    expect(storedAuthorName({ family: "Plato" })).toBe("Plato");
    expect(storedAuthorName({})).toBe("");
  });
});
