/* The mistake memory loop: match → repair → delayed retest → resolved.
 *
 * lib/misconceptions.ts records what a student gets wrong; this decides when
 * a mistake counts as fixed. The rule:
 *
 *   A misconception is resolved only by a correct answer on a NEW question at
 *   least RESOLVE_AFTER_DAYS after its repair. An immediate correct check
 *   moves it to "improving" at most.
 *
 * Right after a re-teach, the student can usually repeat what they were just
 * told; that proves short-term memory, not a corrected belief. Two days and a
 * different question is the smallest test that tells them apart.
 *
 * `applyObservation` is the TypeScript copy of the database trigger in
 * supabase/migrations/20261005010000_mistake_loop.sql. The trigger is what
 * actually sets status; this copy exists so the rule is tested without a
 * database, and so the client can predict a row's state while offline. Change
 * both together.
 *
 * Matching order for a wrong answer: the misconception catalogue (named,
 * teacher-recognisable beliefs), then a provisional AI label (unverified,
 * shown as a pattern only after two sightings), then a generic error type.
 * Nothing here calls an AI; api/mistakeLabel.ts does, and passes its result
 * in. */

import { computeFsrsCardState } from "../views/review/srs";
import {
  detectFromWrongAnswer,
  getKnownMisconception,
  type CatalogueCheck,
  type KnownMisconception,
} from "./misconceptionCatalogue";
import type { Confidence } from "../components/learning/options";
import type { Misconception, MisconceptionStatus } from "./misconceptions";
import { questionKey } from "./questionKey";

export { observationKey, questionKey } from "./questionKey";

export const RESOLVE_AFTER_DAYS = 2;
const DAY_MS = 86_400_000;

export type ErrorType =
  | "concept"
  | "misread"
  | "calculation"
  | "time"
  | "memory"
  | "method"
  | "incomplete"
  | "guess"
  | "uncertain";
export type LoopKind = "evidence" | "correction" | "repair";

/* ── The resolution rule ─────────────────────────────────────────────────── */

export interface LoopState {
  status: MisconceptionStatus;
  timesObserved: number;
  timesCorrected: number;
  repairedAt: string | null;
  retestDueAt: string | null;
  resolvedAt: string | null;
  reappearedCount?: number;
  excludedQuestionKeys: string[];
}

export const EMPTY_LOOP_STATE: LoopState = Object.freeze({
  status: "open",
  timesObserved: 0,
  timesCorrected: 0,
  repairedAt: null,
  retestDueAt: null,
  resolvedAt: null,
  reappearedCount: 0,
  excludedQuestionKeys: [],
}) as LoopState;

export interface LoopObservation {
  kind: LoopKind;
  occurredAt: string;
  /** Which question this was about (`questionKey`). Null for a tool's
   *  judgement with no question behind it. */
  questionKey?: string | null;
  /** On a repair: when the retest should come, from `retestDueAt`. */
  dueAt?: string | null;
}

function withKey(keys: string[], key: string | null | undefined): string[] {
  return key && !keys.includes(key) ? [...keys, key] : keys;
}

/** The state after one observation. Mirrors `apply_misconception_observation`. */
export function applyObservation(state: LoopState, obs: LoopObservation): LoopState {
  const t = new Date(obs.occurredAt).getTime();

  if (obs.kind === "evidence") {
    /* Seen again: reopen, and void any repair — it didn't hold, so the next
       one has to be earned from scratch. The question joins the excluded
       set: getting the same question right later proves recall of it. */
    return {
      ...state,
      status: "open",
      timesObserved: state.timesObserved + 1,
      repairedAt: null,
      retestDueAt: null,
      resolvedAt: null,
      reappearedCount:
        state.status === "resolved"
          ? (state.reappearedCount ?? 0) + 1
          : (state.reappearedCount ?? 0),
      excludedQuestionKeys: withKey(state.excludedQuestionKeys, obs.questionKey),
    };
  }

  if (obs.kind === "repair") {
    const floor = t + RESOLVE_AFTER_DAYS * DAY_MS;
    const due = obs.dueAt ? Math.max(new Date(obs.dueAt).getTime(), floor) : floor;
    return {
      ...state,
      repairedAt: obs.occurredAt,
      retestDueAt: state.status === "resolved" ? null : new Date(due).toISOString(),
      excludedQuestionKeys: withKey(state.excludedQuestionKeys, obs.questionKey),
    };
  }

  const timesCorrected = state.timesCorrected + 1;
  if (state.status === "resolved") return { ...state, timesCorrected };

  const eligible =
    state.repairedAt !== null &&
    t >= new Date(state.repairedAt).getTime() + RESOLVE_AFTER_DAYS * DAY_MS &&
    !!obs.questionKey &&
    !state.excludedQuestionKeys.includes(obs.questionKey);

  return eligible
    ? { ...state, timesCorrected, status: "resolved", resolvedAt: obs.occurredAt, retestDueAt: null }
    : { ...state, timesCorrected, status: "improving" };
}

/* ── Scheduling the retest ───────────────────────────────────────────────── */

/**
 * When to retest a repaired mistake, from the same FSRS model flashcards use.
 *
 * The repair is treated as a first review of a new card: a mistake seen once
 * grades "Hard" (got there, with help), a recurring one "Again". FSRS then
 * gives its interval, floored at RESOLVE_AFTER_DAYS because a retest sooner
 * than that can't resolve anything.
 */
/** `minDays` can push the first retest later than the resolution rule's
 *  floor (the retest-delay experiment, lib/experiments.ts); never earlier. */
export function retestDueAt(
  repairedAt: Date,
  timesObserved: number,
  minDays: number = RESOLVE_AFTER_DAYS,
): string {
  const fsrs = computeFsrsCardState({ quality: timesObserved > 1 ? 1 : 2, now: repairedAt });
  const floor = repairedAt.getTime() + Math.max(RESOLVE_AFTER_DAYS, minDays) * DAY_MS;
  return new Date(Math.max(new Date(fsrs.nextReviewDate).getTime(), floor)).toISOString();
}

/* ── Identity, for idempotency ───────────────────────────────────────────── */

/** A question for the retest that isn't one already tied to this mistake. */
export function pickRetestQuestion<T extends { question: string }>(
  pool: readonly T[],
  excluded: readonly string[],
): T | null {
  return pool.find((q) => !excluded.includes(questionKey(q.question))) ?? null;
}

/* ── Matching a wrong answer ─────────────────────────────────────────────── */

export interface WrongAnswerFacts {
  question: string;
  chosen?: string | null;
  correct: string;
  topic?: string | null;
  timedOut?: boolean;
  confidence?: Confidence | null;
  /** Set when the chosen option is a distractor mapped to a catalogue
   *  misconception (question_bank.distractor_misconceptions). */
  misconceptionId?: string | null;
}

/** What an AI labeller said about a wrong answer it couldn't find in the
 *  catalogue. Unverified by definition. */
export interface ProvisionalLabel {
  concept: string;
  belief: string;
  reteach: string;
  contrast: string;
}

export type MistakeMatch =
  | { kind: "catalogue"; entry: KnownMisconception }
  | { kind: "provisional"; label: ProvisionalLabel }
  | { kind: "generic"; errorType: ErrorType };

const NUMBER_RE = /^[-+−]?\d[\d,]*(\.\d+)?\s*[a-zA-Z%°/²³]*$/;
/* Words that flip what a question asks for. Choosing the answer to the
   un-flipped question is a misreading, not a gap in knowledge. */
const FLIP_RE = /\b(NOT|EXCEPT|LEAST|FALSE|INCORRECT)\b/;
const METHOD_RE = /\b(derive|balance|solve|steps?|method|procedure|arrange|order|convert|substitute)\b/i;
const MEMORY_RE = /\b(define|state|name the|which year|who|when was|unit of|formula for|symbol for|recall)\b/i;

/** The kind of slip, when no named belief explains it. */
export function classifyError(a: WrongAnswerFacts): ErrorType {
  const chosen = (a.chosen ?? "").trim();
  if (a.timedOut || chosen === "") return "time";
  if (a.confidence === "guess") return "guess";
  if (FLIP_RE.test(a.question)) return "misread";
  if (NUMBER_RE.test(chosen) && NUMBER_RE.test(a.correct.trim())) return "calculation";
  if (METHOD_RE.test(a.question) || METHOD_RE.test(a.topic ?? "")) return "method";
  if (MEMORY_RE.test(a.question)) return "memory";
  if (
    chosen.length > 0 &&
    a.correct.trim().split(/\s+/).length >= 8 &&
    chosen.split(/\s+/).length <= 5
  ) {
    return "incomplete";
  }
  if (!a.topic?.trim() && chosen.length < 4) return "uncertain";
  return "concept";
}

export function matchWrongAnswer(
  a: WrongAnswerFacts,
  provisional?: ProvisionalLabel | null,
): MistakeMatch {
  /* A mapped distractor is the diagnosis itself: the question was written
     so that picking it means holding that belief (Eedi's design). */
  const mapped = a.misconceptionId ? getKnownMisconception(a.misconceptionId) : null;
  if (mapped) return { kind: "catalogue", entry: mapped };
  const entry = detectFromWrongAnswer({
    question: a.question,
    topic: a.topic ?? null,
    chosen: a.chosen ?? "",
    correct: a.correct,
  });
  if (entry) return { kind: "catalogue", entry };
  if (provisional && provisional.concept.trim() && provisional.reteach.trim()) {
    return { kind: "provisional", label: provisional };
  }
  return { kind: "generic", errorType: classifyError(a) };
}

/* ── The repair ──────────────────────────────────────────────────────────── */

export interface Repair {
  /** The idea, said again a different way. */
  reteach: string;
  /** The wrong version beside the right one. */
  contrast: string;
  /** Catalogue entries carry a fixed check question. */
  check?: CatalogueCheck;
  /** True unless it came from the catalogue: the UI says so. */
  unverified: boolean;
}

/* Generic repairs are guidance about a kind of slip, not a diagnosis. They
   say what kind of mistake it looks like and how to catch it, and they are
   labelled as general advice wherever they are shown. */
const GENERIC_RETEACH: Record<ErrorType, string> = {
  concept:
    "This looks like a gap in the idea itself rather than a slip. Go back to the definition, then explain in one sentence why the right answer follows from it.",
  misread:
    "The question asked for the opposite of what was answered. Before choosing, underline the word that flips the question (NOT, EXCEPT, LEAST) and restate it in your own words.",
  calculation:
    "The method may be right but a step went wrong. Redo it one line at a time, writing each intermediate value, and check units and signs at every line.",
  time:
    "This one ran out of time or was left blank. Next time, mark it, move on, and come back: a first guess you can revisit beats an empty answer.",
  memory:
    "The underlying idea may be familiar, but the exact term, formula, or fact didn't come back cleanly. Test yourself on it once without looking, then re-check tomorrow.",
  method:
    "The slip looks like a step or procedure error rather than the definition itself. Write out the method order before substituting values.",
  incomplete:
    "Part of the answer was right, but key points were left out. Check how many marks the question carries and match each mark to one concrete point.",
  guess:
    "You flagged this as a guess, so it doesn't prove a fixed misconception yet. Review the core idea once and test it again with a fresh question.",
  uncertain:
    "There isn't enough evidence yet to pin down why this went wrong. Review the question and explanation once so we can test it properly next time.",
};

function genericContrast(type: ErrorType, a: WrongAnswerFacts): string {
  const chosen = (a.chosen ?? "").trim();
  switch (type) {
    case "time":
      return `Left unanswered — the answer was "${a.correct}".`;
    case "misread":
      return `"${chosen}" answers the question without its flip word; "${a.correct}" answers the question as written.`;
    case "guess":
      return `Guessed "${chosen || "an option"}"; the answer is "${a.correct}".`;
    default:
      return `You chose "${chosen || "nothing"}"; the answer is "${a.correct}". Find the first step where the two part ways.`;
  }
}

export function repairFor(match: MistakeMatch, a: WrongAnswerFacts): Repair {
  if (match.kind === "catalogue") {
    const e = match.entry;
    return {
      reteach: e.remediation,
      contrast: `Not: "${e.belief}" ${e.whyWrong}`,
      check: e.check,
      unverified: false,
    };
  }
  if (match.kind === "provisional") {
    return { reteach: match.label.reteach, contrast: match.label.contrast, unverified: true };
  }
  return {
    reteach: GENERIC_RETEACH[match.errorType],
    contrast: genericContrast(match.errorType, a),
    unverified: true,
  };
}

/* ── What Today shows ────────────────────────────────────────────────────── */

/** A provisional label is one sighting's guess. It is shown as a named
 *  pattern only once the same label has been seen twice. */
export function isNamedPattern(m: { provisional?: boolean; timesObserved: number }): boolean {
  return !m.provisional || m.timesObserved >= 2;
}

/** Open and never repaired: Today offers the repair. */
export function needsRepair(m: Misconception): boolean {
  return m.status !== "resolved" && !m.repairedAt;
}

/** Repaired, not yet confirmed, and the retest date has come. */
export function retestsDue(ms: readonly Misconception[], now: Date): Misconception[] {
  return ms.filter(
    (m) =>
      m.status !== "resolved" &&
      !!m.repairedAt &&
      !!m.retestDueAt &&
      new Date(m.retestDueAt).getTime() <= now.getTime(),
  );
}

const ERROR_TYPE_LABEL: Record<string, string> = {
  concept: "Gap in the idea",
  misread: "Misread question",
  calculation: "Calculation slip",
  time: "Ran out of time",
  memory: "Recall slip",
  method: "Method slip",
  incomplete: "Incomplete answer",
  guess: "Low-confidence guess",
  uncertain: "Needs review",
};

export type MistakeLifecycleStage =
  | "reappeared"
  | "resolved"
  | "check_back_ready"
  | "awaiting_revisit"
  | "improving"
  | "needs_explanation"
  | "newly_identified";

export const LIFECYCLE_STAGE_LABEL: Record<MistakeLifecycleStage, string> = {
  reappeared: "Reappeared",
  resolved: "Resolved",
  check_back_ready: "Check-back ready",
  awaiting_revisit: "Awaiting revisit",
  improving: "Improving",
  needs_explanation: "Needs explanation",
  newly_identified: "Newly identified",
};

export function mistakeLifecycleStage(m: Misconception, now: Date): MistakeLifecycleStage {
  if (m.status === "resolved") return "resolved";
  if ((m.reappearedCount ?? 0) > 0 && !m.repairedAt) return "reappeared";
  if (m.repairedAt && m.retestDueAt) {
    return new Date(m.retestDueAt).getTime() <= now.getTime()
      ? "check_back_ready"
      : "awaiting_revisit";
  }
  if (m.status === "improving") return "improving";
  if (m.timesObserved >= 2) return "needs_explanation";
  return "newly_identified";
}

/** What a row is called. A provisional AI label seen once is a guess, so it
 *  isn't presented as a named pattern until it has been seen twice. */
export function mistakeTitle(m: Misconception): string {
  if (!isNamedPattern(m)) return m.subject ? `A ${m.subject} question you missed` : "A question you missed";
  if (m.errorType) return `${ERROR_TYPE_LABEL[m.errorType] ?? "Mistake"}: ${m.concept}`;
  return m.concept;
}
