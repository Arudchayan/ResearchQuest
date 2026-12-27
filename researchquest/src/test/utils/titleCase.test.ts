import { describe, expect, it } from "vitest";
import { scannedText } from "../helpers/scannedText";
import { headline } from "../../utils/titleCase";

describe("headline case", () => {
  it.each([
    ["what is a name? that which we call a rose", "What Is a Name? That Which We Call a Rose"],
    ["the state-of-the-art: in and out", "The State-of-the-Art: In and Out"],
    ["learning in-group bias from the by-laws", "Learning In-Group Bias from the By-Laws"],
    ["mRNA and iPhone use in patients with pH 7.4", "mRNA and iPhone Use in Patients with pH 7.4"],
    ["the growth of E. coli in the U.S. economy", "The Growth of E. coli in the U.S. Economy"],
    ["Decay of μ⁺ and an n^{5/2} algorithm", "Decay of μ⁺ and an n^{5/2} Algorithm"],
    ["Schrödinger operators with random potentials", "Schrödinger Operators with Random Potentials"],
    ["the first and the last of", "The First and the Last Of"],
    ["Deep learning", "Deep Learning"],
    ["the x-ray structure of insulin", "The X-Ray Structure of Insulin"],
    ["effects of e-learning on the x axis", "Effects of E-Learning on the x Axis"],
  ])("prints %s with capitals", (title, printed) => {
    expect(headline(title)).toBe(printed);
  });

  it.each([
    "Zur Theorie der Gesellschaftsspiele",
    "Om sundhed og frihed for alle",
    "Utveckling, lärande, undervisning",
    "Da Roma a Milano in treno",
    "On ne badine pas avec l’amour",
    "Leven of dood in de stad",
    "Основные понятия теории вероятностей",
    "Homo sapiens",
    "L’e-learning nella scuola italiana",
    "Analisis penggunaan learning management system pada mahasiswa",
    "Penerapan machine learning untuk prediksi",
    "Zastosowanie deep learning w medycynie",
    "Random graphs",
  ])("leaves %s as it was saved", (title) => {
    expect(headline(title)).toBe(title);
  });

  it("takes time in proportion to the length of the title", () => {
    const scan = (n: number) => scannedText(() => headline("the by-end - of ".repeat(n)));
    expect(scan(2_000)).toBeLessThan(scan(1_000) * 2.5);
  });
});
