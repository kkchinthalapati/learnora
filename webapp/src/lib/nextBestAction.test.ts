import { describe, expect, it } from "vitest";
import { buildLearningFeed } from "./nextBestAction";
import type { TopicUnderstanding } from "./learnerUnderstanding";
import type { Misconception } from "./misconceptions";

const NOW = new Date("2026-12-05T12:00:00Z");

function topic(overrides: Partial<TopicUnderstanding> = {}): TopicUnderstanding {
  return {
    key: "fractions",
    label: "Equivalent fractions",
    subject: "Maths",
    mastery: 0.5,
    confidence: "moderate",
    state: "partially_understood",
    recentAccuracy: 0.5,
    trend: "stable",
    consistency: 0.6,
    daysSincePractice: 3,
    fading: false,
    repeatedMisconceptions: 0,
    reappearedMisconceptions: 0,
    hasActiveMisconception: false,
    dueCheckBackId: null,
    readyForChallenge: false,
    attemptsCount: 3,
    rightDays: 1,
    evidence: ["2 of 3 recent answers right"],
    ...overrides,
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

describe("buildLearningFeed", () => {
  it("returns hasEnoughData=false and no fabricated actions when evidence is insufficient", () => {
    const feed = buildLearningFeed({
      understanding: [topic({ state: "insufficient_evidence", confidence: "insufficient" })],
      misconceptions: [],
      dueCards: 0,
      now: NOW,
    });
    expect(feed.hasEnoughData).toBe(false);
    expect(feed.nextBestAction).toBeNull();
  });

  it("prioritises scheduled check-backs and flags existing open tasks to prevent duplicates", () => {
    const dueMisc = misc({
      id: "m-due",
      repairedAt: "2026-12-01T10:00:00Z",
      retestDueAt: "2026-12-03T10:00:00Z",
    });
    const feed = buildLearningFeed({
      understanding: [topic({ dueCheckBackId: "m-due" })],
      misconceptions: [dueMisc],
      tasks: [{ is_done: false, misconception_id: "m-due" }],
      now: NOW,
    });
    expect(feed.nextBestAction?.kind).toBe("complete_check_back");
    expect(feed.nextBestAction?.href).toBe("/check-back/m-due");
    expect(feed.dueForRevision[0].hasOpenTask).toBe(true);
  });

  it("recommends revisiting explanation rather than random quiz for repeated misconceptions", () => {
    const feed = buildLearningFeed({
      understanding: [
        topic({
          state: "not_yet_understood",
          mastery: 0.25,
          repeatedMisconceptions: 1,
          hasActiveMisconception: true,
        }),
      ],
      misconceptions: [misc({ timesObserved: 2 })],
      now: NOW,
    });
    expect(feed.nextBestAction?.kind).toBe("revisit_misconception");
    expect(feed.nextBestAction?.href).toContain("mode=explain");
  });

  it("recommends retrieval revision for fading topics and harder challenges for demonstrated topics", () => {
    const fadingFeed = buildLearningFeed({
      understanding: [
        topic({ key: "osmosis", label: "Osmosis", state: "at_risk_of_forgetting", fading: true, daysSincePractice: 18 }),
      ],
      misconceptions: [],
      now: NOW,
    });
    expect(fadingFeed.nextBestAction?.kind).toBe("revise_material");
    expect(fadingFeed.nextBestAction?.href).toContain("mode=recall");

    const challengeFeed = buildLearningFeed({
      understanding: [
        topic({ key: "algebra", label: "Algebra", state: "demonstrated", mastery: 0.92, readyForChallenge: true }),
      ],
      misconceptions: [],
      exams: [{ exam_name: "GCSE Maths", exam_date: "2026-12-20" }],
      now: NOW,
    });
    expect(challengeFeed.nextBestAction?.kind).toBe("harder_challenge");
    expect(challengeFeed.nextBestAction?.difficulty).toBe("exam_style");
    expect(challengeFeed.nextBestAction?.href).toContain("difficulty=exam_style");
  });

  it("prioritises reappeared check-backs over ordinary check-backs and caps lists without overwhelming", () => {
    const overdue = [1, 2, 3, 4, 5].map((n) =>
      misc({
        id: `m-${n}`,
        concept: `Topic ${n}`,
        conceptKey: `topic ${n}`,
        repairedAt: "2026-12-01T10:00:00Z",
        retestDueAt: "2026-12-03T10:00:00Z",
        reappearedCount: n === 4 ? 1 : 0,
      }),
    );
    const feed = buildLearningFeed({
      understanding: [],
      misconceptions: overdue,
      now: NOW,
    });
    expect(feed.nextBestAction?.misconceptionId).toBe("m-4");
    expect(feed.dueForRevision.length).toBeLessThanOrEqual(4);
  });

  it("handles improving, contradictory, and long-session break scenarios sensibly", () => {
    const improving = buildLearningFeed({
      understanding: [topic({ state: "improving", trend: "improving", label: "Quadratics" })],
      misconceptions: [],
      now: NOW,
    });
    expect(improving.nextBestAction?.kind).toBe("practise_concept");
    expect(improving.nextBestAction?.href).toContain("mode=practice");

    const breakFeed = buildLearningFeed({
      understanding: [topic({ state: "demonstrated", readyForChallenge: true })],
      misconceptions: [],
      recentSessionMinutes: 95,
      now: NOW,
    });
    expect(breakFeed.nextBestAction?.kind).toBe("switch_subject_or_break");
  });

  it("preserves misconceptionId links when topic labels and conceptKey differ by filler words, word order, or equivalent name", () => {
    const u = buildLearningFeed({
      understanding: [
        topic({
          key: "conservation of mass",
          label: "Conservation of mass",
          state: "not_yet_understood",
          mastery: 0.3,
          repeatedMisconceptions: 1,
          hasActiveMisconception: true,
        }),
      ],
      misconceptions: [
        misc({
          id: "m-mass-42",
          concept: "Mass conservation",
          conceptKey: "conservation mass",
          timesObserved: 2,
        }),
      ],
      now: NOW,
    });
    expect(u.needsAttention).toHaveLength(1);
    expect(u.needsAttention[0].misconceptionId).toBe("m-mass-42");
    expect(u.nextBestAction?.misconceptionId).toBe("m-mass-42");
    expect(u.nextBestAction?.href).toContain("misconception=m-mass-42");

    const equiv = buildLearningFeed({
      understanding: [
        topic({
          key: "fractions",
          label: "Equivalent fractions",
          state: "not_yet_understood",
          mastery: 0.35,
          repeatedMisconceptions: 1,
          hasActiveMisconception: true,
        }),
      ],
      misconceptions: [
        misc({
          id: "m-frac-7",
          concept: "Equivalent fractions",
          conceptKey: "equivalent fractions",
          timesObserved: 2,
        }),
      ],
      now: NOW,
    });
    expect(equiv.needsAttention[0].misconceptionId).toBe("m-frac-7");
    expect(equiv.nextBestAction?.misconceptionId).toBe("m-frac-7");
  });
});
