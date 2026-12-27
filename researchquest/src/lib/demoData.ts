/**
 * Demo workspace used when ResearchQuest runs in demo mode.
 *
 * Every table mirrors the production Supabase schema so the in-memory demo
 * client can serve the same hooks and views without a backend.
 */

export const DEMO_USER_ID = "demo-user-0001";
export const DEMO_USER_EMAIL = "demo@researchquest.app";
export const DEMO_USER_PASSWORD = "ResearchQuest!2026";
export const DEMO_USERNAME = "Ada Scholar";

/** First-run demo lands on this topic (three papers + empty note). */
export const DEMO_FIRST_RUN_TOPIC_ID = "topic-ai-agents";
export const DEMO_FIRST_RUN_NOTE_ID = "note-first-run";
export const DEMO_FIRST_RUN_PATH = `/topics/${DEMO_FIRST_RUN_TOPIC_ID}`;

export function isDemoFirstRunPath(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  return pathname === DEMO_FIRST_RUN_PATH;
}

/** Session flag: the user has left the chromeless first-run door for Today. */
export const DEMO_WORKSPACE_ENTERED_KEY = "rq_demo_workspace_entered";

export function hasEnteredDemoWorkspace(
  storage: Pick<Storage, "getItem"> | null = typeof sessionStorage !== "undefined"
    ? sessionStorage
    : null,
): boolean {
  if (!storage) return false;
  try {
    return storage.getItem(DEMO_WORKSPACE_ENTERED_KEY) === "1";
  } catch {
    return false;
  }
}

export function markDemoWorkspaceEntered(
  storage: Pick<Storage, "setItem"> | null = typeof sessionStorage !== "undefined"
    ? sessionStorage
    : null,
): void {
  if (!storage) return;
  try {
    storage.setItem(DEMO_WORKSPACE_ENTERED_KEY, "1");
  } catch {
    // Ignore quota / private-mode errors; navigation still proceeds.
  }
}

/**
 * Demo strangers hitting `/` land on the seeded topic — never Today —
 * until they choose Go to full workspace (or otherwise leave first-run).
 */
export function ensureDemoFirstRunPath(isDemo: boolean): boolean {
  if (!isDemo || typeof window === "undefined") return false;
  if (hasEnteredDemoWorkspace()) return false;
  const path = window.location.pathname;
  if (path !== "/" && path !== "") return false;
  window.history.replaceState(null, "", DEMO_FIRST_RUN_PATH);
  return true;
}

export type Row = Record<string, unknown>;
type TableMap = Record<string, Row[]>;

const DEMO_PROJECT_ID = "0d6c2f4a-6b1e-4f7d-8a3c-9e2b5d7f1a10";

function iso(daysAgo: number, hour = 9, minute = 0): string {
  const date = new Date();
  date.setDate(date.getDate() - daysAgo);
  date.setHours(hour, minute, 0, 0);
  if (daysAgo !== 0) return date.toISOString();
  // A seeded revision must never be in the future: the reader's edit would
  // then look older than the copy it replaced. Early in the day, today's times are
  // squeezed into the hours already passed, which keeps their order.
  const midnight = new Date().setHours(0, 0, 0, 0);
  const elapsed = Math.min(1, (Date.now() - midnight) / (date.setHours(13, 0, 0, 0) - midnight));
  date.setHours(hour, minute, 0, 0);
  return new Date(midnight + (date.getTime() - midnight) * elapsed).toISOString();
}

/** The local calendar day, so "due today" is today in every time zone. */
function dateOnly(daysAgo: number): string {
  const date = new Date();
  date.setDate(date.getDate() - daysAgo);
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

const dueIn = (days: number) => dateOnly(-days);

/**
 * Every demo paper is a real publication. Bibliographic details are checked
 * against `src/test/fixtures/demo-papers.json`; no abstract is seeded, because
 * a paraphrase must never sit where the authors' abstract belongs.
 */
interface SeedPaper {
  id: string;
  title: string;
  authors: string[];
  doi: string;
  publication_date: string;
  venue: string;
  work_type: string;
  status: "To Read" | "Reading" | "Read";
  topic_ids: string[];
  volume?: string;
  issue?: string;
  pages?: string;
  reading_position?: string;
  added: number;
  updated: number;
}

const SEED_PAPERS: SeedPaper[] = [
  {
    id: "paper-0001",
    title: "Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks",
    authors: [
      "Patrick Lewis", "Ethan Perez", "Aleksandra Piktus", "Fabio Petroni", "Vladimir Karpukhin", "Naman Goyal",
      "Heinrich Küttler", "Mike Lewis", "Wen-tau Yih", "Tim Rocktäschel", "Sebastian Riedel", "Douwe Kiela",
    ],
    doi: "10.48550/arXiv.2005.11401",
    publication_date: "2020-05-22",
    venue: "Advances in Neural Information Processing Systems 33 (NeurIPS 2020)",
    work_type: "proceedings-article",
    status: "Reading",
    topic_ids: ["topic-ai-agents"],
    reading_position: "40%",
    added: 21,
    updated: 0,
  },
  {
    id: "paper-0002",
    title: "Lost in the Middle: How Language Models Use Long Contexts",
    authors: [
      "Nelson F. Liu", "Kevin Lin", "John Hewitt", "Ashwin Paranjape", "Michele Bevilacqua", "Fabio Petroni",
      "Percy Liang",
    ],
    doi: "10.1162/tacl_a_00638",
    publication_date: "2024",
    venue: "Transactions of the Association for Computational Linguistics",
    volume: "12",
    pages: "157-173",
    work_type: "journal-article",
    status: "Read",
    topic_ids: ["topic-ai-agents", "topic-memory"],
    added: 18,
    updated: 1,
  },
  {
    id: "paper-0003",
    title: "Ten Simple Rules for Reproducible Computational Research",
    authors: ["Geir Kjetil Sandve", "Anton Nekrutenko", "James Taylor", "Eivind Hovig"],
    doi: "10.1371/journal.pcbi.1003285",
    publication_date: "2013-10-24",
    venue: "PLoS Computational Biology",
    volume: "9",
    issue: "10",
    pages: "e1003285",
    work_type: "journal-article",
    status: "Read",
    topic_ids: ["topic-repro"],
    added: 16,
    updated: 3,
  },
  {
    id: "paper-0004",
    title: "Attention Is All You Need",
    authors: [
      "Ashish Vaswani", "Noam Shazeer", "Niki Parmar", "Jakob Uszkoreit", "Llion Jones", "Aidan N. Gomez",
      "Łukasz Kaiser", "Illia Polosukhin",
    ],
    doi: "10.48550/arXiv.1706.03762",
    publication_date: "2017-06-12",
    venue: "Advances in Neural Information Processing Systems (NIPS 2017)",
    work_type: "proceedings-article",
    status: "Read",
    topic_ids: ["topic-ai-agents", "topic-memory"],
    added: 14,
    updated: 5,
  },
  {
    id: "paper-0005",
    title: "Guidelines for Human-AI Interaction",
    authors: [
      "Saleema Amershi", "Dan Weld", "Mihaela Vorvoreanu", "Adam Fourney", "Besmira Nushi", "Penny Collisson",
      "Jina Suh", "Shamsi Iqbal", "Paul Bennett", "Kori Inkpen", "Jaime Teevan", "Ruth Kikin-Gil", "Eric Horvitz",
    ],
    doi: "10.1145/3290605.3300233",
    publication_date: "2019-05",
    venue: "Proceedings of the 2019 CHI Conference on Human Factors in Computing Systems",
    work_type: "proceedings-article",
    status: "Read",
    topic_ids: ["topic-hci"],
    added: 12,
    updated: 4,
  },
  {
    id: "paper-0006",
    title: "Beyond authorship: attribution, contribution, collaboration, and credit",
    authors: ["Amy Brand", "Liz Allen", "Micah Altman", "Marjorie Hlava", "Jo Scott"],
    doi: "10.1087/20150211",
    publication_date: "2015-04",
    venue: "Learned Publishing",
    volume: "28",
    issue: "2",
    pages: "151-155",
    work_type: "journal-article",
    status: "To Read",
    topic_ids: ["topic-repro"],
    added: 9,
    updated: 9,
  },
  {
    id: "paper-0007",
    title: "ReAct: Synergizing Reasoning and Acting in Language Models",
    authors: [
      "Shunyu Yao", "Jeffrey Zhao", "Dian Yu", "Nan Du", "Izhak Shafran", "Karthik Narasimhan", "Yuan Cao",
    ],
    doi: "10.48550/arXiv.2210.03629",
    publication_date: "2023",
    venue: "International Conference on Learning Representations (ICLR 2023)",
    work_type: "proceedings-article",
    status: "Reading",
    topic_ids: ["topic-memory"],
    reading_position: "55%",
    added: 14,
    updated: 0,
  },
  {
    id: "paper-0008",
    title: "The PRISMA 2020 statement: an updated guideline for reporting systematic reviews",
    authors: [
      "Matthew J. Page", "Joanne E. McKenzie", "Patrick M. Bossuyt", "Isabelle Boutron", "Tammy C. Hoffmann",
      "Cynthia D. Mulrow", "Larissa Shamseer", "Jennifer M. Tetzlaff", "Elie A. Akl", "Sue E. Brennan",
      "Roger Chou", "Julie Glanville", "Jeremy M. Grimshaw", "Asbjørn Hróbjartsson", "Manoj M. Lalu",
      "Tianjing Li", "Elizabeth W. Loder", "Evan Mayo-Wilson", "Steve McDonald", "Luke A. McGuinness",
      "Lesley A. Stewart", "James Thomas", "Andrea C. Tricco", "Vivian A. Welch", "Penny Whiting", "David Moher",
    ],
    doi: "10.1136/bmj.n71",
    publication_date: "2021-03-29",
    venue: "BMJ",
    volume: "372",
    pages: "n71",
    work_type: "journal-article",
    status: "Read",
    topic_ids: ["topic-repro"],
    added: 15,
    updated: 2,
  },
  {
    id: "paper-0009",
    title: "Evaluating Verifiability in Generative Search Engines",
    authors: ["Nelson F. Liu", "Tianyi Zhang", "Percy Liang"],
    doi: "10.18653/v1/2023.findings-emnlp.467",
    publication_date: "2023-12",
    venue: "Findings of the Association for Computational Linguistics: EMNLP 2023",
    pages: "7001-7025",
    work_type: "proceedings-article",
    status: "Read",
    topic_ids: ["topic-hci"],
    added: 11,
    updated: 1,
  },
  {
    id: "paper-0010",
    title: "Enabling Large Language Models to Generate Text with Citations",
    authors: ["Tianyu Gao", "Howard Yen", "Jiatong Yu", "Danqi Chen"],
    doi: "10.18653/v1/2023.emnlp-main.398",
    publication_date: "2023-12",
    venue: "Proceedings of the 2023 Conference on Empirical Methods in Natural Language Processing",
    pages: "6465-6488",
    work_type: "proceedings-article",
    status: "Read",
    topic_ids: ["topic-hci"],
    added: 6,
    updated: 6,
  },
  {
    id: "paper-0011",
    title: "Fabrication and errors in the bibliographic citations generated by ChatGPT",
    authors: ["William H. Walters", "Esther Isabelle Wilder"],
    doi: "10.1038/s41598-023-41032-5",
    publication_date: "2023-09",
    venue: "Scientific Reports",
    volume: "13",
    pages: "14045",
    work_type: "journal-article",
    status: "Read",
    topic_ids: ["topic-repro"],
    added: 10,
    updated: 2,
  },
  {
    id: "paper-0012",
    title:
      "To Trust or to Think: Cognitive Forcing Functions Can Reduce Overreliance on AI in AI-assisted Decision-making",
    authors: ["Zana Buçinca", "Maja Barbara Malaya", "Krzysztof Z. Gajos"],
    doi: "10.1145/3449287",
    publication_date: "2021-04",
    venue: "Proceedings of the ACM on Human-Computer Interaction",
    volume: "5",
    issue: "CSCW1",
    pages: "188",
    work_type: "journal-article",
    status: "Read",
    topic_ids: ["topic-hci"],
    added: 12,
    updated: 1,
  },
  {
    id: "paper-0013",
    title: "Retrieval Augmentation Reduces Hallucination in Conversation",
    authors: ["Kurt Shuster", "Spencer Poff", "Moya Chen", "Douwe Kiela", "Jason Weston"],
    doi: "10.18653/v1/2021.findings-emnlp.320",
    publication_date: "2021-11",
    venue: "Findings of the Association for Computational Linguistics: EMNLP 2021",
    pages: "3784-3803",
    work_type: "proceedings-article",
    status: "Read",
    topic_ids: ["topic-memory"],
    added: 4,
    updated: 4,
  },
  {
    id: "paper-0014",
    title: "Leveraging Passage Retrieval with Generative Models for Open Domain Question Answering",
    authors: ["Gautier Izacard", "Edouard Grave"],
    doi: "10.18653/v1/2021.eacl-main.74",
    publication_date: "2021-04",
    venue: "Proceedings of the 16th Conference of the European Chapter of the Association for Computational Linguistics: Main Volume",
    pages: "874-880",
    work_type: "proceedings-article",
    status: "Read",
    topic_ids: ["topic-ai-agents"],
    added: 15,
    updated: 5,
  },
];

function paperRow({ added, updated, ...paper }: SeedPaper): Row {
  const arxivId = /^10\.48550\/arXiv\.(.+)$/.exec(paper.doi)?.[1];
  return {
    ...paper,
    user_id: DEMO_USER_ID,
    source_url: arxivId ? `https://arxiv.org/abs/${arxivId}` : `https://doi.org/${paper.doi}`,
    created_at: iso(added, 11),
    updated_at: iso(updated, 10, 15),
  };
}

export function buildDemoTables(): TableMap {
  const topics: Row[] = [
    {
      id: "topic-ai-agents",
      user_id: DEMO_USER_ID,
      name: "AI Agents for Research",
      description:
        "When can I rely on an assistant's account of the literature? Retrieval, tool use and what grounding does not fix.",
      created_at: iso(42),
      updated_at: iso(1, 11, 5),
    },
    {
      id: "topic-memory",
      user_id: DEMO_USER_ID,
      name: "Memory & Attention",
      description:
        "What a language model actually uses from a long input, and whether the order of my sources changes the answer.",
      created_at: iso(38),
      updated_at: iso(2, 14, 22),
    },
    {
      id: "topic-repro",
      user_id: DEMO_USER_ID,
      name: "Reproducible Science",
      description:
        "What a literature review has to record so that someone else can check it: searches, screening and references.",
      created_at: iso(30),
      updated_at: iso(3, 10, 40),
    },
    {
      id: "topic-hci",
      user_id: DEMO_USER_ID,
      name: "Human-Computer Interaction",
      description:
        "How people check, or fail to check, what an assistant tells them, and which interface choices change that.",
      created_at: iso(25),
      updated_at: iso(4, 9, 15),
    },
  ];

  const papers = SEED_PAPERS.map(paperRow);

  const note = (
    id: string,
    title: string,
    tags: string[],
    links: string[],
    created: number,
    updated: number,
    lines: string[],
  ): Row => ({
    id,
    user_id: DEMO_USER_ID,
    title,
    markdown_body: lines.join("\n"),
    tags,
    linked_entity_ids: links,
    created_at: iso(created, 10),
    updated_at: iso(updated, 8, 10),
  });

  const notes: Row[] = [
    {
      id: DEMO_FIRST_RUN_NOTE_ID,
      user_id: DEMO_USER_ID,
      title: "",
      markdown_body: "",
      tags: [],
      linked_entity_ids: [DEMO_FIRST_RUN_TOPIC_ID],
      created_at: iso(0, 7, 0),
      updated_at: iso(0, 7, 0),
    },
    note("note-0001", "RAG design notes", ["retrieval", "grounding"], ["paper-0001", "idea-0001"], 20, 0, [
      "Lewis et al. (2020).",
      "",
      "- Parametric memory is a pre-trained seq2seq model; non-parametric memory is a dense index of Wikipedia searched by a neural retriever.",
      "- Retriever and generator are fine-tuned jointly. The index can be replaced without retraining the generator.",
      "- Two variants: RAG-Sequence uses the same passages for the whole output; RAG-Token can use different ones per token.",
      "",
      "My question: retrieval changes what the model can see. It does not show that a given sentence came from a retrieved passage.",
    ]),
    note("note-0002", "Protocol: checking a cited claim", ["method", "verification"], ["idea-0002"], 17, 1, [
      "For every sentence I plan to reuse from an assistant:",
      "",
      "1. Does the cited work exist, with these authors, year and venue?",
      "2. Is the statement in the full text? Record the page or section.",
      "3. Does the passage support it, only partly, or say something else?",
      "4. If I cannot find it, drop the sentence. Do not hunt for a different source to fit it.",
    ]),
    note("note-0003", "Preregistration checklist", ["preregistration", "methods"], ["paper-0003", "topic-repro"], 15, 3, [
      "For the verification experiment:",
      "",
      "- [x] One primary outcome: share of planted citation errors that participants catch",
      "- [ ] Exclusion rules fixed before data collection",
      "- [ ] Analysis script under version control, run on simulated data first",
      "- [ ] Registration filed",
      "- [ ] Confirmatory and exploratory results reported separately",
    ]),
    note("note-0004", "Attention mechanisms literature map", ["attention", "long-context"],
      ["paper-0004", "paper-0002", "paper-0014", "paper-0007", "idea-0003"], 13, 4, [
        "- Vaswani et al. (2017): self-attention replaces recurrence, so any position can attend to any other.",
        "- Liu et al. (2024): having access is not using it. Performance drops when the relevant passage sits in the middle of a long input.",
        "- Izacard and Grave (2021): answers got more accurate as the generator read more retrieved passages.",
        "- Liu et al. (2024): from 20 to 50 documents added only about 1.5% for GPT-3.5-Turbo and 1% for Claude-1.3.",
        "- Yao et al. (2023): an agent can fetch evidence step by step instead of loading everything at once.",
        "",
        "Gap: none of these tells me how to order 30 abstracts for a synthesis prompt.",
      ]),
    note("note-0005", "Experiment sketch: verification before trust", ["experiment", "hci"],
      ["idea-0004", "paper-0012", "paper-0005"], 11, 2, [
        "Question: if people must record their own judgement before seeing the assistant's summary, do they catch more citation errors?",
        "",
        "- Between subjects: summary shown first, or own judgement first.",
        "- Materials: literature summaries with planted citation errors.",
        "- Measures: errors caught, time on task, rated usefulness.",
        "- Risk, from Buçinca et al.: the condition that helps most may be the one people like least.",
      ]),
    note("note-0006", "Weekly reflection", ["reflection"], [], 1, 1, [
      "## Done",
      "- Finished the verifiability audit and the fabricated-references study.",
      "- Wrote the protocol for checking a cited claim.",
      "",
      "## Stuck",
      "- The preregistration still lacks exclusion rules.",
      "- I keep collecting papers faster than I write up what they show.",
    ]),
    note("note-0007", "Reading notes: verifiability of generative search", ["evaluation", "citations"],
      ["paper-0009", "idea-0002"], 6, 1, [
        "Liu, Zhang and Liang (2023) audit four generative search engines by hand.",
        "",
        "- Two separate questions: is every statement cited, and does each citation support its sentence?",
        "- Responses read as fluent and informative, yet only about half of generated sentences are fully supported by their citations, and about three in four citations support their sentence.",
        "",
        "Take the two measures into my own protocol. These are 2023 systems, so the rates will have moved.",
      ]),
    note("note-0008", "Reading notes: fabricated references", ["evaluation", "citations"], ["paper-0011"], 5, 2, [
      "Walters and Wilder (2023): ChatGPT wrote short literature reviews on 42 topics, and every reference was checked.",
      "",
      "- Fabricated: 55% of GPT-3.5 citations, 18% of GPT-4 citations.",
      "- Among the real ones, 43% (GPT-3.5) and 24% (GPT-4) had substantive errors.",
      "",
      "Limit: chat without retrieval. Do not carry these rates over to retrieval-backed tools.",
    ]),
    note("note-0009", "Methods for reproducibility", ["reproducibility", "methods"],
      ["paper-0003", "paper-0008"], 8, 8, [
        "- Keep a record of how every result was produced (Sandve et al., rule 1).",
        "- Put all custom scripts under version control (rule 4).",
        "- Report the full search strategy for each database (PRISMA 2020, item 7).",
        "- Say how many reviewers screened each record and whether they worked independently (item 8).",
      ]),
  ];

  const idea = (
    id: string,
    created: number,
    updated: number,
    fields: Row & { title: string; stage: string },
  ): Row => ({
    id,
    user_id: DEMO_USER_ID,
    created_at: iso(created, 13),
    updated_at: iso(updated, 12),
    ...fields,
  });

  const reached = (from: string, to: string, daysAgo: number, reason: string) =>
    ({ from, to, at: iso(daysAgo, 16), reason });

  const ideas: Row[] = [
    idea("idea-0001", 26, 1, {
      title: "Retrieval makes a model invent less",
      description:
        "One comparison so far, in knowledge-grounded dialogue. Unsupported sentences remain, so none is safe to reuse unchecked.",
      stage: "Developing",
      linked_note_ids: ["note-0001"],
      linked_paper_ids: ["paper-0013", "paper-0009"],
      evidence_annotations: {
        "paper-0013": {
          stance: "supports",
          rationale: "Human judges found less hallucination in dialogue once retrieval was added.",
        },
        "paper-0009": {
          stance: "supports",
          rationale: "Second half only: engines that search still produce unsupported sentences. It compares nothing with and without retrieval.",
        },
      },
      success_criteria: "Independent comparisons in at least two tasks show fewer invented statements with retrieval than without.",
      falsification_criteria: "A controlled comparison with and without retrieval finds no fewer invented statements.",
      stage_history: [
        reached("Seed", "Developing", 3, "One comparison, in dialogue, found less hallucination with retrieval."),
      ],
      next_review_date: dueIn(14),
    }),
    idea("idea-0002", 22, 1, {
      title: "A citation in an AI answer is not evidence that the source says it",
      description:
        "Existence of the reference and support for the sentence are separate checks. A tool that shows only a source label has done neither.",
      stage: "Developing",
      linked_note_ids: ["note-0002"],
      linked_paper_ids: ["paper-0009", "paper-0010", "paper-0011"],
      evidence_annotations: {
        "paper-0009": {
          stance: "supports",
          rationale: "About a quarter of citations did not support the sentence they followed.",
        },
        "paper-0010": {
          stance: "supports",
          rationale: "Even the best models tested often gave incomplete citation support.",
        },
        "paper-0011": {
          stance: "supports",
          rationale: "Without retrieval, many references did not exist at all.",
        },
      },
      success_criteria: "My own audit of 50 cited sentences finds some real sources that do not support them.",
      falsification_criteria: "In that audit every real cited source fully supports its sentence.",
      stage_history: [reached("Seed", "Developing", 5, "Two evaluations measure the gap directly.")],
      next_review_date: dueIn(7),
    }),
    idea("idea-0003", 12, 0, {
      title: "Retrieving more passages makes an answer more accurate",
      description:
        "Decides whether I should paste more abstracts into a synthesis prompt, or fewer and better ones.",
      stage: "Developing",
      linked_note_ids: ["note-0004"],
      linked_paper_ids: ["paper-0014", "paper-0002"],
      evidence_annotations: {
        "paper-0014": {
          stance: "supports",
          rationale: "A generator reading the retrieved passages together answered more accurately as their number grew.",
        },
        "paper-0002": {
          stance: "challenges",
          rationale: "Going from 20 to 50 documents added only about 1.5% for GPT-3.5-Turbo and 1% for Claude-1.3, and a relevant document in the middle hurt accuracy.",
        },
      },
      success_criteria: "On a fixed question set, going from 5 to 20 to 50 passages raises accuracy at each step by more than run-to-run variation.",
      falsification_criteria: "Either step adds no more than run-to-run variation, or lowers accuracy.",
      stage_history: [reached("Seed", "Developing", 6, "One study supports it and another limits it.")],
      next_review_date: dueIn(10),
    }),
    idea("idea-0004", 32, 1, {
      title: "Judging first, before seeing the AI's answer, may reduce overreliance",
      description:
        "Cognitive forcing designs, taken together, reduced overreliance in a decision task. Whether judging first does so alone, or for literature checking, is untested.",
      stage: "Developing",
      linked_note_ids: ["note-0005"],
      linked_paper_ids: ["paper-0012", "paper-0005"],
      evidence_annotations: {
        "paper-0012": {
          stance: "supports",
          rationale: "Three forcing designs, pooled, reduced overreliance compared with simple explanations, though not to zero.",
        },
      },
      success_criteria: "Participants in the judgement-first condition catch more planted errors.",
      falsification_criteria: "No difference in errors caught, or people skip the judgement step.",
      stage_history: [
        reached("Seed", "Developing", 6, "A related result exists, in a decision task. My experiment has not run."),
      ],
      next_review_date: dueIn(3),
    }),
    idea("idea-0005", 28, 3, {
      title: "A literature review is reproducible only if the screening decisions are recorded",
      description: "A final reference list cannot show what was found and left out, or why.",
      stage: "Developing",
      linked_note_ids: ["note-0003", "note-0009"],
      linked_paper_ids: ["paper-0008", "paper-0003"],
      evidence_annotations: {
        "paper-0008": {
          stance: "supports",
          rationale: "Asks authors to report the search strategy, selection process and flow of records.",
        },
        "paper-0003": {
          stance: "supports",
          rationale: "The same principle for computation: keep track of how each result was produced.",
        },
      },
      success_criteria: "A colleague can rebuild my included set from the log alone.",
      falsification_criteria: "The included set is rebuilt without any screening record.",
      stage_history: [reached("Seed", "Developing", 12, "PRISMA gives a concrete list of what to record.")],
      next_review_date: dueIn(21),
    }),
    idea("idea-0006", 10, 4, {
      title: "Visible lookup steps make an assistant easier to audit",
      description: "A trace of searches and observations gives a reader something specific to check.",
      stage: "Seed",
      linked_note_ids: [],
      linked_paper_ids: ["paper-0007"],
      evidence_annotations: {
        "paper-0007": {
          stance: "supports",
          rationale: "Reasoning steps and actions are written out and can be read back.",
        },
      },
    }),
  ];

  const task = (
    id: string,
    title: string,
    description: string,
    priority: "high" | "medium" | "low",
    due: number,
    category: string,
    completed: boolean,
    created: number,
  ): Row => ({
    id,
    user_id: DEMO_USER_ID,
    title,
    description,
    priority,
    due_date: dueIn(due),
    completed,
    category,
    created_at: iso(created, 9),
    updated_at: iso(Math.min(created, completed ? 2 : 1), 9),
  });

  // Exactly one open task is overdue.
  const tasks: Row[] = [
    task("task-0001", "Read RAG paper and capture three takeaways",
      "Finish the experiments and note what the method does not claim.", "high", 0, "Reading", false, 20),
    task("task-0002", "Pre-register the verification experiment",
      "Add exclusion rules, then file the registration.", "high", 6, "Research", false, 12),
    task("task-0003", "Summarize attention mechanisms cluster",
      "Turn the literature map into two paragraphs with page references.", "medium", 3, "Synthesis", false, 15),
    task("task-0004", "Verify ten cited sentences by hand",
      "Use the protocol note on one assistant-written summary.", "medium", -1, "Research", false, 8),
    task("task-0005", "Extract screening items from PRISMA 2020",
      "List what my own review log must record.", "medium", -4, "Reading", true, 10),
    task("task-0006", "Draft hypothesis list for HCI study",
      "Three falsifiable hypotheses with measures and analyses.", "medium", 5, "Research", false, 7),
    task("task-0007", "Read CRediT taxonomy paper",
      "Map the contributor roles to the review's authors.", "low", 4, "Reading", false, 9),
  ];

  const lead = (
    id: string,
    daysAgo: number,
    title: string,
    doi: string,
    published: string,
    authors: string[],
    why: string,
  ): Row => ({
    id,
    user_id: DEMO_USER_ID,
    source_id: null,
    type: "paper",
    title,
    summary: null,
    url: `https://doi.org/${doi}`,
    payload: { doi, authors },
    status: "new",
    triage_note: why,
    published_at: `${published}T00:00:00.000Z`,
    created_at: iso(daysAgo, 8),
    updated_at: iso(daysAgo, 8),
  });

  // Sample leads saved by hand: real papers that are not yet in the library.
  const feedItems: Row[] = [
    lead("feed-0001", 0, "Correctness is not Faithfulness in RAG Attributions", "10.48550/arXiv.2412.18004",
      "2024-12-23", ["Jonas Wallat", "Maria Heuss", "Maarten de Rijke", "Avishek Anand"],
      "A citation can support a sentence the model did not take from it. Test against my protocol."),
    lead("feed-0002", 2,
      "Self-RAG: Learning to Retrieve, Generate, and Critique through Self-Reflection",
      "10.48550/arXiv.2310.11511", "2023-10-17",
      ["Akari Asai", "Zeqiu Wu", "Yizhong Wang", "Avirup Sil", "Hannaneh Hajishirzi"],
      "A model that judges its own support. Compare with checking by hand."),
    lead("feed-0003", 3, "Toolformer: Language Models Can Teach Themselves to Use Tools",
      "10.48550/arXiv.2302.04761", "2023-02-09",
      ["Timo Schick", "Jane Dwivedi-Yu", "Roberto Dessì", "Roberta Raileanu", "Maria Lomeli", "Luke Zettlemoyer",
        "Nicola Cancedda", "Thomas Scialom"],
      "Background for the tool-use side of the agents topic."),
  ];
  const feedSources: Row[] = [];

  const focusSessions: Row[] = [
    {
      id: "focus-0001",
      user_id: DEMO_USER_ID,
      target_type: "paper",
      target_id: "paper-0001",
      duration_seconds: 1500,
      completed_at: iso(0, 8, 0),
      created_at: iso(0, 8, 0),
      updated_at: iso(0, 8, 0),
    },
    {
      id: "focus-0002",
      user_id: DEMO_USER_ID,
      target_type: "note",
      target_id: "note-0004",
      duration_seconds: 2700,
      completed_at: iso(0, 11, 0),
      created_at: iso(0, 11, 0),
      updated_at: iso(0, 11, 0),
    },
    {
      id: "focus-0003",
      user_id: DEMO_USER_ID,
      target_type: "paper",
      target_id: "paper-0002",
      duration_seconds: 900,
      completed_at: iso(1, 9, 0),
      created_at: iso(1, 9, 0),
      updated_at: iso(1, 9, 0),
    },
    {
      id: "focus-0004",
      user_id: DEMO_USER_ID,
      duration_seconds: 2400,
      completed_at: iso(2, 10, 0),
      created_at: iso(2, 10, 0),
      updated_at: iso(2, 10, 0),
    },
  ];

  const STREAK_DAYS = 7;
  const dailyLogs: Row[] = Array.from({ length: STREAK_DAYS }, (_, index) => ({
    id: `daily-${String(index).padStart(2, "0")}`,
    user_id: DEMO_USER_ID,
    date: dateOnly(index),
    summary: index === 0 ? "Read and annotated two evaluation papers." : undefined,
    xp_earned: [45, 20, 35, 55, 15, 30, 25][index],
    streak_count: STREAK_DAYS - index,
    created_at: iso(index, 8),
  }));

  const userProfile: Row = {
    id: DEMO_USER_ID,
    username: DEMO_USERNAME,
    total_xp: 640,
    current_level: 2,
    current_streak: STREAK_DAYS,
    longest_streak: STREAK_DAYS,
    last_activity_date: dateOnly(0),
    streak_freeze_tokens: 2,
    active_boost: null,
    rest_days: 1,
    auto_create_reading_tasks: true,
    theme_preference: "light",
    notes_count: notes.length,
    papers_count: papers.length,
    tasks_completed_count: tasks.filter((row) => row["completed"]).length,
    papers_with_insights_count: SEED_PAPERS.filter((paper) =>
      notes.some((row) => (row["linked_entity_ids"] as string[]).includes(paper.id)),
    ).length,
    created_at: iso(120),
    updated_at: iso(0, 8, 24),
  };

  const achievements: Row[] = [
    {
      id: "ach-0001",
      user_id: DEMO_USER_ID,
      achievement_type: "first_paper",
      title: "First Paper",
      description: "Added your first research paper",
      xp_awarded: 50,
      earned_at: iso(21, 10, 0),
    },
    {
      id: "ach-0002",
      user_id: DEMO_USER_ID,
      achievement_type: "research_streak_7",
      title: "Research Streak",
      description: "7 days consecutive research activity",
      xp_awarded: 100,
      earned_at: iso(0, 10, 0),
    },
  ];

  const topicQuests: Row[] = [
    {
      id: "quest-0001",
      user_id: DEMO_USER_ID,
      topic_id: "topic-ai-agents",
      objective: "Review and enrich \"AI Agents for Research\"",
      target_count: 3,
      progress_count: 1,
      due_date: dueIn(3),
      status: "active",
      created_at: iso(1, 10, 0),
      updated_at: iso(0, 9, 0),
    },
    {
      id: "quest-0002",
      user_id: DEMO_USER_ID,
      topic_id: "topic-repro",
      objective: "Review and enrich \"Reproducible Science\"",
      target_count: 2,
      progress_count: 2,
      due_date: dateOnly(3),
      status: "completed",
      created_at: iso(10, 10, 0),
      updated_at: iso(3, 9, 0),
    },
  ];

  const topicLinks = (table: string, pairs: Array<[string, string]>): Row[] =>
    pairs.map(([topicId, entityId], index) => {
      const column =
        table === "topic_notes"
          ? "note_id"
          : table === "topic_papers"
            ? "paper_id"
            : "idea_id";
      return {
        id: `${table}-${String(index + 1).padStart(3, "0")}`,
        user_id: DEMO_USER_ID,
        topic_id: topicId,
        [column]: entityId,
        created_at: iso(6, 10, 0),
      };
    });

  const topicNotes = topicLinks("topic_notes", [
    [DEMO_FIRST_RUN_TOPIC_ID, DEMO_FIRST_RUN_NOTE_ID],
    [DEMO_FIRST_RUN_TOPIC_ID, "note-0001"],
    [DEMO_FIRST_RUN_TOPIC_ID, "note-0002"],
    [DEMO_FIRST_RUN_TOPIC_ID, "note-0004"],
    ["topic-memory", "note-0004"],
    ["topic-hci", "note-0005"],
    ["topic-hci", "note-0007"],
    ["topic-repro", "note-0008"],
    ["topic-repro", "note-0003"],
    ["topic-repro", "note-0009"],
  ]);

  const topicPapers = topicLinks("topic_papers", [
    [DEMO_FIRST_RUN_TOPIC_ID, "paper-0001"],
    [DEMO_FIRST_RUN_TOPIC_ID, "paper-0002"],
    [DEMO_FIRST_RUN_TOPIC_ID, "paper-0014"],
    [DEMO_FIRST_RUN_TOPIC_ID, "paper-0004"],
    ["topic-memory", "paper-0002"],
    ["topic-memory", "paper-0013"],
    ["topic-memory", "paper-0004"],
    ["topic-memory", "paper-0007"],
    ["topic-hci", "paper-0005"],
    ["topic-hci", "paper-0009"],
    ["topic-hci", "paper-0010"],
    ["topic-hci", "paper-0012"],
    ["topic-repro", "paper-0003"],
    ["topic-repro", "paper-0006"],
    ["topic-repro", "paper-0008"],
    ["topic-repro", "paper-0011"],
  ]);

  const topicIdeas = topicLinks("topic_ideas", [
    ["topic-ai-agents", "idea-0003"],
    ["topic-ai-agents", "idea-0002"],
    ["topic-memory", "idea-0001"],
    ["topic-memory", "idea-0003"],
    ["topic-hci", "idea-0004"],
    ["topic-hci", "idea-0006"],
    ["topic-repro", "idea-0005"],
  ]);

  return {
    user_profiles: [userProfile],
    topics,
    papers,
    notes,
    ideas,
    tasks,
    feed_items: feedItems,
    feed_sources: feedSources,
    focus_sessions: focusSessions,
    daily_logs: dailyLogs,
    research_achievements: achievements,
    topic_quests: topicQuests,
    research_goals: [{
      id: "8269ac33-87c9-4b0a-8e5d-4b4110f3384e",
      user_id: DEMO_USER_ID,
      title: "Summarize my reading list",
      description: "Write a short summary for each paper on the list.",
      target_date: dueIn(14),
      target_value: papers.length,
      progress: 4,
      progress_source: "manual",
      status: "active",
      created_at: iso(7, 10, 0),
      updated_at: iso(2, 10, 0),
    }],
    research_projects: [{
      id: DEMO_PROJECT_ID,
      user_id: DEMO_USER_ID,
      name: "Literature review",
      description: null,
      status: "active",
      start_date: null,
      target_date: null,
      created_at: iso(10, 9, 0),
      updated_at: iso(10, 9, 0),
    }],
    research_milestones: [
      { id: "5b0f3c8e-3c1a-4a51-9d55-2d1b8f0e7a01", user_id: DEMO_USER_ID, project_id: DEMO_PROJECT_ID,
        title: "Define the research question", description: null, completed: true, xp_reward: 50,
        completed_at: iso(8, 11, 0), created_at: iso(10, 9, 1) },
      { id: "5b0f3c8e-3c1a-4a51-9d55-2d1b8f0e7a02", user_id: DEMO_USER_ID, project_id: DEMO_PROJECT_ID,
        title: "Screen candidate papers", description: null, completed: false, xp_reward: 50,
        completed_at: null, created_at: iso(10, 9, 2) },
    ],
    topic_notes: topicNotes,
    topic_papers: topicPapers,
    topic_ideas: topicIdeas,
  };
}

export function generateId(prefix: string): string {
  const random = Math.random().toString(36).slice(2, 10);
  return `${prefix}-${Date.now().toString(36)}-${random}`;
}
