/* Learner Understanding Engine (Phase 4).
 *
 * Unifies the existing Bayesian knowledge model (lib/knowledgeModel.ts),
 * normalised question attempts (lib/attempts.ts), and Phase 3 misconception
 * lifecycle (lib/misconceptions.ts + lib/mistakeLoop.ts) into an explainable,
 * evidence-bounded estimate of what a student understands per topic.
 *
 * Design principles:
 *  - Never treat 1 right answer as mastery or 1 wrong answer as topic failure.
 *  - Explicitly represent insufficient evidence rather than fabricating certainty.
 *  - Every state and estimate carries factual `evidence` strings derived from
 *    real attempts, days, and misconception records. */

import type {
  Folder,
  LearningEvent,
  Material,
  Quiz,
  QuizAttempt,
} from "../api/types";
import { collectAttempts, type Attempt } from "./attempts";
import { buildKnowledge, type TopicKnowledge } from "./knowledgeModel";
import type { Misconception } from "./misconceptions";
import { mistakeLifecycleStage } from "./mistakeLoop";
import {
  canonicalTopicKey,
  normaliseTopicKey,
  resolveTopicKeyForConcept,
} from "./topicKey";
import { parseStoredAnswers } from "../views/quiz/quizMeta";

export type MasteryEstimateState =
  | "not_yet_understood"
  | "partially_understood"
  | "improving"
  | "demonstrated"
  | "at_risk_of_forgetting"
  | "insufficient_evidence";

export type EstimateConfidence = "insufficient" | "low" | "moderate" | "high";
export type PerformanceTrend = "improving" | "stable" | "declining" | "insufficient";

export interface TopicUnderstanding {
  key: string;
  label: string;
  subject: string | null;
  /** 0..1 combined mastery estimate. */
  mastery: number;
  confidence: EstimateConfidence;
  state: MasteryEstimateState;
  recentAccuracy: number | null;
  trend: PerformanceTrend;
  /** 0..1 consistency across attempts and distinct days. */
  consistency: number;
  daysSincePractice: number | null;
  fading: boolean;
  repeatedMisconceptions: number;
  reappearedMisconceptions: number;
  hasActiveMisconception: boolean;
  dueCheckBackId: string | null;
  readyForChallenge: boolean;
  attemptsCount: number;
  rightDays: number;
  /** Factual, non-fabricated evidence bullets explaining this estimate. */
  evidence: string[];
}

const DAY_MS = 86_400_000;
const RECENT_WINDOW = 5;
const FADING_GAP_DAYS = 14;

function clamp01(n: number): number {
  return Math.max(0, Math.min(1, n));
}

function titleCase(s: string): string {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

function computeTrend(verified: Attempt[]): {
  recentAccuracy: number | null;
  trend: PerformanceTrend;
  consistency: number;
} {
  if (verified.length === 0) {
    return { recentAccuracy: null, trend: "insufficient", consistency: 0 };
  }
  const recent = verified.slice(-RECENT_WINDOW);
  const recentCorrect = recent.filter((a) => a.correct).length;
  const recentAccuracy = recentCorrect / recent.length;

  // Consistency blends accuracy stability with distinct-day spread.
  const mean = verified.filter((a) => a.correct).length / verified.length;
  const variance =
    verified.reduce((acc, a) => acc + ((a.correct ? 1 : 0) - mean) ** 2, 0) /
    verified.length;
  const consistency = clamp01(1 - variance * 2);

  if (verified.length < 4) {
    return { recentAccuracy, trend: "insufficient", consistency };
  }
  const mid = Math.floor(verified.length / 2);
  const earlier = verified.slice(0, mid);
  const later = verified.slice(mid);
  const earlierAcc = earlier.filter((a) => a.correct).length / earlier.length;
  const laterAcc = later.filter((a) => a.correct).length / later.length;
  const delta = laterAcc - earlierAcc;
  const trend: PerformanceTrend =
    delta >= 0.15 ? "improving" : delta <= -0.15 ? "declining" : "stable";
  return { recentAccuracy, trend, consistency };
}

function estimateConfidence(
  k: TopicKnowledge | undefined,
  misconceptions: readonly Misconception[],
): EstimateConfidence {
  const counted = k?.counted ?? 0;
  const mEvidence = misconceptions.reduce((acc, m) => acc + m.timesObserved, 0);
  const totalSignals = counted + mEvidence;
  if (totalSignals < 2) return "insufficient";
  if (counted >= 4 && (k?.rightDays ?? 0) >= 2) return "high";
  if (totalSignals >= 3) return "moderate";
  return "low";
}

function classifyState(params: {
  k: TopicKnowledge | undefined;
  confidence: EstimateConfidence;
  mastery: number;
  trend: PerformanceTrend;
  daysSincePractice: number | null;
  fading: boolean;
  activeMisconceptions: readonly Misconception[];
  improvingMisconceptions: readonly Misconception[];
  reappearedCount: number;
}): MasteryEstimateState {
  const {
    k,
    confidence,
    mastery,
    trend,
    daysSincePractice,
    fading,
    activeMisconceptions,
    improvingMisconceptions,
    reappearedCount,
  } = params;

  const counted = k?.counted ?? 0;
  if (
    confidence === "insufficient" &&
    activeMisconceptions.length === 0 &&
    improvingMisconceptions.length === 0
  ) {
    return "insufficient_evidence";
  }

  if (reappearedCount > 0) {
    return "not_yet_understood";
  }

  if (
    activeMisconceptions.some((m) => m.timesObserved >= 2) ||
    (counted >= 2 && mastery < 0.35 && trend !== "improving")
  ) {
    return "not_yet_understood";
  }

  if (
    fading ||
    ((k?.status === "secure" || ((k?.rightItems ?? 0) >= 3 && (k?.rightDays ?? 0) >= 2 && activeMisconceptions.length === 0)) &&
      daysSincePractice !== null &&
      daysSincePractice >= FADING_GAP_DAYS)
  ) {
    return "at_risk_of_forgetting";
  }

  if (
    k?.status === "secure" &&
    mastery >= 0.8 &&
    activeMisconceptions.length === 0
  ) {
    return "demonstrated";
  }

  if (
    trend === "improving" ||
    improvingMisconceptions.length > 0 ||
    (activeMisconceptions.length > 0 &&
      activeMisconceptions.some((m) => m.timesCorrected > 0))
  ) {
    return "improving";
  }

  if (counted >= 2 || activeMisconceptions.length > 0) {
    return "partially_understood";
  }

  return "insufficient_evidence";
}

function buildEvidence(params: {
  verified: readonly Attempt[];
  k: TopicKnowledge | undefined;
  daysSincePractice: number | null;
  fading: boolean;
  activeMisconceptions: readonly Misconception[];
  reappearedCount: number;
  state: MasteryEstimateState;
}): string[] {
  const {
    verified,
    k,
    daysSincePractice,
    fading,
    activeMisconceptions,
    reappearedCount,
    state,
  } = params;
  const out: string[] = [];

  if (state === "insufficient_evidence") {
    out.push(
      verified.length === 0
        ? "No checked answers recorded yet."
        : `Only ${verified.length} checked answer so far — more evidence needed.`,
    );
    return out;
  }

  if (verified.length > 0) {
    const recent = verified.slice(-RECENT_WINDOW);
    const right = recent.filter((a) => a.correct).length;
    out.push(
      `${right} of ${recent.length} recent ${recent.length === 1 ? "answer" : "answers"} right`,
    );
  }
  if ((k?.rightDays ?? 0) >= 2) {
    out.push(`Checked across ${k!.rightDays} different days`);
  }
  if (reappearedCount > 0) {
    out.push(
      `A previously resolved misconception reappeared (${reappearedCount}x)`,
    );
  } else if (activeMisconceptions.length > 0) {
    const top = activeMisconceptions[0];
    out.push(
      top.timesObserved >= 2
        ? `Repeated mistake on ${top.concept} (${top.timesObserved} times)`
        : `Open misconception on ${top.concept}`,
    );
  }
  if (
    (fading || (daysSincePractice !== null && daysSincePractice >= FADING_GAP_DAYS)) &&
    daysSincePractice !== null
  ) {
    out.push(`Not practised for ${daysSincePractice} days`);
  }
  return out;
}

export function buildLearnerUnderstanding(input: {
  quizAttempts?: readonly QuizAttempt[];
  quizzes?: readonly Pick<Quiz, "id" | "folder_id" | "material_id">[];
  events?: readonly LearningEvent[];
  materials?: readonly Pick<Material, "id" | "folder_id">[];
  folders?: readonly Pick<Folder, "id" | "name">[];
  misconceptions?: readonly Misconception[];
  now?: Date;
}): TopicUnderstanding[] {
  const {
    quizAttempts = [],
    quizzes = [],
    events = [],
    materials = [],
    folders = [],
    misconceptions = [],
    now = new Date(),
  } = input;

  const attempts = collectAttempts(quizAttempts, events);
  const knowledgeByKey = buildKnowledge(attempts, now);

  // Map topic key -> display label & subject folder
  const folderById = new Map(folders.map((f) => [f.id, f.name]));
  const folderOfMaterial = new Map(materials.map((m) => [m.id, m.folder_id]));
  const folderOfQuiz = new Map(
    quizzes.map((q) => [
      q.id,
      q.folder_id ??
        (q.material_id ? (folderOfMaterial.get(q.material_id) ?? null) : null),
    ]),
  );

  const labels = new Map<string, string>();
  const subjects = new Map<string, string>();
  const verifiedByKey = new Map<string, Attempt[]>();

  for (const qa of quizAttempts) {
    const fId = folderOfQuiz.get(qa.quiz_id) ?? null;
    const fName = fId ? folderById.get(fId) : undefined;
    for (const a of parseStoredAnswers(qa.answers_json)) {
      const key = a.skill ?? (a.topic ? normaliseTopicKey(a.topic) : "");
      if (!key) continue;
      if (a.topic?.trim() && !labels.has(key)) labels.set(key, a.topic.trim());
      if (fName && !subjects.has(key)) subjects.set(key, fName);
    }
  }

  for (const e of events) {
    const items = (e.payload as { items?: unknown })?.items;
    if (!Array.isArray(items)) continue;
    const materialId = (e.payload as { materialId?: unknown }).materialId;
    const fId =
      e.folder_id ??
      (typeof materialId === "string"
        ? (folderOfMaterial.get(materialId) ?? null)
        : null);
    const fName = fId ? folderById.get(fId) : undefined;
    for (const a of parseStoredAnswers(items)) {
      const lbl = a.topic ?? e.topic_key;
      const key = a.skill ?? (lbl ? normaliseTopicKey(lbl) : "");
      if (!key) continue;
      if (lbl?.trim() && !labels.has(key)) labels.set(key, lbl.trim());
      if (fName && !subjects.has(key)) subjects.set(key, fName);
    }
  }

  for (const a of attempts) {
    const tKey = a.skill ?? a.topicKey;
    if (!tKey) continue;
    if (!labels.has(tKey)) labels.set(tKey, titleCase(a.topicKey || tKey));
    if (a.verified) {
      const list = verifiedByKey.get(tKey) ?? [];
      list.push(a);
      verifiedByKey.set(tKey, list);
    }
  }

  const knowledgeCandidates = [...knowledgeByKey.keys()].map((k) => ({
    key: k,
    label: labels.get(k),
  }));

  const misconceptionsByKey = new Map<string, Misconception[]>();
  for (const m of misconceptions) {
    const matchedKey = resolveTopicKeyForConcept(
      m.concept,
      m.conceptKey,
      knowledgeCandidates,
    );
    const key =
      matchedKey ??
      (canonicalTopicKey(m.concept) ||
        canonicalTopicKey(m.conceptKey) ||
        normaliseTopicKey(m.conceptKey || m.concept));
    if (!key) continue;
    if (!labels.has(key) && m.concept) labels.set(key, m.concept);
    if (!subjects.has(key) && m.subject) subjects.set(key, m.subject);
    const list = misconceptionsByKey.get(key) ?? [];
    list.push(m);
    misconceptionsByKey.set(key, list);
  }

  const allKeys = new Set<string>([
    ...knowledgeByKey.keys(),
    ...misconceptionsByKey.keys(),
  ]);

  const results: TopicUnderstanding[] = [];
  for (const key of allKeys) {
    const k = knowledgeByKey.get(key);
    const verified = (verifiedByKey.get(key) ?? []).sort((a, b) =>
      a.occurredAt.localeCompare(b.occurredAt),
    );
    const topicMisconceptions = misconceptionsByKey.get(key) ?? [];
    const activeMisconceptions = topicMisconceptions.filter(
      (m) => m.status !== "resolved",
    );
    const improvingMisconceptions = activeMisconceptions.filter(
      (m) => mistakeLifecycleStage(m, now) === "improving",
    );
    const reappearedCount = topicMisconceptions.reduce(
      (acc, m) => acc + (m.reappearedCount ?? 0),
      0,
    );
    const dueCheckBack =
      activeMisconceptions.find(
        (m) => mistakeLifecycleStage(m, now) === "check_back_ready",
      ) ?? null;

    const { recentAccuracy, trend, consistency } = computeTrend(verified);
    const daysSincePractice = k?.lastAt
      ? Math.max(0, Math.floor((now.getTime() - new Date(k.lastAt).getTime()) / DAY_MS))
      : null;

    // Modulate BKT belief with lifecycle-aware misconception penalty so an
    // active/reappeared misconception isn't overstated as mastered, while an
    // improving (already repaired) misconception carries a smaller penalty.
    const baseMastery = k ? k.p : 0.25;
    let penalty = 0;
    for (const m of activeMisconceptions) {
      if ((m.reappearedCount ?? 0) > 0) penalty += 0.25;
      else if (mistakeLifecycleStage(m, now) === "improving") penalty += 0.05;
      else if (m.timesObserved >= 2) penalty += 0.18;
      else penalty += 0.1;
    }
    if (activeMisconceptions.length === 0 && reappearedCount > 0) {
      penalty = 0.25;
    }
    penalty = Math.min(0.35, penalty);
    const mastery = clamp01(baseMastery - penalty);
    const confidence = estimateConfidence(k, topicMisconceptions);
    const fading = Boolean(k?.fading);

    const state = classifyState({
      k,
      confidence,
      mastery,
      trend,
      daysSincePractice,
      fading,
      activeMisconceptions,
      improvingMisconceptions,
      reappearedCount,
    });

    const readyForChallenge =
      state === "demonstrated" &&
      activeMisconceptions.length === 0 &&
      reappearedCount === 0 &&
      consistency >= 0.7;

    const evidence = buildEvidence({
      verified,
      k,
      daysSincePractice,
      fading,
      activeMisconceptions,
      reappearedCount,
      state,
    });

    results.push({
      key,
      label: labels.get(key) ?? titleCase(key),
      subject: subjects.get(key) ?? null,
      mastery,
      confidence,
      state,
      recentAccuracy,
      trend,
      consistency,
      daysSincePractice,
      fading,
      repeatedMisconceptions: activeMisconceptions.filter(
        (m) => m.timesObserved >= 2,
      ).length,
      reappearedMisconceptions: reappearedCount,
      hasActiveMisconception: activeMisconceptions.length > 0,
      dueCheckBackId: dueCheckBack?.id ?? null,
      readyForChallenge,
      attemptsCount: k?.counted ?? 0,
      rightDays: k?.rightDays ?? 0,
      evidence,
    });
  }

  return results;
}
