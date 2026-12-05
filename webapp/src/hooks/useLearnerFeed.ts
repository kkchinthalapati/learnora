import { useMemo } from "react";
import { useExams } from "./useExams";
import { useFlashcardsDueCount } from "./useFlashcards";
import { useFolders } from "./useFolders";
import { useLearningEvents } from "./useLearningEvents";
import { useMaterials } from "./useMaterials";
import { useMisconceptions } from "./useMisconceptions";
import { useQuizAttempts, useQuizzes } from "./useQuizzes";
import { useTasks } from "./useTasks";
import { buildLearnerUnderstanding } from "../lib/learnerUnderstanding";
import { buildLearningFeed } from "../lib/nextBestAction";

export function useLearnerFeed(now: Date = new Date()) {
  const attempts = useQuizAttempts();
  const quizzes = useQuizzes();
  const events = useLearningEvents();
  const materials = useMaterials();
  const folders = useFolders();
  const { all: misconceptions, isPending: misconceptionsPending } = useMisconceptions();
  const due = useFlashcardsDueCount();
  const exams = useExams();
  const tasks = useTasks();

  const understanding = useMemo(
    () =>
      buildLearnerUnderstanding({
        quizAttempts: attempts.data ?? [],
        quizzes: quizzes.data ?? [],
        events: events.data ?? [],
        materials: materials.data ?? [],
        folders: folders.data ?? [],
        misconceptions,
        now,
      }),
    [
      attempts.data,
      quizzes.data,
      events.data,
      materials.data,
      folders.data,
      misconceptions,
      now,
    ],
  );

  const feed = useMemo(
    () =>
      buildLearningFeed({
        understanding,
        misconceptions,
        dueCards: due.data ?? 0,
        exams: exams.data ?? [],
        tasks: tasks.data ?? [],
        now,
      }),
    [understanding, misconceptions, due.data, exams.data, tasks.data, now],
  );

  const isPending =
    attempts.isPending ||
    quizzes.isPending ||
    events.isPending ||
    misconceptionsPending ||
    due.isPending ||
    exams.isPending;

  return { understanding, feed, isPending };
}
