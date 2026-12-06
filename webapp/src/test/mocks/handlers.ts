import { http, HttpResponse } from "msw";
import { SUPABASE_URL } from "../../lib/supabaseUrl";

const rest = (path: string) => `${SUPABASE_URL}/rest/v1/${path}`;
/* The friends feature reaches Postgres functions rather than tables, so its
 * requests land on a different path shape than every other module's. */
const rpc = (name: string) => `${SUPABASE_URL}/rest/v1/rpc/${name}`;

export const taskFixtures = [
  {
    id: 1,
    user_id: "user-1",
    text: "Read chapter 4",
    is_done: false,
    due_date: null,
  },
  {
    id: 2,
    user_id: "user-1",
    text: "Finish essay",
    is_done: true,
    due_date: "2026-08-01",
  },
];

export const folderFixtures = [
  {
    id: "folder-1",
    user_id: "user-1",
    name: "Biology",
    color: "#4A90E2",
    created_at: "2026-01-01T00:00:00.000Z",
  },
];

export const examFixtures = [
  {
    id: 1,
    user_id: "user-1",
    exam_name: "Midterm",
    exam_date: "2026-08-15",
    difficulty: "hard",
    status: "upcoming",
  },
];

/* Default handlers cover the happy-path shape every entity module shares:
 * GET returns fixtures scoped by the test's mocked user, mutating verbs
 * succeed with a representative body. Individual tests override with
 * `server.use(...)` for error cases or assertions on the outgoing request. */
export const handlers = [
  http.get(rest("tasks"), () => HttpResponse.json(taskFixtures)),
  http.post(rest("tasks"), () => HttpResponse.json(null, { status: 201 })),
  http.patch(rest("tasks"), () => new HttpResponse(null, { status: 204 })),
  http.delete(rest("tasks"), () => new HttpResponse(null, { status: 204 })),

  http.get(rest("folders"), () => HttpResponse.json(folderFixtures)),
  http.post(rest("folders"), async ({ request }) => {
    const [body] = (await request.json()) as Record<string, unknown>[];
    return HttpResponse.json(
      { id: "folder-new", created_at: "2026-01-01T00:00:00.000Z", ...body },
      { status: 201 },
    );
  }),
  http.patch(rest("folders"), () => new HttpResponse(null, { status: 204 })),
  http.delete(rest("folders"), () => new HttpResponse(null, { status: 204 })),

  http.get(rest("materials"), () => HttpResponse.json([])),
  http.get(rest("notebooks"), () => HttpResponse.json([])),

  http.get(rest("exams"), () => HttpResponse.json(examFixtures)),
  http.post(rest("exams"), () => new HttpResponse(null, { status: 201 })),
  http.patch(rest("exams"), () => new HttpResponse(null, { status: 204 })),
  http.delete(rest("exams"), () => new HttpResponse(null, { status: 204 })),

  http.get(rest("flashcard_decks"), () => HttpResponse.json([])),
  http.post(
    rest("flashcard_decks"),
    () => new HttpResponse(null, { status: 201 }),
  ),
  http.delete(
    rest("flashcard_decks"),
    () => new HttpResponse(null, { status: 204 }),
  ),

  http.get(rest("flashcards"), () => HttpResponse.json([])),
  http.head(rest("flashcards"), () => new HttpResponse(null, { status: 200 })),
  http.patch(rest("flashcards"), () => new HttpResponse(null, { status: 204 })),

  /* The practice-question bank (reference data) and the student's logged
     past papers. Empty by default; tests that need rows serve their own. */
  http.get(rest("question_bank"), () => HttpResponse.json([])),
  http.get(rest("past_paper_attempts"), () => HttpResponse.json([])),
  http.post(rest("past_paper_attempts"), () => new HttpResponse(null, { status: 201 })),
  http.delete(rest("past_paper_attempts"), () => new HttpResponse(null, { status: 204 })),

  http.get(rest("quizzes"), () => HttpResponse.json([])),
  http.post(rest("quizzes"), () => new HttpResponse(null, { status: 201 })),
  http.delete(rest("quizzes"), () => new HttpResponse(null, { status: 204 })),
  http.get(rest("quiz_attempts"), () => HttpResponse.json([])),
  http.post(
    rest("quiz_attempts"),
    () => new HttpResponse(null, { status: 201 }),
  ),
  http.patch(rest("notes"), () => new HttpResponse(null, { status: 204 })),
  http.patch(rest("materials"), () => new HttpResponse(null, { status: 204 })),
  http.patch(rest("profiles"), () => new HttpResponse(null, { status: 204 })),

  /* The misconception ledger. Read on the dashboard and on every chat send, so
     without these any test that mounts either trips the unhandled-request
     guard. An empty ledger is the right default: it exercises the "nothing on
     record" branch, which is what a fresh account actually sees. */
  http.get(rest("misconceptions"), () => HttpResponse.json([])),
  http.post(rest("misconceptions"), () => HttpResponse.json([])),
  http.delete(
    rest("misconceptions"),
    () => new HttpResponse(null, { status: 204 }),
  ),
  http.get(rest("misconception_observations"), () => HttpResponse.json([])),
  http.post(
    rest("misconception_observations"),
    () => new HttpResponse(null, { status: 201 }),
  ),

  /* Questions pulled after reports. Read before every quiz; none is the
     normal case. */
  http.get(rest("question_flags"), () => HttpResponse.json([])),

  http.get(rest("study_sessions"), () => HttpResponse.json([])),
  http.post(
    rest("study_sessions"),
    () => new HttpResponse(null, { status: 201 }),
  ),
  http.delete(
    rest("study_sessions"),
    () => new HttpResponse(null, { status: 204 }),
  ),

  /* Server copies of study sessions (api/studySessionSync): nothing on the
     server by default, and writes accepted. */
  http.get(rest("study_session_state"), () => HttpResponse.json([])),
  http.post(rest("study_session_state"), () => HttpResponse.json([], { status: 201 })),
  http.get(rest("learning_events"), () => HttpResponse.json([])),
  http.post(rest("learning_events"), () =>
    HttpResponse.json(null, { status: 201 }),
  ),
  /* What the student did with earlier output (api/learnerSignals): none yet,
     and writes accepted. */
  http.get(rest("learner_signals"), () => HttpResponse.json([])),
  http.post(rest("learner_signals"), () => new HttpResponse(null, { status: 201 })),
  /* What the tutor remembers (api/tutorMemory): nothing yet, writes and
     deletes accepted. */
  http.get(rest("tutor_memory"), () => HttpResponse.json([])),
  http.post(rest("tutor_memory"), () => new HttpResponse(null, { status: 201 })),
  http.delete(rest("tutor_memory"), () => new HttpResponse(null, { status: 204 })),
  http.get(rest("weekly_plans"), () => HttpResponse.json([])),
  http.post(
    rest("weekly_plans"),
    () => new HttpResponse(null, { status: 201 }),
  ),
  http.delete(
    rest("weekly_plans"),
    () => new HttpResponse(null, { status: 204 }),
  ),

  /* Friends. The default user has a code but no friends and no pending
     requests, so any view that merely renders the Friends page gets the
     zero-state without having to declare handlers of its own. */
  http.get(rest("profiles"), () =>
    HttpResponse.json([{ friend_code: "K7M2QW9X" }]),
  ),
  http.post(rpc("get_friends_leaderboard"), () => HttpResponse.json([])),
  http.post(rpc("get_friend_requests"), () => HttpResponse.json([])),

  /* AI daily request log — returns empty log by default (0 used across all tools) */
  http.get(rest("ai_request_log"), () => HttpResponse.json([])),
];
