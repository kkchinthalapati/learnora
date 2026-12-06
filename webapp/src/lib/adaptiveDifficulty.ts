/* Adaptive Difficulty (Phase 4).
 *
 * Adjusts practice difficulty gradually from multi-attempt mastery, confidence,
 * and Phase 3 misconception signals while always letting the student override. */

import type { QuizDifficulty } from "../api/aiQuiz";
import type { Confidence } from "../components/learning/options";
import type { TopicUnderstanding } from "./learnerUnderstanding";

export type PracticeDifficulty =
  | "foundation"
  | "standard"
  | "challenging"
  | "mixed"
  | "exam_style";

export const PRACTICE_DIFFICULTIES: readonly PracticeDifficulty[] = [
  "foundation",
  "standard",
  "challenging",
  "mixed",
  "exam_style",
];

export const DIFFICULTY_LABELS: Record<PracticeDifficulty, string> = {
  foundation: "Foundation",
  standard: "Standard",
  challenging: "Challenging",
  mixed: "Mixed topics",
  exam_style: "Exam-style",
};

const LADDER: readonly PracticeDifficulty[] = [
  "foundation",
  "standard",
  "challenging",
  "exam_style",
];

export interface DifficultyRecommendation {
  recommended: PracticeDifficulty;
  quizDifficulty: QuizDifficulty;
  preset?: "traps";
  reason: string;
}

export function isPracticeDifficulty(v: unknown): v is PracticeDifficulty {
  return (
    typeof v === "string" &&
    (PRACTICE_DIFFICULTIES as readonly string[]).includes(v)
  );
}

export function toQuizDifficulty(d: PracticeDifficulty): {
  quizDifficulty: QuizDifficulty;
  preset?: "traps";
} {
  switch (d) {
    case "foundation":
      return { quizDifficulty: "Easy" };
    case "standard":
    case "mixed":
      return { quizDifficulty: "Medium" };
    case "challenging":
      return { quizDifficulty: "Hard" };
    case "exam_style":
      return { quizDifficulty: "Hard", preset: "traps" };
  }
}

function stepToward(
  current: PracticeDifficulty | null | undefined,
  target: PracticeDifficulty,
): PracticeDifficulty {
  if (!current || current === "mixed") return target;
  const curIdx = LADDER.indexOf(current);
  const tgtIdx = LADDER.indexOf(target);
  if (curIdx === -1 || tgtIdx === -1) return target;
  if (tgtIdx > curIdx) return LADDER[Math.min(curIdx + 1, tgtIdx)];
  if (tgtIdx < curIdx) return LADDER[Math.max(curIdx - 1, tgtIdx)];
  return target;
}

export function recommendDifficulty(input: {
  understanding?: TopicUnderstanding | null;
  currentDifficulty?: PracticeDifficulty | null;
  recentConfidences?: readonly (Confidence | null)[];
  hasUpcomingExam?: boolean;
}): DifficultyRecommendation {
  const {
    understanding,
    currentDifficulty,
    recentConfidences = [],
    hasUpcomingExam = false,
  } = input;

  if (!understanding || understanding.state === "insufficient_evidence") {
    const mapped = toQuizDifficulty("standard");
    return {
      recommended: "standard",
      ...mapped,
      reason: "Not enough checked attempts yet, so starting at standard level.",
    };
  }

  const guessHeavy =
    recentConfidences.length >= 2 &&
    recentConfidences.filter((c) => c === "guess").length >=
      Math.ceil(recentConfidences.length / 2);

  let target: PracticeDifficulty = "standard";
  let reason = "Balanced practice to build consistency.";

  if (
    understanding.reappearedMisconceptions > 0 ||
    understanding.state === "not_yet_understood" ||
    (understanding.hasActiveMisconception && understanding.mastery < 0.5)
  ) {
    target = "foundation";
    reason =
      understanding.reappearedMisconceptions > 0
        ? "A resolved misconception reappeared — stepping back to foundation problems first."
        : "Recent mistakes show the core idea needs foundation-level practice first.";
  } else if (understanding.state === "at_risk_of_forgetting") {
    const mapped = toQuizDifficulty("mixed");
    return {
      recommended: "mixed",
      ...mapped,
      reason: "Previously secure but fading — mixed-topic retrieval helps it stick.",
    };
  } else if (understanding.readyForChallenge && !guessHeavy) {
    target = hasUpcomingExam ? "exam_style" : "challenging";
    reason = hasUpcomingExam
      ? "Strong, consistent answers with an exam ahead — ready for exam-style questions."
      : "Consistent accuracy across days — ready for more challenging questions.";
  } else if (guessHeavy) {
    target = "standard";
    reason = "Recent right answers were marked as guesses — staying at standard level to solidify.";
  }

  const gradual = stepToward(currentDifficulty, target);
  const mapped = toQuizDifficulty(gradual);
  return {
    recommended: gradual,
    ...mapped,
    reason,
  };
}

/** Respects an explicit student difficulty choice over the recommendation. */
export function resolveDifficulty(
  override: PracticeDifficulty | null | undefined,
  recommendation: DifficultyRecommendation,
): {
  active: PracticeDifficulty;
  quizDifficulty: QuizDifficulty;
  preset?: "traps";
  overridden: boolean;
} {
  if (override) {
    return {
      active: override,
      ...toQuizDifficulty(override),
      overridden: override !== recommendation.recommended,
    };
  }
  return {
    active: recommendation.recommended,
    quizDifficulty: recommendation.quizDifficulty,
    preset: recommendation.preset,
    overridden: false,
  };
}
