import { describe, expect, it } from "vitest";
import { recommendDifficulty, resolveDifficulty } from "./adaptiveDifficulty";
import type { TopicUnderstanding } from "./learnerUnderstanding";

function topic(overrides: Partial<TopicUnderstanding> = {}): TopicUnderstanding {
  return {
    key: "algebra",
    label: "Algebra",
    subject: "Maths",
    mastery: 0.6,
    confidence: "moderate",
    state: "partially_understood",
    recentAccuracy: 0.6,
    trend: "stable",
    consistency: 0.7,
    daysSincePractice: 2,
    fading: false,
    repeatedMisconceptions: 0,
    reappearedMisconceptions: 0,
    hasActiveMisconception: false,
    dueCheckBackId: null,
    readyForChallenge: false,
    attemptsCount: 4,
    rightDays: 2,
    evidence: ["3 of 5 recent answers right"],
    ...overrides,
  };
}

describe("adaptiveDifficulty", () => {
  it("steps up gradually and never jumps straight from foundation to exam_style", () => {
    const strong = topic({
      state: "demonstrated",
      mastery: 0.9,
      readyForChallenge: true,
    });
    const step1 = recommendDifficulty({
      understanding: strong,
      currentDifficulty: "foundation",
      hasUpcomingExam: true,
    });
    expect(step1.recommended).toBe("standard");

    const step2 = recommendDifficulty({
      understanding: strong,
      currentDifficulty: "standard",
      hasUpcomingExam: true,
    });
    expect(step2.recommended).toBe("challenging");

    const step3 = recommendDifficulty({
      understanding: strong,
      currentDifficulty: "challenging",
      hasUpcomingExam: true,
    });
    expect(step3.recommended).toBe("exam_style");
    expect(step3.preset).toBe("traps");
  });

  it("steps down toward foundation when misconceptions reappear or understanding is weak", () => {
    const weak = topic({
      state: "not_yet_understood",
      mastery: 0.3,
      reappearedMisconceptions: 1,
      hasActiveMisconception: true,
    });
    const fromChallenging = recommendDifficulty({
      understanding: weak,
      currentDifficulty: "challenging",
    });
    expect(fromChallenging.recommended).toBe("standard");

    const fromStandard = recommendDifficulty({
      understanding: weak,
      currentDifficulty: "standard",
    });
    expect(fromStandard.recommended).toBe("foundation");
    expect(fromStandard.quizDifficulty).toBe("Easy");
  });

  it("holds at standard when right answers were mostly guesses", () => {
    const rec = recommendDifficulty({
      understanding: topic({ state: "demonstrated", readyForChallenge: true }),
      recentConfidences: ["guess", "guess", "certain"],
    });
    expect(rec.recommended).toBe("standard");
  });

  it("recommends mixed retrieval for fading topics", () => {
    const rec = recommendDifficulty({
      understanding: topic({ state: "at_risk_of_forgetting", fading: true }),
    });
    expect(rec.recommended).toBe("mixed");
  });

  it("always respects student difficulty overrides", () => {
    const rec = recommendDifficulty({
      understanding: topic({ state: "not_yet_understood" }),
    });
    const resolved = resolveDifficulty("challenging", rec);
    expect(resolved.active).toBe("challenging");
    expect(resolved.quizDifficulty).toBe("Hard");
    expect(resolved.overridden).toBe(true);
  });
});
