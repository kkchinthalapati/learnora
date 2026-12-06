/* Next Best Learning Action & Personal Learning Feed (Phase 4).
 *
 * Combines TopicUnderstanding (learnerUnderstanding.ts), Phase 3 Misconception
 * lifecycle & scheduled check-backs (mistakeLoop.ts), flashcards due, exams,
 * tasks (to avoid duplicate open tasks), and available study minutes to decide
 * what the student should do next and explain why from actual evidence. */

import type { Exam, Task } from "../api/types";
import { checkBackHref } from "./checkBack";
import { localDateStr } from "./date";
import type { Misconception } from "./misconceptions";
import { mistakeLifecycleStage, retestsDue } from "./mistakeLoop";
import { daysUntil } from "./quizForecast";
import { newSessionHref } from "./sessionModes";
import {
  recommendDifficulty,
  type PracticeDifficulty,
} from "./adaptiveDifficulty";
import {
  canonicalTopicKey,
  normaliseTopicKey,
  resolveTopicKeyForConcept,
} from "./topicKey";
import type { TopicUnderstanding } from "./learnerUnderstanding";

export type NextActionKind =
  | "complete_check_back"
  | "revisit_misconception"
  | "revisit_explanation"
  | "revise_material"
  | "targeted_practice"
  | "practise_concept"
  | "harder_challenge"
  | "learn_from_scratch"
  | "switch_subject_or_break";

export interface NextBestAction {
  kind: NextActionKind;
  title: string;
  why: string;
  href: string;
  estimatedMinutes: number;
  topic?: string;
  subject?: string | null;
  misconceptionId?: string;
  difficulty?: PracticeDifficulty;
  evidence: string[];
}

export interface FeedTopicItem {
  key: string;
  label: string;
  subject: string | null;
  why: string;
  href: string;
  evidence: string[];
  estimatedMinutes: number;
  misconceptionId?: string;
  hasOpenTask?: boolean;
  difficulty?: PracticeDifficulty;
}

export interface LearningFeed {
  hasEnoughData: boolean;
  nextBestAction: NextBestAction | null;
  needsAttention: FeedTopicItem[];
  dueForRevision: FeedTopicItem[];
  readyForChallenge: FeedTopicItem[];
  recentImprovement: FeedTopicItem[];
}

const RESOLVED_VERIFY_DAYS = 14;

export function buildLearningFeed(input: {
  understanding: readonly TopicUnderstanding[];
  misconceptions: readonly Misconception[];
  dueCards?: number;
  exams?: readonly Pick<Exam, "exam_name" | "exam_date">[];
  tasks?: readonly Pick<Task, "is_done" | "misconception_id">[];
  availableMinutes?: number | null;
  recentSessionMinutes?: number;
  now?: Date;
}): LearningFeed {
  const {
    understanding,
    misconceptions,
    dueCards = 0,
    exams = [],
    tasks = [],
    availableMinutes = null,
    recentSessionMinutes = 0,
    now = new Date(),
  } = input;

  const today = localDateStr(now);
  const upcomingExams = exams
    .filter((e) => e.exam_date >= today)
    .sort((a, b) => a.exam_date.localeCompare(b.exam_date));
  const nextExam = upcomingExams[0] ?? null;
  const nextExamDays = nextExam ? daysUntil(nextExam.exam_date, today) : null;
  const hasUpcomingExam = nextExamDays !== null && nextExamDays <= 28;

  const openTaskMisconceptionIds = new Set(
    tasks
      .filter((t) => !t.is_done && t.misconception_id)
      .map((t) => t.misconception_id as string),
  );

  const dueCheckBacks = retestsDue(misconceptions, now).sort(
    (a, b) => (b.reappearedCount ?? 0) - (a.reappearedCount ?? 0),
  );
  const byKey = new Map(understanding.map((u) => [u.key, u]));
  const topicForMisconception = (m: Misconception): TopicUnderstanding | undefined => {
    const resolved = resolveTopicKeyForConcept(m.concept, m.conceptKey, understanding);
    return resolved ? byKey.get(resolved) : undefined;
  };
  const fallbackKeyForMisconception = (m: Misconception): string =>
    canonicalTopicKey(m.concept) ||
    canonicalTopicKey(m.conceptKey) ||
    normaliseTopicKey(m.conceptKey || m.concept);

  // 1. Due for revision: due check-backs + fading topics + resolved misconceptions >14d old
  const dueForRevision: FeedTopicItem[] = [];
  for (const m of dueCheckBacks) {
    const u = topicForMisconception(m);
    dueForRevision.push({
      key: u?.key ?? fallbackKeyForMisconception(m),
      label: m.concept,
      subject: m.subject ?? null,
      why:
        (m.reappearedCount ?? 0) > 0
          ? `This misconception reappeared earlier — check whether your fix has stuck.`
          : `You repaired ${m.concept} recently. A quick 1-question check-back confirms it stuck.`,
      href: checkBackHref(m.id),
      evidence: [
        m.repairedAt
          ? `Repaired ${Math.max(1, Math.floor((now.getTime() - new Date(m.repairedAt).getTime()) / 86_400_000))} days ago`
          : "Check-back due now",
      ],
      estimatedMinutes: 3,
      misconceptionId: m.id,
      hasOpenTask: openTaskMisconceptionIds.has(m.id),
    });
  }

  for (const u of understanding) {
    if (u.state === "at_risk_of_forgetting" && !u.dueCheckBackId) {
      dueForRevision.push({
        key: u.key,
        label: u.label,
        subject: u.subject,
        why:
          u.daysSincePractice !== null
            ? `You haven't practised ${u.label} for ${u.daysSincePractice} days. A short retrieval session will keep it fresh.`
            : `${u.label} is starting to slip. A quick recall check will reinforce it.`,
        href: newSessionHref("recall", { topic: u.label, minutes: 10 }),
        evidence: u.evidence,
        estimatedMinutes: 10,
        difficulty: "mixed",
      });
    }
  }

  // Previously resolved misconceptions older than 14 days without recent practice
  for (const m of misconceptions) {
    if (m.status !== "resolved" || !m.resolvedAt) continue;
    const daysResolved = Math.floor(
      (now.getTime() - new Date(m.resolvedAt).getTime()) / 86_400_000,
    );
    if (daysResolved < RESOLVED_VERIFY_DAYS) continue;
    const u = topicForMisconception(m);
    if (u && u.daysSincePractice !== null && u.daysSincePractice < RESOLVED_VERIFY_DAYS) {
      continue;
    }
    const resolvedKey = u?.key ?? fallbackKeyForMisconception(m);
    if (
      !dueForRevision.some(
        (d) => d.key === resolvedKey || d.label.toLowerCase() === m.concept.toLowerCase(),
      )
    ) {
      dueForRevision.push({
        key: resolvedKey,
        label: m.concept,
        subject: m.subject ?? null,
        why: `You resolved ${m.concept} ${daysResolved} days ago — a short check confirms it is still solid.`,
        href: newSessionHref("recall", { topic: m.concept, minutes: 8 }),
        evidence: [`Resolved ${daysResolved} days ago`],
        estimatedMinutes: 8,
      });
    }
  }

  // 2. Needs attention: not_yet_understood or active/reappeared misconceptions
  const needsAttention: FeedTopicItem[] = [];
  const attentionCandidates = understanding
    .filter(
      (u) =>
        !u.dueCheckBackId &&
        (u.state === "not_yet_understood" ||
          (u.state === "partially_understood" && u.hasActiveMisconception)),
    )
    .sort((a, b) => {
      if (b.reappearedMisconceptions !== a.reappearedMisconceptions) {
        return b.reappearedMisconceptions - a.reappearedMisconceptions;
      }
      if (b.repeatedMisconceptions !== a.repeatedMisconceptions) {
        return b.repeatedMisconceptions - a.repeatedMisconceptions;
      }
      return a.mastery - b.mastery;
    });

  for (const u of attentionCandidates) {
    const activeM = misconceptions.find(
      (m) =>
        m.status !== "resolved" &&
        (topicForMisconception(m)?.key === u.key ||
          fallbackKeyForMisconception(m) === u.key),
    );
    const diff = recommendDifficulty({
      understanding: u,
      hasUpcomingExam,
    });
    const stage = activeM ? mistakeLifecycleStage(activeM, now) : null;
    const needsExplain =
      u.reappearedMisconceptions > 0 ||
      u.repeatedMisconceptions > 0 ||
      stage === "needs_explanation" ||
      u.mastery < 0.4;
    needsAttention.push({
      key: u.key,
      label: u.label,
      subject: u.subject,
      why: needsExplain
        ? `${u.evidence[0] ?? "Recent attempts show a recurring gap."} Revisit the core idea before drilling more questions.`
        : `${u.evidence[0] ?? "Partially understood so far."} Targeted practice will help solidify it.`,
      href: newSessionHref(needsExplain ? "explain" : "practice", {
        topic: u.label,
        misconception: activeM?.id,
        difficulty: diff.recommended,
        minutes: availableMinutes && availableMinutes < 15 ? availableMinutes : 12,
      }),
      evidence: u.evidence,
      estimatedMinutes: 12,
      misconceptionId: activeM?.id,
      hasOpenTask: activeM ? openTaskMisconceptionIds.has(activeM.id) : false,
      difficulty: diff.recommended,
    });
  }

  // 3. Ready for a challenge
  const readyForChallenge: FeedTopicItem[] = understanding
    .filter((u) => u.readyForChallenge)
    .map((u) => {
      const diff = recommendDifficulty({
        understanding: u,
        hasUpcomingExam,
      });
      return {
        key: u.key,
        label: u.label,
        subject: u.subject,
        why: diff.reason,
        href: newSessionHref("practice", {
          topic: u.label,
          difficulty: diff.recommended,
          preset: diff.preset,
          minutes: 15,
        }),
        evidence: u.evidence,
        estimatedMinutes: 15,
        difficulty: diff.recommended,
      };
    });

  // 4. Recent improvement
  const recentImprovement: FeedTopicItem[] = understanding
    .filter((u) => u.state === "improving" || u.trend === "improving")
    .map((u) => ({
      key: u.key,
      label: u.label,
      subject: u.subject,
      why: `Your accuracy on ${u.label} is trending up across recent attempts.`,
      href: newSessionHref("practice", {
        topic: u.label,
        difficulty: "standard",
        minutes: 10,
      }),
      evidence: u.evidence,
      estimatedMinutes: 10,
      difficulty: "standard" as PracticeDifficulty,
    }));

  // 5. Select single Next Best Action by educational priority
  let nextBestAction: NextBestAction | null = null;

  if (dueCheckBacks.length > 0) {
    const topCb = dueCheckBacks[0];
    nextBestAction = {
      kind: "complete_check_back",
      title: `Check back on ${topCb.concept}`,
      why:
        (topCb.reappearedCount ?? 0) > 0
          ? "This misconception returned after an earlier fix. A 1-question check-back tests whether it has stuck."
          : "You repaired this mistake earlier. Completing the scheduled check-back verifies it has stuck.",
      href: checkBackHref(topCb.id),
      estimatedMinutes: 3,
      topic: topCb.concept,
      subject: topCb.subject ?? null,
      misconceptionId: topCb.id,
      evidence: [
        topCb.repairedAt
          ? "Scheduled check-back is ready now"
          : "Due for verification",
      ],
    };
  } else if (needsAttention.length > 0) {
    const top = needsAttention[0];
    const u = byKey.get(top.key);
    const hasRepeated = Boolean(
      u && (u.repeatedMisconceptions > 0 || u.reappearedMisconceptions > 0),
    );
    nextBestAction = {
      kind: hasRepeated
        ? "revisit_misconception"
        : u && u.mastery < 0.4
          ? "revisit_explanation"
          : "targeted_practice",
      title: hasRepeated
        ? `Clear up ${top.label}`
        : u && u.mastery < 0.4
          ? `Revisit ${top.label} step by step`
          : `Practise ${top.label}`,
      why: top.why,
      href: top.href,
      estimatedMinutes: top.estimatedMinutes,
      topic: top.label,
      subject: top.subject,
      misconceptionId: top.misconceptionId,
      difficulty: top.difficulty,
      evidence: top.evidence,
    };
  } else if (dueForRevision.length > 0 || dueCards > 0) {
    if (dueForRevision.length > 0) {
      const top = dueForRevision[0];
      nextBestAction = {
        kind: "revise_material",
        title: `Quick revision on ${top.label}`,
        why: top.why,
        href: top.href,
        estimatedMinutes: top.estimatedMinutes,
        topic: top.label,
        subject: top.subject,
        difficulty: top.difficulty,
        evidence: top.evidence,
      };
    } else {
      nextBestAction = {
        kind: "revise_material",
        title: `Review ${dueCards} due ${dueCards === 1 ? "card" : "cards"}`,
        why: "Your spaced-repetition cards are due now. Short retrieval keeps older topics from fading.",
        href: "/review/daily-drill",
        estimatedMinutes: Math.min(15, Math.max(5, Math.ceil(dueCards * 0.5))),
        evidence: [`${dueCards} flashcards due today`],
      };
    }
  } else if (recentImprovement.length > 0) {
    const top = recentImprovement[0];
    nextBestAction = {
      kind: "practise_concept",
      title: `Build on ${top.label}`,
      why: top.why,
      href: top.href,
      estimatedMinutes: top.estimatedMinutes,
      topic: top.label,
      subject: top.subject,
      difficulty: top.difficulty,
      evidence: top.evidence,
    };
  } else if (readyForChallenge.length > 0) {
    if (recentSessionMinutes >= 90) {
      nextBestAction = {
        kind: "switch_subject_or_break",
        title: "Take a short break before your next block",
        why: `You've logged ${recentSessionMinutes} minutes today. A short break helps consolidation before a harder set.`,
        href: "/study",
        estimatedMinutes: 10,
        evidence: [`${recentSessionMinutes} minutes studied recently`],
      };
    } else {
      const top = readyForChallenge[0];
      nextBestAction = {
        kind: "harder_challenge",
        title: `Challenge yourself on ${top.label}`,
        why: top.why,
        href: top.href,
        estimatedMinutes: top.estimatedMinutes,
        topic: top.label,
        subject: top.subject,
        difficulty: top.difficulty,
        evidence: top.evidence,
      };
    }
  }

  const hasEnoughData =
    nextBestAction !== null ||
    understanding.some((u) => u.state !== "insufficient_evidence") ||
    misconceptions.length > 0 ||
    dueCards > 0;

  return {
    hasEnoughData,
    nextBestAction,
    needsAttention: needsAttention.slice(0, 4),
    dueForRevision: dueForRevision.slice(0, 4),
    readyForChallenge: readyForChallenge.slice(0, 3),
    recentImprovement: recentImprovement.slice(0, 3),
  };
}
