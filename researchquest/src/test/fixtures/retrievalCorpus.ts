/**
 * Fixed, offline relevance corpus for the deep-research retrieval path (#976).
 *
 * Every record below is original synthetic text written for this repository
 * (no real papers, no third-party abstracts). Source ids are stable: the
 * evaluator reports them when a query regresses. Do not edit the records
 * casually; changing the corpus changes what the five queries mean.
 */

export interface CorpusDoc {
  id: string;
  title: string;
  abstract: string;
  year: number;
  citationCount: number | null;
  fieldsOfStudy: string[];
}

export interface RelevanceCase {
  query: string;
  /** The one query term whose loss must visibly hurt this query. */
  distinctiveTerm: string;
  /** Why these records are the reasonable top results. */
  rationale: string;
  /** Expected relevant records and the worst rank (1-based) each may take. */
  expected: Array<{ id: string; maxRank: number }>;
}

const doc = (
  id: string,
  title: string,
  abstract: string,
  year: number,
  fieldsOfStudy: string[],
  citationCount: number | null = null,
): CorpusDoc => ({ id, title, abstract, year, citationCount, fieldsOfStudy });

export const RELEVANCE_CORPUS: CorpusDoc[] = [
  // Reef heat stress
  doc("rq-c01", "Thermal bleaching thresholds in shallow reef corals",
    "Weekly temperature logs show that reef corals bleaching begins after sustained heat above a local threshold, and that recovery depends on how quickly the water cools.",
    2021, ["Marine Biology"], 41),
  doc("rq-c02", "Recovery after bleaching: a three-season reef survey",
    "We follow bleaching recovery across three seasons and find that symbiont return is faster on reefs with strong tidal mixing.",
    2023, ["Marine Biology"], null),
  doc("rq-c03", "Reef fish assemblages along a thermal gradient",
    "Reef fish counts along a thermal gradient show reef structure matters more than reef temperature for most reef species.",
    2020, ["Marine Biology", "Ecology"], 12),
  doc("rq-c04", "Coral core records of growth rates",
    "Coral cores give a record of reef growth; growth slows in cooler decades and speeds up in warmer ones.",
    2019, ["Marine Biology"], 27),
  // Compressing updates in federated training
  doc("rq-f01", "Gradient sparsification for communication-efficient federated learning",
    "Clients send only the largest gradient entries and keep the remainder as error feedback, cutting traffic by an order of magnitude through sparsification.",
    2022, ["Computer Science"], 63),
  doc("rq-f02", "Quantised updates under client drift in federated learning",
    "Quantised federated updates reduce communication but increase client drift; we propose a correction term for learning on skewed client data.",
    2023, ["Computer Science"], 18),
  doc("rq-f03", "Communication networks for distributed learning clusters",
    "A study of communication topology for learning in distributed clusters: communication latency models, communication compression of activations, and learning rate schedules.",
    2018, ["Computer Science"], 90),
  doc("rq-f04", "Privacy budgets in federated learning deployments",
    "Federated learning deployments need privacy budgets; federated communication rounds consume budget, and federated learning quality degrades as the budget shrinks.",
    2021, ["Computer Science"], null),
  // Coastal carbon
  doc("rq-m01", "Mangrove sediment carbon stocks across tidal zones",
    "Mangrove sediment holds most of the ecosystem carbon; cores from three tidal zones show sediment carbon stocks rising toward the landward edge.",
    2020, ["Environmental Science"], 55),
  doc("rq-m02", "Mangrove restoration and long-term carbon sequestration",
    "Replanted mangrove stands begin carbon sequestration within a decade, with sediment accumulation accounting for the long-term gain.",
    2022, ["Environmental Science"], 20),
  doc("rq-m03", "Carbon sequestration in temperate forest soils",
    "Temperate forest soils store carbon; carbon sequestration varies with litter chemistry and with how forest soil moisture changes by season.",
    2017, ["Environmental Science"], 71),
  doc("rq-m04", "River sediment loads and delta carbon burial",
    "River sediment loads feed delta carbon burial; sediment grain size controls how much carbon is preserved in delta sediment.",
    2019, ["Geology"], 8),
  // Sleep and cognition
  doc("rq-s01", "Sleep deprivation and memory updating in teens",
    "After one night of sleep deprivation, adolescents lose accuracy on working memory tasks, with the largest drop on tasks that need updating.",
    2021, ["Psychology"], 34),
  doc("rq-s02", "Weekday sleep restriction in teenagers and attention",
    "Teenagers restricted to six hours of sleep on weekdays show slower attention and more lapses than adolescents sleeping nine hours.",
    2020, ["Psychology"], 15),
  doc("rq-s03", "Working memory training in older adults",
    "Adaptive working memory training improves memory scores in older adults, and memory gains persist for several months after training.",
    2019, ["Psychology"], 47),
  doc("rq-s04", "Adolescents, screens and evening routines",
    "Survey data on adolescents show that evening screens delay bedtime; adolescents who keep fixed routines report less daytime fatigue.",
    2022, ["Psychology", "Medicine"], null),
  // Solar materials
  doc("rq-p01", "Humidity-driven degradation of perovskite solar cells",
    "Perovskite cells lose efficiency under humidity because moisture opens grain boundaries; encapsulation slows degradation of the perovskite layer.",
    2022, ["Materials Science"], 58),
  doc("rq-p02", "Encapsulating perovskite solar cell modules against humidity",
    "A glass-polymer encapsulation keeps perovskite modules above ninety percent of initial efficiency after a thousand hours of humidity, limiting degradation.",
    2023, ["Materials Science"], 9),
  doc("rq-p03", "Silicon solar cell degradation in desert installations",
    "Field data show silicon solar cell degradation in desert installations is driven by heat cycling and dust rather than humidity.",
    2018, ["Materials Science"], 66),
  doc("rq-p04", "Solar cell efficiency records and cell design trends",
    "A review of solar cell efficiency records and how cell design trends, from tandem layers to textured surfaces, moved the numbers.",
    2020, ["Materials Science"], 120),
  // Unrelated filler
  doc("rq-x01", "A history of urban tram networks",
    "Tram networks shaped how cities grew; this essay traces route changes in six mid-sized cities over a century.",
    2015, ["History"], 3),
  doc("rq-x02", "Bread fermentation timing and crumb structure",
    "Longer fermentation changes crumb structure in wheat bread; we compare four proofing schedules.",
    2016, ["Food Science"], null),
];

export const RELEVANCE_CASES: RelevanceCase[] = [
  {
    query: "coral reef thermal bleaching recovery",
    distinctiveTerm: "bleaching",
    rationale:
      "Both bleaching records answer the question; the reef fish and coral growth records only share generic reef and thermal vocabulary.",
    expected: [
      { id: "rq-c01", maxRank: 1 },
      { id: "rq-c02", maxRank: 2 },
    ],
  },
  {
    query: "federated learning communication compression sparsification",
    distinctiveTerm: "sparsification",
    rationale:
      "The sparsification record is the direct hit; cluster-networking and privacy records only share generic federated-learning and communication terms.",
    expected: [{ id: "rq-f01", maxRank: 1 }],
  },
  {
    query: "mangrove sediment carbon sequestration",
    distinctiveTerm: "mangrove",
    rationale:
      "Both mangrove records are about this ecosystem; forest-soil and river-delta records match only carbon and sediment.",
    expected: [
      { id: "rq-m01", maxRank: 1 },
      { id: "rq-m02", maxRank: 2 },
    ],
  },
  {
    query: "sleep deprivation working memory adolescents",
    distinctiveTerm: "deprivation",
    rationale:
      "The deprivation study is the direct hit; working-memory training and screen-habit records share only some terms.",
    expected: [{ id: "rq-s01", maxRank: 1 }],
  },
  {
    query: "perovskite solar cell humidity degradation",
    distinctiveTerm: "perovskite",
    rationale:
      "Both perovskite records are relevant; silicon and efficiency-record items only share generic solar-cell terms.",
    expected: [
      { id: "rq-p01", maxRank: 1 },
      { id: "rq-p02", maxRank: 2 },
    ],
  },
];

const tokenize = (text: string): string[] =>
  text.toLowerCase().match(/[a-z0-9]+/g) ?? [];

/**
 * Deterministic stand-in for the provider's ranking: term-frequency scoring
 * with inverse document frequency, title terms weighted triple. It exists so
 * the evaluator can notice when the request sent to the provider changes.
 */
export function rankCorpus(query: string, limit = 8): CorpusDoc[] {
  const docs = RELEVANCE_CORPUS.map((d) => ({
    d,
    title: tokenize(d.title),
    body: tokenize(d.abstract),
  }));
  const terms = [...new Set(tokenize(query))];
  const idf = (term: string) => {
    const df = docs.filter(
      (x) => x.title.includes(term) || x.body.includes(term),
    ).length;
    return Math.log(1 + docs.length / (1 + df));
  };
  const scored = docs.map((x) => {
    let score = 0;
    for (const term of terms) {
      const tf =
        3 * x.title.filter((t) => t === term).length +
        x.body.filter((t) => t === term).length;
      score += tf * idf(term);
    }
    return { d: x.d, score };
  });
  return scored
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.d.id.localeCompare(b.d.id))
    .slice(0, limit)
    .map((x) => x.d);
}
