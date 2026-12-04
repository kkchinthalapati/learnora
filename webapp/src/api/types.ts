/* Row shapes mirrored from the `public` schema (see `supabase/migrations` and
 * the live schema — checked via the Supabase MCP `list_tables` tool, not
 * generated, since the project has no `supabase gen types` step yet). */

export interface Task {
  id: number;
  user_id: string;
  text: string;
  is_done: boolean;
  due_date: string | null;
  misconception_id?: string | null;
}

export interface Exam {
  id: number;
  user_id: string;
  exam_name: string;
  exam_date: string;
  difficulty: string | null;
  status: string | null;
  /** Optional subject folder. When set, readiness and the forecast scope to
   *  it instead of guessing the subject from `exam_name`.
   *
   *  Optional rather than required-and-nullable, matching how `notebook_id`
   *  was added to materials, decks and quizzes: rows written before the
   *  column existed, and fixtures that predate it, are still valid exams. */
  folder_id?: string | null;
  /** The exam specification this exam is, from the syllabus catalogue
   *  (lib/syllabus), e.g. "aqa-gcse-biology-8461". Optional for the same
   *  reason as `folder_id`; an id the catalogue does not know reads as none. */
  syllabus_id?: string | null;
  /** "Foundation" | "Higher" for GCSE, "SL" | "HL" for IB. */
  syllabus_tier?: string | null;
}

export interface Folder {
  id: string;
  user_id: string;
  name: string;
  color: string;
  created_at: string;
}

export type MaterialType = "pdf" | "youtube" | "text" | "audio";

export interface Material {
  id: string;
  user_id: string;
  folder_id: string | null;
  notebook_id?: string | null;
  title: string;
  type: MaterialType;
  raw_content: string | null;
  storage_path: string | null;
  created_at: string;
  /** Server-side pipeline state; see materialProcessing.ts for the mapping
   *  onto the richer client status. Missing on rows read before the column. */
  processing_status?: MaterialProcessingDbStatus | null;
  processing_error?: string | null;
  processing_updated_at?: string | null;
  /** Place in its subject, from 0; null or missing when never placed
   *  (lib/lessonOrder.ts). Missing until the position migration is applied. */
  position?: number | null;
}

export type MaterialProcessingDbStatus = "pending" | "done" | "partial" | "failed" | "skipped";

export interface Note {
  id: string;
  user_id: string;
  material_id: string | null;
  markdown_content: string;
  html_content: string | null;
  created_at: string;
  /** Bumped by a trigger on every update. Absent until migration
   *  20260928010000 is applied. */
  updated_at?: string | null;
}

export interface FlashcardDeck {
  id: string;
  user_id: string;
  folder_id: string | null;
  notebook_id?: string | null;
  /** The lesson the set was made from (migration 20261108000000). Absent on
   *  older sets and before that migration is applied. */
  material_id?: string | null;
  title: string;
  created_at: string;
}

export interface Flashcard {
  id: string;
  user_id: string;
  deck_id: string | null;
  front: string;
  back: string;
  next_review_date: string | null;
  srs_interval: number;
  ease_factor: number;
  /** FSRS memory stability in days — how long until recall decays to the
   *  target retention. NULL on cards last reviewed before the column existed. */
  stability?: number | null;
  /** FSRS difficulty on a 1..10 scale. NULL on pre-FSRS cards. */
  difficulty?: number | null;
  /** Storage keys in the private `card-media` bucket, read through signed
   *  URLs. NULL when the side carries no image. */
  front_image_path?: string | null;
  back_image_path?: string | null;
  created_at: string;
  source_quote?: string | null;
  source_material_id?: string | null;
  source_material_title?: string | null;
  material_id?: string | null;
  notes?: string | null;
  /** When the latest applied review was graded. Absent before the
   *  20260929 migration; see flashcardsApi.updateReview. */
  last_reviewed_at?: string | null;
}

/** Shape returned by `Flashcards.fetchAllDue`'s join with the owning deck. */
export interface FlashcardDue extends Flashcard {
  flashcard_decks: { title: string; folder_id?: string | null } | null;
}

export interface StudySession {
  id: string;
  user_id: string;
  task: string | null;
  folder_id: string | null;
  minutes: number;
  timer_type: string | null;
  started_at: string;
  created_at: string;
  /** Optional end-of-session line: what was actually covered. */
  notes?: string | null;
}

export interface WeeklyPlan {
  id: string;
  user_id: string;
  week_start: string;
  plan_json: unknown;
  source: string;
  created_at: string;
}

export interface Quiz {
  id: string;
  user_id: string;
  material_id: string | null;
  folder_id: string | null;
  notebook_id?: string | null;
  title: string;
  questions_json: unknown;
  created_at: string;
}

export interface QuizAttempt {
  id: string;
  user_id: string;
  quiz_id: string;
  score: number;
  total: number;
  answers_json: unknown;
  weak_topics: string[] | null;
  created_at: string;
  /** The run's client-generated key (lib/attemptKey.ts), also the ledger's
   *  `source_id` for this attempt. Absent on rows written before it. */
  attempt_key?: string | null;
}

export interface WeakTopic {
  topic: string;
  count: number;
}

/* Learning events — the evidence stream behind the trajectory forecast.
 * `score` is an outcome in 0–1 (null for a pure time event); `minutes` is
 * time spent. See supabase/migrations/20260916030000_learning_events.sql. */
export type LearningEventSource =
  | "timer"
  | "quick_check"
  | "feynman"
  | "viva"
  | "solver"
  | "detective";

export interface LearningEvent {
  id: string;
  user_id: string;
  topic_key: string;
  deck_id: string | null;
  folder_id: string | null;
  source: LearningEventSource;
  score: number | null;
  minutes: number;
  occurred_at: string;
  payload: Record<string, unknown>;
  client_id: string | null;
}

/* Friends. Unlike everything above, most of these are not table rows — they
 * are the return shapes of the SECURITY DEFINER RPCs added in
 * 20260803000000_add_friends_feature.sql. `profiles` and `study_sessions`
 * stay owner-only in RLS, so a friend's name and stats can only ever arrive
 * pre-aggregated from one of those functions, never as a row this client
 * selected for itself. */

export type FriendshipStatus = "pending" | "accepted" | "declined";

export interface Friendship {
  id: string;
  requester_id: string;
  addressee_id: string;
  status: FriendshipStatus;
  created_at: string;
  responded_at: string | null;
}

/** How the signed-in user already relates to the owner of an invite code. */
export type FriendRelationship = "none" | "outgoing" | "incoming" | "accepted";

/** `resolve_friend_code(code)` — the card behind "Add Alex as a friend?". */
export interface ResolvedFriendCode {
  id: string;
  full_name: string | null;
  avatar_url: string | null;
  is_self: boolean;
  relationship: FriendRelationship;
}

/** `get_friend_requests()` — pending in both directions, name attached. */
export interface FriendRequest {
  friendship_id: string;
  user_id: string;
  full_name: string | null;
  avatar_url: string | null;
  bio: string | null;
  direction: "incoming" | "outgoing";
  created_at: string;
}

/** `get_friends_leaderboard(tz)`. `friendship_id` is null on the caller's own
 *  row — there is no friendship with yourself to remove. */
export interface LeaderboardEntry {
  friendship_id: string | null;
  user_id: string;
  full_name: string | null;
  avatar_url: string | null;
  weekly_minutes: number;
  streak: number;
  is_self: boolean;
  rank: number;
}

/** `push_subscriptions` — one row per browser/device that opted into Web
 *  Push. See supabase/migrations/20260804000000_add_push_notifications.sql. */
export interface PushSubscriptionRow {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  notify_exams: boolean;
  notify_flashcards: boolean;
  created_at: string;
}

export type {
  StudyParticipant,
  RoomReaction,
  TimerSyncPayload,
  TimerStatus,
} from "./studyRoom";
