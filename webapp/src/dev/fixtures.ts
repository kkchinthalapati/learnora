/* Fixture data for the dev harness (src/dev/harness.tsx).
 *
 * Shapes mirror api/types.ts. Dates are generated relative to "now" so the
 * dashboard's day-boundary logic (streaks, sparkline, "due today") has
 * something realistic to chew on however long after writing this it runs. */

/* The attribute is for Playwright: tests/e2e import this file through Node,
   which refuses a JSON import without it (Vite doesn't mind either way). */
import cbseMaths from "../lib/questionBank/seed/cbse-10-maths.json" with { type: "json" };

export const USER_ID = "00000000-0000-4000-8000-000000000001";
export const USER_EMAIL = "harness@learnora.dev";

function daysAgo(n: number, hour = 18): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  d.setHours(hour, 0, 0, 0);
  return d.toISOString();
}

function daysAhead(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
}

export const folders = [
  {
    id: "f-bio",
    user_id: USER_ID,
    name: "Biology",
    color: "#4ade80",
    created_at: daysAgo(40),
  },
  {
    id: "f-chem",
    user_id: USER_ID,
    name: "Chemistry",
    color: "#60a5fa",
    created_at: daysAgo(38),
  },
  {
    id: "f-hist",
    user_id: USER_ID,
    name: "History",
    color: "#f472b6",
    created_at: daysAgo(21),
  },
];

export const tasks = [
  {
    id: 1,
    user_id: USER_ID,
    text: "Finish the enzymes past paper",
    is_done: false,
    due_date: daysAhead(0),
  },
  {
    id: 2,
    user_id: USER_ID,
    text: "Re-read titration notes",
    is_done: false,
    due_date: daysAhead(1),
  },
  {
    id: 3,
    user_id: USER_ID,
    text: "Summarise the Weimar chapter",
    is_done: false,
    due_date: daysAhead(3),
  },
  {
    id: 4,
    user_id: USER_ID,
    text: "Email Mr Hart about the resit",
    is_done: true,
    due_date: daysAhead(-1),
  },
];

export const exams = [
  {
    id: 1,
    user_id: USER_ID,
    exam_name: "Biology Paper 2",
    exam_date: daysAhead(6),
    difficulty: "hard",
    status: "upcoming",
  },
  {
    id: 2,
    user_id: USER_ID,
    exam_name: "Chemistry Mock",
    exam_date: daysAhead(19),
    difficulty: "medium",
    status: "upcoming",
  },
  {
    id: 3,
    user_id: USER_ID,
    exam_name: "CBSE Board Maths",
    exam_date: daysAhead(120),
    difficulty: "medium",
    status: "upcoming",
    syllabus_id: "cbse-10-maths-041",
    syllabus_tier: "Standard",
  },
];

export const materials = [
  {
    id: "m-1",
    user_id: USER_ID,
    folder_id: "f-bio",
    title: "Enzymes and rates of reaction",
    type: "pdf" as const,
    raw_content: "Enzymes are biological catalysts…",
    storage_path: null,
    created_at: daysAgo(9),
  },
  {
    /* A second Biology lesson, so the subject's move buttons have something
       to swap with (views/subjects/SubjectView.tsx only shows them when a
       subject has more than one lesson). */
    id: "m-3",
    user_id: USER_ID,
    folder_id: "f-bio",
    title: "Diffusion and osmosis",
    type: "text" as const,
    raw_content: "Diffusion is the net movement of particles down a concentration gradient…",
    storage_path: null,
    created_at: daysAgo(3),
  },
  {
    id: "m-2",
    user_id: USER_ID,
    folder_id: "f-chem",
    title: "Titration walkthrough",
    type: "youtube" as const,
    raw_content: "Transcript of the titration walkthrough…",
    storage_path: null,
    created_at: daysAgo(5),
  },
];

export const notes = [
  {
    id: "n-1",
    user_id: USER_ID,
    material_id: "m-1",
    /* Shaped like a generated note with cards (lib/openui/blocks.ts's
       notesCardSection), so the notes editor's card embed can be looked at. */
    markdown_content: [
      "## Enzymes",
      "",
      "Enzymes lower the **activation energy** of a reaction, so more collisions have enough energy to react.",
      "",
      "> **Key idea:** An enzyme speeds a reaction up without being used up.",
      "",
      "- Active site is specific to the substrate",
      "- Denature above their optimum temperature",
      "- pH shifts change the shape of the active site",
      "",
      "```openui",
      "root = Stack([t])",
      't = KeyTerms("Words to know", [["Active site", "The pocket where the substrate binds."], ["Substrate", "The molecule the enzyme acts on."], ["Denature", "Lose shape for good, so the active site no longer fits."]])',
      "```",
      "",
      "### Rate factors",
      "",
      "1. Temperature",
      "2. pH",
      "3. Substrate concentration",
      "",
      "```openui",
      "root = Stack([c])",
      'c = CompareTable(["Factor", "Too low", "Too high"], [["Temperature", "Few collisions, slow", "Enzyme denatures"], ["pH", "Active site changes shape", "Active site changes shape"], ["Substrate", "Active sites sit idle", "Rate levels off: all sites busy"]])',
      "```",
      "",
      "### Calculating a rate",
      "",
      "Rate is the amount of product made divided by the time taken.",
      "",
      "```openui",
      "root = Stack([w])",
      'w = WorkedExample("An enzyme makes 30 cm$^3$ of oxygen in 60 s. Find the rate.", ["Rate = amount of product ÷ time.", "Rate = 30 ÷ 60."], "0.5 cm$^3$ s$^{-1}$")',
      "```",
    ].join("\n"),
    html_content: null,
    created_at: daysAgo(9),
  },
];

export const decks = [
  {
    id: "d-bio",
    user_id: USER_ID,
    folder_id: "f-bio",
    title: "Enzymes",
    created_at: daysAgo(9),
  },
  {
    id: "d-chem",
    user_id: USER_ID,
    folder_id: "f-chem",
    title: "Titration key terms",
    created_at: daysAgo(5),
  },
];

export const flashcards = [
  {
    id: "c-1",
    user_id: USER_ID,
    deck_id: "d-bio",
    front: "What does an enzyme do to activation energy?",
    back: "Lowers it, so the reaction proceeds faster at a given temperature.",
    next_review_date: null,
    srs_interval: 0,
    ease_factor: 2.5,
    created_at: daysAgo(9),
    flashcard_decks: { title: "Enzymes" },
  },
  {
    id: "c-2",
    user_id: USER_ID,
    deck_id: "d-bio",
    front: "Why does a denatured enzyme stop working?",
    back: "Its active site changes shape, so the substrate no longer fits.",
    next_review_date: daysAgo(1),
    srs_interval: 1,
    ease_factor: 2.4,
    created_at: daysAgo(9),
    flashcard_decks: { title: "Enzymes" },
  },
  {
    id: "c-3",
    user_id: USER_ID,
    deck_id: "d-chem",
    front: "What is the end point of a titration?",
    back: "The moment the indicator changes colour permanently.",
    next_review_date: daysAgo(0),
    srs_interval: 3,
    ease_factor: 2.2,
    created_at: daysAgo(5),
    flashcard_decks: { title: "Titration key terms" },
  },
];

export const sessions = [
  { day: 0, mins: 45, folder: "f-bio", task: "Enzymes past paper" },
  { day: 0, mins: 25, folder: "f-chem", task: "Titration notes" },
  { day: 1, mins: 50, folder: "f-bio", task: "Flashcard review" },
  { day: 2, mins: 30, folder: "f-hist", task: "Weimar reading" },
  { day: 3, mins: 65, folder: "f-chem", task: "Moles practice" },
  { day: 4, mins: 20, folder: "f-bio", task: "Diagram labelling" },
  { day: 5, mins: 40, folder: "f-hist", task: "Essay plan" },
  { day: 6, mins: 35, folder: "f-bio", task: "Respiration recap" },
  { day: 8, mins: 55, folder: "f-chem", task: "Bonding" },
].map((s, i) => ({
  id: `s-${i}`,
  user_id: USER_ID,
  task: s.task,
  folder_id: s.folder,
  minutes: s.mins,
  timer_type: "pomodoro",
  started_at: daysAgo(s.day, 17),
  created_at: daysAgo(s.day, 17),
}));

export const quizzes = [
  {
    id: "q-1",
    user_id: USER_ID,
    material_id: "m-1",
    folder_id: "f-bio",
    title: "Enzymes quick check",
    /* Same shape the app stores (lib/aiJson QuizQuestion): choices and
       correctIndex. It used options/answer, so the harness quiz, the mock
       exam and every screen built on this fixture showed "no questions". */
    questions_json: [
      {
        question: "Enzymes are best described as…",
        choices: ["Catalysts", "Substrates", "Hormones", "Lipids"],
        correctIndex: 0,
        topic: "Enzymes",
      },
      {
        question: "Raising temperature past the optimum will…",
        choices: [
          "Speed it up forever",
          "Denature the enzyme",
          "Change the substrate",
          "Do nothing",
        ],
        correctIndex: 1,
        topic: "Rates",
      },
      /* A typed-in numeric question (lib/numericAnswer.ts). */
      {
        question: "An enzyme-catalysed reaction makes 120 mg of product in 4 minutes. What is the mean rate, in mg per minute?",
        choices: ["30 mg/min"],
        correctIndex: 0,
        answerType: "numeric",
        numeric: { value: 30, unit: "mg/min" },
        topic: "Rates",
      },
    ],
    created_at: daysAgo(7),
  },
];

export const quizAttempts = [
  {
    id: "qa-1",
    user_id: USER_ID,
    quiz_id: "q-1",
    score: 1,
    total: 2,
    /* The shape QuizRunner writes. It was [{ selected }], which nothing
       parses, so harness and e2e runs showed "no quiz attempted" to the
       tutor and a "0 → 1" improvement on results despite this attempt. */
    answers_json: [
      { questionId: 0, chosenIndex: 0, correct: true, topic: "Enzymes" },
      { questionId: 1, chosenIndex: 0, correct: false, topic: "Rates" },
    ],
    weak_topics: ["Rates"],
    created_at: daysAgo(7),
  },
];

export const plans = [
  {
    id: "p-1",
    user_id: USER_ID,
    week_start: daysAhead(-2),
    source: "ai",
    created_at: daysAgo(2),
    plan_json: {
      days: [
        {
          day: "Monday",
          blocks: [
            { time: "17:00", subject: "Biology", focus: "Enzymes recap" },
            { time: "19:00", subject: "Chemistry", focus: "Titration" },
          ],
        },
        {
          day: "Tuesday",
          blocks: [
            { time: "18:00", subject: "History", focus: "Weimar essay plan" },
          ],
        },
      ],
    },
  },
];

/* ------------------------------------------------------------- notebooks */

/** A diagram exactly as the tutor is told to draw one (see
 *  `lib/diagramPrompt.ts`): a viewBox, a title, `currentColor` construction
 *  lines so it follows the theme, and every element the prose refers to
 *  labelled. It doubles as the reference for what "good" looks like. */
export const sampleDiagramSvg = `<svg viewBox="0 0 640 420" xmlns="http://www.w3.org/2000/svg">
  <title>Circle theorems on one circle</title>
  <circle cx="320" cy="210" r="160" fill="none" stroke="currentColor" stroke-width="2" />
  <circle cx="320" cy="210" r="4" fill="currentColor" />
  <text x="320" y="234" text-anchor="middle" font-size="15" fill="currentColor">O</text>

  <!-- Angle at the centre is twice the angle at the circumference -->
  <line x1="180" y1="130" x2="320" y2="210" stroke="#2563EB" stroke-width="2" />
  <line x1="460" y1="130" x2="320" y2="210" stroke="#2563EB" stroke-width="2" />
  <line x1="180" y1="130" x2="320" y2="370" stroke="#2E9E6B" stroke-width="2" />
  <line x1="460" y1="130" x2="320" y2="370" stroke="#2E9E6B" stroke-width="2" />

  <text x="180" y="118" text-anchor="middle" font-size="15" fill="currentColor">A</text>
  <text x="460" y="118" text-anchor="middle" font-size="15" fill="currentColor">B</text>
  <text x="320" y="392" text-anchor="middle" font-size="15" fill="currentColor">P</text>

  <text x="320" y="180" text-anchor="middle" font-size="15" fill="#2563EB">2x</text>
  <text x="320" y="352" text-anchor="middle" font-size="15" fill="#2E9E6B">x</text>

  <!-- Angle in a semicircle -->
  <line x1="160" y1="210" x2="480" y2="210" stroke="currentColor" stroke-width="2" stroke-dasharray="6 6" />
  <text x="120" y="215" text-anchor="middle" font-size="15" fill="currentColor">C</text>
  <text x="520" y="215" text-anchor="middle" font-size="15" fill="currentColor">D</text>
  <text x="320" y="410" text-anchor="middle" font-size="15" fill="currentColor">CD is a diameter</text>
</svg>`;

export const notebooks = [
  {
    id: "nb-1",
    user_id: USER_ID,
    title: "Grade 9 Mathematics: Circle Theorems",
    subject: "Mathematics",
    color: "#4A90E2",
    description: "Core theorems and proof strategies.",
    notes: "Angle at the centre = 2 x angle at the circumference.\n",
    created_at: daysAgo(6),
    updated_at: daysAgo(1),
    notebook_sources: [
      {
        id: "nb-src-1",
        title: "Chapter 10: Circles & Proofs.pdf",
        type: "pdf",
        content:
          "Equal chords of a circle subtend equal angles at the centre. The angle subtended by an arc at the centre is twice the angle it subtends at any point on the remaining part of the circle.",
        url: null,
        selected: true,
        created_at: daysAgo(6),
      },
    ],
    notebook_artifacts: [
      {
        id: "nb-art-1",
        type: "diagram",
        title: "Diagram: circle theorems on one big circle",
        content: `### Circle theorems on one circle\n\n\`\`\`svg\n${sampleDiagramSvg}\n\`\`\`\n\n- **O** is the centre, so OA and OB are radii.\n- The blue angle **2x** at the centre is twice the green angle **x** at P.\n- **CD** is a diameter, so any angle drawn from C to D on the circle is 90°.`,
        summary: "Labelled diagram drawn from your notebook sources.",
        created_at: daysAgo(1),
      },
    ],
    notebook_messages: [
      {
        id: "nb-msg-1",
        role: "user",
        content:
          "a diagram showing the different circle theorems on one big circle",
        citations: null,
        created_at: daysAgo(1),
      },
      {
        id: "nb-msg-2",
        role: "assistant",
        content: `Here is the whole set on one circle.\n\n\`\`\`svg\n${sampleDiagramSvg}\n\`\`\`\n\nNotice that the angle at the centre (2x) is always double the angle at the circumference (x) standing on the same arc AB.`,
        citations: null,
        created_at: daysAgo(1),
      },
    ],
  },

  {
    id: "nb-bio",
    user_id: USER_ID,
    title: "Biology Paper 2",
    subject: "Biology",
    color: "#4ade80",
    description: "Enzymes, respiration and the topics still costing marks.",
    notes:
      "Focus on explaining rate-limiting factors without relying on memorised phrases.",
    created_at: daysAgo(12),
    updated_at: daysAgo(1),
    notebook_sources: [
      {
        id: "nbs-1",
        title: "Enzymes and rates of reaction",
        type: "note",
        content:
          "Enzymes lower activation energy and have specific active sites.",
        url: null,
        selected: true,
        created_at: daysAgo(9),
      },
      {
        id: "nbs-2",
        title: "Paper 2 topic list",
        type: "syllabus",
        content: "Cell biology, bioenergetics, homeostasis and inheritance.",
        url: null,
        selected: true,
        created_at: daysAgo(8),
      },
    ],
    notebook_artifacts: [
      {
        id: "nba-1",
        type: "cheat_sheet",
        title: "Enzymes: last-minute sheet",
        content: "Activation energy; specificity; denaturation; rate factors.",
        summary: "Four high-yield reminders for Paper 2.",
        created_at: daysAgo(2),
      },
    ],
    notebook_messages: [],
  },
];

/** `get_friends_leaderboard(tz)` — friendship_id is null on your own row. */
export const leaderboard = [
  {
    friendship_id: "fs-1",
    user_id: "friend-1",
    full_name: "Priya Raman",
    avatar_url: null,
    weekly_minutes: 240,
    streak: 12,
    is_self: false,
    rank: 1,
  },
  {
    friendship_id: null,
    user_id: USER_ID,
    full_name: "Harness Student",
    avatar_url: null,
    weekly_minutes: 195,
    streak: 7,
    is_self: true,
    rank: 2,
  },
  {
    friendship_id: "fs-2",
    user_id: "friend-2",
    full_name: "Sam Okafor",
    avatar_url: null,
    weekly_minutes: 120,
    streak: 3,
    is_self: false,
    rank: 3,
  },
];

/** `get_friend_requests()` — both directions come back from one call. */
export const friendRequests = [
  {
    friendship_id: "fs-3",
    user_id: "friend-3",
    full_name: "Alex Mercer",
    avatar_url: null,
    direction: "incoming" as const,
    created_at: daysAgo(1),
  },
  {
    friendship_id: "fs-4",
    user_id: "friend-4",
    full_name: "Jordan Blake",
    avatar_url: null,
    direction: "outgoing" as const,
    created_at: daysAgo(2),
  },
];

/* The misconception ledger, with the repair loop's fields
   (lib/mistakeLoop.ts): one repaired mistake whose retest is due, and one
   generic slip still waiting for its repair. */
const isoDaysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
export const misconceptions = [
  {
    id: "mc-retest",
    subject: "Biology",
    concept: "Photosynthesis and respiration",
    concept_key: "photosynthesis respiration",
    summary: "Plants photosynthesise instead of respiring, or only respire at night.",
    status: "improving",
    severity: "moderate",
    origin_tool: "quiz",
    times_observed: 1,
    times_corrected: 1,
    first_seen_at: isoDaysAgo(4),
    last_seen_at: isoDaysAgo(3),
    resolved_at: null,
    provisional: false,
    error_type: null,
    catalogue_id: "bio-plants-dont-respire",
    repair_text: null,
    contrast_text: null,
    repaired_at: isoDaysAgo(3),
    retest_due_at: isoDaysAgo(1),
    excluded_question_keys: [],
  },
  {
    id: "mc-repair",
    subject: "Mathematics",
    concept: "Percentage change",
    concept_key: "percentage change",
    summary: "Missed: A price rises from £40 to £50. What is the percentage increase?",
    status: "open",
    severity: "moderate",
    origin_tool: "quiz",
    times_observed: 1,
    times_corrected: 0,
    first_seen_at: isoDaysAgo(1),
    last_seen_at: isoDaysAgo(1),
    resolved_at: null,
    provisional: false,
    error_type: "calculation",
    catalogue_id: null,
    repair_text:
      "The method may be right but a step went wrong. Redo it one line at a time, writing each intermediate value, and check units and signs at every line.",
    contrast_text: 'You chose "20%"; the answer is "25%". Find the first step where the two part ways.',
    repaired_at: null,
    retest_due_at: null,
    excluded_question_keys: [],
  },
  /* A named belief still waiting for its re-teach: the one to argue with
     past you about (?route=/past-you/mc-belief). */
  {
    id: "mc-belief",
    subject: "Physics",
    concept: "Free fall",
    concept_key: "free fall",
    summary: "Heavier objects fall faster than lighter ones.",
    status: "open",
    severity: "moderate",
    origin_tool: "quiz",
    times_observed: 2,
    times_corrected: 0,
    first_seen_at: isoDaysAgo(15),
    last_seen_at: isoDaysAgo(2),
    resolved_at: null,
    provisional: false,
    error_type: null,
    catalogue_id: "phys-heavier-falls-faster",
    repair_text: null,
    contrast_text: null,
    repaired_at: null,
    retest_due_at: null,
    excluded_question_keys: [],
  },
  /* Two ideas swapped: Home offers a side-by-side sort for it
     (?route=/tell-apart/mass-weight). */
  {
    id: "mc-pair",
    subject: "Physics",
    concept: "Mass and weight",
    concept_key: "mass weight",
    summary: "Mass and weight are the same thing, so mass changes on the Moon.",
    status: "open",
    severity: "moderate",
    origin_tool: "quiz",
    times_observed: 2,
    times_corrected: 0,
    first_seen_at: isoDaysAgo(9),
    last_seen_at: isoDaysAgo(2),
    resolved_at: null,
    provisional: false,
    error_type: null,
    catalogue_id: "phys-mass-weight",
    repair_text: null,
    contrast_text: null,
    repaired_at: null,
    retest_due_at: null,
    excluded_question_keys: [],
  },
  /* With mc-belief (Physics, "heavier objects fall faster"), one kind of
     mistake in three subjects, one of them already fixed: the Progress
     card's "Same mistake, different subjects" and
     /analytics/habits/overgeneralisation. */
  {
    id: "mc-habit-bio",
    subject: "Biology",
    concept: "Antibiotics and viruses",
    concept_key: "antibiotics viruses",
    summary: "Antibiotics can treat viral infections such as colds or flu.",
    status: "open",
    severity: "moderate",
    origin_tool: "quiz",
    times_observed: 1,
    times_corrected: 0,
    first_seen_at: isoDaysAgo(6),
    last_seen_at: isoDaysAgo(6),
    resolved_at: null,
    provisional: false,
    error_type: null,
    catalogue_id: "bio-antibiotics-viruses",
    repair_text: null,
    contrast_text: null,
    repaired_at: null,
    retest_due_at: null,
    excluded_question_keys: [],
  },
  {
    id: "mc-habit-maths",
    subject: "Mathematics",
    concept: "Multiplying and dividing by numbers less than 1",
    concept_key: "multiplying dividing numbers less than 1",
    summary: "Multiplying always makes a number bigger, and dividing always makes it smaller.",
    status: "resolved",
    severity: "moderate",
    origin_tool: "quiz",
    times_observed: 2,
    times_corrected: 2,
    first_seen_at: isoDaysAgo(20),
    last_seen_at: isoDaysAgo(9),
    resolved_at: isoDaysAgo(5),
    provisional: false,
    error_type: null,
    catalogue_id: "maths-multiply-makes-bigger",
    repair_text: null,
    contrast_text: null,
    repaired_at: isoDaysAgo(9),
    retest_due_at: null,
    excluded_question_keys: [],
  },
];

export const misconceptionObservations = [
  {
    id: "obs-belief-1",
    misconception_id: "mc-belief",
    source_tool: "quiz",
    source_id: null,
    kind: "evidence",
    detail: 'Chose "The 5 kg ball".',
    occurred_at: isoDaysAgo(15),
  },
];

/* Past you's lines for the harness, by how many arguments the student has
   made. The belief drops fast enough to show the cap holding it back. */
export const pastYouScript = [
  { reply: "I picked the 5 kg ball and I'd pick it again. Heavier stuff gets pulled harder, so it has to hit the ground first.", belief: 100, landed: "" },
  { reply: "Okay, a feather floats because of the air, I'll give you that. But a 5 kg ball and a 1 kg ball? The heavy one still feels like it should win.", belief: 10, landed: "air slows the light thing" },
  { reply: "Huh. More weight, but more mass to get moving too, so it cancels. Fine: without air they land together.", belief: 5, landed: "the extra pull is cancelled by the extra mass" },
];

/* The CBSE Class 10 Maths seed as bank rows, for the placement check. */
export const questionBank = (cbseMaths as Array<{ ref: string; q: string; c: string[]; a: number; why: string; kind?: string; mis?: (string | null)[]; num?: { value: number } }>).map((e, i) => ({
  id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
  source: "learnora",
  source_ref: null,
  licence: "learnora",
  attribution: null,
  spec_key: "cbse-10-maths-041",
  topic_ref: e.ref,
  tier: null,
  question: e.q,
  choices: e.c,
  correct_index: e.a,
  explanation: e.why,
  kind: e.kind ?? null,
  distractor_misconceptions: e.mis ?? null,
  answer_type: e.num ? "numeric" : "mcq",
  numeric_answer: e.num ?? null,
}));

/** One of every Ask-drawer card, for looking at them without a live model
 *  (type "openui demo" in the harness). */
export const sampleOpenUiReply = `Here is how a catalyst works, laid out as cards.

\`\`\`openui
root = Stack([k, m, w, t, tl, cmp, bars, more, f, q, fu])
k = Callout("key", "A catalyst speeds up a reaction without changing where equilibrium sits.")
m = Callout("mistake", "Thinking a catalyst is used up or shifts the equilibrium position.")
w = WorkedExample("A first-order reaction has k = 0.5 s$^{-1}$ and [A] = 4 mol dm$^{-3}$. Find the rate.", ["First order means rate = k[A].", "Substitute: rate = 0.5 × 4.", "Check the units: s$^{-1}$ × mol dm$^{-3}$ = mol dm$^{-3}$ s$^{-1}$."], "rate = 2 mol dm$^{-3}$ s$^{-1}$")
t = KeyTerms("Words to know", [["Activation energy", "The minimum energy a collision needs in order to react."], ["Catalyst", "Speeds a reaction up and is not used up."], ["Equilibrium", "Forward and backward rates are equal."]])
tl = Timeline("A catalysed reaction", [["Start", "Reactants bind to the catalyst surface."], ["Middle", "Bonds weaken and rearrange at lower energy cost."], ["End", "Products leave and the catalyst is free again."]])
cmp = CompareTable(["", "Without catalyst", "With catalyst"], [["Activation energy", "High", "Lower"], ["Rate", "Slow", "Faster"], ["Equilibrium position", "Same", "Same"]])
bars = BarChart("Time to reach equilibrium", ["No catalyst", "Iron catalyst"], [60, 12], "min")
more = Accordion([["Why does the position not move?", "The catalyst speeds up the forward and backward reactions by the same factor."], ["Do enzymes count?", "Yes. Enzymes are biological catalysts."]])
f = Flashcards([["What does a catalyst lower?", "The activation energy."], ["Is a catalyst used up?", "No. It is regenerated."]])
q = MiniQuiz("What does a catalyst change?", ["The equilibrium position", "How fast equilibrium is reached", "The enthalpy change"], 1, "It speeds up both directions equally, so equilibrium arrives sooner but does not move.")
fu = FollowUps(["Quiz me on this", "Show a harder example", "Make flashcards"])
\`\`\`

Tap a card to try it.`;
