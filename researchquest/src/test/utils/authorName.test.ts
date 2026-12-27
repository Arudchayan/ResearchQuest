import { describe, expect, it } from "vitest";
import { displayAuthor, displayAuthors, parseAuthorName, storedAuthorName, surname, shortAuthors } from "../../utils/authorName";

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
    ["村上, 春樹", "村上", "春樹", ""],
    // Imports before "Family, Given" was kept stored East Asian names given name first.
    ["春樹 村上", "村上", "春樹", ""],
    ["강 한", "한", "강", ""],
    ["Seán Ó Briain", "Ó Briain", "Seán", ""],
    ["Nuala Ní Dhomhnaill", "Ní Dhomhnaill", "Nuala", ""],
    ["Muiris Mac Conghail", "Mac Conghail", "Muiris", ""],
    ["Augustus De Morgan", "De Morgan", "Augustus", ""],
    ["Cuong Van Pham", "Pham", "Cuong Van", ""],
    ["Johnson Jr, Sammy", "Johnson", "Sammy", "Jr"],
    ["Hector Bureau", "Bureau", "Hector", ""],
    ["Ann Marie Council", "Council", "Ann Marie", ""],
    ["Plato", "Plato", "", ""],
  ])("splits %s", (name, family, given, suffix) => {
    const parsed = parseAuthorName(name);
    expect([surname(parsed), parsed.given, parsed.suffix, parsed.literal]).toEqual([family, given, suffix, false]);
  });

  it.each([
    "{Synthetic Genome Project}", "ATLAS Collaboration", "United Nations", "World Health Organization",
    "Barnes & Noble, Inc.", "Royal College of Physicians", "Medical Research Council", "Bureau of Statistics", "Ministry of Health,", "National Academies of Sciences, Engineering, and Medicine",
  ])("keeps the organization %s whole", (name) => {
    expect(parseAuthorName(name)).toMatchObject({ given: "", literal: true });
  });

  it("reads back in byline order without braces", () => {
    expect(displayAuthor("García Márquez, Gabriel")).toBe("Gabriel García Márquez");
    expect(displayAuthor("{Synthetic Genome Project}")).toBe("Synthetic Genome Project");
    expect(displayAuthor("King, Jr., Martin")).toBe("Martin King, Jr.");
    expect(displayAuthor("村上, 春樹")).toBe("村上春樹");
    // Without a comma it could be either order.
    expect(displayAuthor("春樹 村上")).toBe("春樹 村上");
    expect(displayAuthors(["Ada Fixture", "others"])).toBe("Ada Fixture, et al.");
  });

  it("stores every structured name in a spelling that reads back the same", () => {
    const words = ["Ada", "van", "Van", "De", "Ó", "bell", "Mac", "春樹", "Council", "ibn", "J."];
    for (const a of words) for (const b of words) for (const c of words) {
      for (const [given, family] of [[a, `${b} ${c}`], [`${a} ${b}`, c], [a, b]] as const) {
        const read = parseAuthorName(storedAuthorName({ given, family }));
        expect({ given, family, read: [read.given, surname(read)] }).toEqual({ given, family, read: [given, family] });
      }
    }
  });
});

describe("a long author list", () => {
  const people = (count: number) => Array.from({ length: count }, (_, i) => `Given Name${i + 1}`);

  it("names the first three and counts the rest", () => {
    expect(shortAuthors(people(60))).toBe("Given Name1, Given Name2, Given Name3 and 57 more");
    expect(shortAuthors(people(5))).toBe("Given Name1, Given Name2, Given Name3 and 2 more");
  });

  it("shows a short one whole, and never counts what the source left out", () => {
    expect(shortAuthors(people(4))).toBe("Given Name1, Given Name2, Given Name3, Given Name4");
    expect(shortAuthors([...people(2), "others"])).toBe("Given Name1, Given Name2, et al.");
    expect(shortAuthors([...people(9), "others"])).toBe("Given Name1, Given Name2, Given Name3, et al.");
  });
});
