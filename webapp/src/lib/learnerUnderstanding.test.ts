import { describe, expect, it } from "vitest";
import type { QuizAttempt } from "../api/types";
import type { Misconception } from "./misconceptions";
import { buildLearnerUnderstanding } from "./learnerUnderstanding";

const NOW = new Date("2026-12-05T12:00:00Z");

function attempt(
  id: string,
  items: Array<{
    topic: string;
    correct: boolean;
    ref?: string;
    kind?: "recall" | "apply";
    confidence?: "sure" | "unsure" | "guess";
  }>,
  createdAt: string,
): QuizAttempt {
  return {
    id,
    user_id: "u1",
    quiz_id: "q1",
    score: items.filter((i) => i.correct).length,
    total: items.length,
    answers_json: items.map((i, idx) => ({
      questionId: idx,
      chosenIndex: i.correct ? 0 : 1,
      topic: i.topic,
      correct: i.correct,
      ref: i.ref ?? `${i.topic}-${idx}`,
      kind: i.kind ?? "recall",
      confidence: i.confidence ?? "sure",
      verified: true,
      options: 4,
    })),
    weak_topics: [],
    created_at: createdAt,
  };
}

function misc(overrides: Partial<Misconception> = {}): Misconception {
  return {
    id: "m1",
    subject: "Maths",
    concept: "Equivalent fractions",
    conceptKey: "equivalent fractions",
    summary: "Adds numerator and denominator",
    status: "open",
    severity: "moderate",
    originTool: "quiz",
    timesObserved: 1,
    timesCorrected: 0,
    firstSeenAt: "2026-12-01T10:00:00Z",
    lastSeenAt: "2026-12-02T10:00:00Z",
    resolvedAt: null,
    repairedAt: null,
    retestDueAt: null,
    reappearedCount: 0,
    ...overrides,
  };
}

describe("buildLearnerUnderstanding", () => {
  it("reports insufficient_evidence for a single answer without over-claiming mastery or failure", () => {
    const oneRight = buildLearnerUnderstanding({
      quizAttempts: [
        attempt("a1", [{ topic: "Osmosis", correct: true, ref: "o1" }], "2026-12-04T10:00:00Z"),
      ],
      now: NOW,
    });
    expect(oneRight).toHaveLength(1);
    expect(oneRight[0].state).toBe("insufficient_evidence");
    expect(oneRight[0].confidence).toBe("insufficient");
    expect(oneRight[0].readyForChallenge).toBe(false);

    const oneWrong = buildLearnerUnderstanding({
      quizAttempts: [
        attempt("a2", [{ topic: "Mitosis", correct: false, ref: "m1" }], "2026-12-04T10:00:00Z"),
      ],
      now: NOW,
    });
    expect(oneWrong[0].state).toBe("insufficient_evidence");
    expect(oneWrong[0].evidence[0]).toMatch(/only 1 checked answer/i);
  });

  it("recognizes demonstrated mastery only after multi-day verified evidence including application", () => {
    const res = buildLearnerUnderstanding({
      quizAttempts: [
        attempt(
          "a1",
          [
            { topic: "Simultaneous equations", correct: true, ref: "s1", kind: "recall" },
            { topic: "Simultaneous equations", correct: true, ref: "s2", kind: "apply" },
          ],
          "2026-12-01T10:00:00Z",
        ),
        attempt(
          "a2",
          [
            { topic: "Simultaneous equations", correct: true, ref: "s3", kind: "apply" },
            { topic: "Simultaneous equations", correct: true, ref: "s4", kind: "recall" },
          ],
          "2026-12-04T10:00:00Z",
        ),
      ],
      now: NOW,
    });
    expect(res[0].state).toBe("demonstrated");
    expect(res[0].confidence).toBe("high");
    expect(res[0].readyForChallenge).toBe(true);
    expect(res[0].evidence.some((e) => e.includes("2 different days"))).toBe(true);
  });

  it("classifies repeated and reappeared misconceptions as not_yet_understood with factual evidence", () => {
    const res = buildLearnerUnderstanding({
      misconceptions: [
        misc({ timesObserved: 2, reappearedCount: 1 }),
      ],
      now: NOW,
    });
    expect(res[0].state).toBe("not_yet_understood");
    expect(res[0].reappearedMisconceptions).toBe(1);
    expect(res[0].readyForChallenge).toBe(false);
    expect(res[0].evidence.some((e) => e.includes("reappeared"))).toBe(true);
  });

  it("detects improvement over time", () => {
    const res = buildLearnerUnderstanding({
      quizAttempts: [
        attempt(
          "a1",
          [
            { topic: "Quadratics", correct: false, ref: "q1" },
            { topic: "Quadratics", correct: false, ref: "q2" },
          ],
          "2026-12-01T10:00:00Z",
        ),
        attempt(
          "a2",
          [
            { topic: "Quadratics", correct: true, ref: "q3" },
            { topic: "Quadratics", correct: true, ref: "q4" },
          ],
          "2026-12-04T10:00:00Z",
        ),
      ],
      now: NOW,
    });
    expect(res[0].trend).toBe("improving");
    expect(res[0].state).toBe("improving");
  });

  it("flags previously secure topics after a long practice gap as at_risk_of_forgetting", () => {
    const res = buildLearnerUnderstanding({
      quizAttempts: [
        attempt(
          "a1",
          [
            { topic: "Enzymes", correct: true, ref: "e1", kind: "recall" },
            { topic: "Enzymes", correct: true, ref: "e2", kind: "apply" },
          ],
          "2026-11-10T10:00:00Z",
        ),
        attempt(
          "a2",
          [{ topic: "Enzymes", correct: true, ref: "e3", kind: "apply" }],
          "2026-11-12T10:00:00Z",
        ),
      ],
      now: NOW,
    });
    expect(res[0].state).toBe("at_risk_of_forgetting");
    expect(res[0].daysSincePractice).toBeGreaterThanOrEqual(20);
  });

  it("applies smaller mastery penalty to an improving misconception than an un-repaired repeated one", () => {
    const baseAttempts = [
      attempt(
        "a1",
        [
          { topic: "Equivalent fractions", correct: true, ref: "f1" },
          { topic: "Equivalent fractions", correct: true, ref: "f2" },
        ],
        "2026-12-03T10:00:00Z",
      ),
    ];
    const improvingRes = buildLearnerUnderstanding({
      quizAttempts: baseAttempts,
      misconceptions: [
        misc({
          timesObserved: 1,
          timesCorrected: 1,
          repairedAt: "2026-12-04T10:00:00Z",
          retestDueAt: "2026-12-06T10:00:00Z",
        }),
      ],
      now: NOW,
    });
    const repeatedRes = buildLearnerUnderstanding({
      quizAttempts: baseAttempts,
      misconceptions: [misc({ timesObserved: 2, timesCorrected: 0 })],
      now: NOW,
    });
    expect(improvingRes[0].mastery).toBeGreaterThan(repeatedRes[0].mastery);
  });
});
