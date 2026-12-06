import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { renderMathText } from "../../../lib/markdownToReact";
import { learningEventsApi } from "../../../api/learningEvents";
import { canonicalTopicKey, normaliseTopicKey } from "../../../lib/topicKey";
import { Button } from "../../../components/Button";
import { ConfidencePicker } from "../../../components/learning/ConfidencePicker";
import type { Confidence } from "../../../components/learning/options";
import { generateQuizQuestions } from "../../../api/aiQuiz";
import { bankFirst, bankPracticeFor } from "../../../api/questionBank";
import { askInSession, buildSessionContext } from "../../../api/aiSession";
import { TutorTurn } from "../../../components/learning/TutorTurn";
import { useMisconceptions, useRecordMisconceptions } from "../../../hooks/useMisconceptions";
import { useSettings } from "../../../context/settings";
import type { QuizQuestion } from "../../../lib/aiJson";
import { fenceUntrusted } from "../../../lib/actionTags";
import { candidatesFromQuizAnswers } from "../../../lib/misconceptions";
import { Pending } from "../Pending";
import { SessionComposer } from "../SessionComposer";
import { useAiTask } from "../useAiTask";
import type { ModeProps } from "../modeTypes";
import text from "../../../styles/text.module.css";
import { WrongAnswerNote } from "../../../components/learning/WrongAnswerNote";
import { ReportProblem } from "../../../components/learning/ReportProblem";
import { questionRef } from "../../../lib/questionVetting";
import { storedAnswer } from "../../../lib/attempts";
import { numericFeedback } from "../../../lib/numericAnswer";
import { NumericAnswerInput } from "../../../components/learning/NumericAnswerInput";
import {
  DIFFICULTY_LABELS,
  PRACTICE_DIFFICULTIES,
  isPracticeDifficulty,
  resolveDifficulty,
  toQuizDifficulty,
  type PracticeDifficulty,
} from "../../../lib/adaptiveDifficulty";
import styles from "../session.module.css";

export const PRACTICE_PROBLEMS = 6;
/** Fewer bank questions than this is not a practice set; the AI's error
 *  is shown instead. */
const MIN_BANK_PROBLEMS = 3;
/** Exam traps: the Practice preset with a clock. */
export const TRAPS_MINUTES = 10;

const KEYS = ["A", "B", "C", "D", "E"];

export interface PracticeAnswer {
  chosen: number;
  correct: boolean;
  confidence: Confidence | null;
  /** What was typed, for a numeric problem. */
  response?: string;
  /** For a wrong numeric answer: what was off. */
  feedback?: string;
}

/** The chosen index recorded for a wrong typed-in numeric answer. */
const NUMERIC_WRONG = -2;

export interface PracticeData {
  questions?: QuizQuestion[];
  /** Topics mixed in with the objective, for the meta line. */
  mixedWith: string[];
  answers: Record<number, PracticeAnswer>;
  /** Wrong options struck out by "Hint", per problem. */
  struck: Record<number, number[]>;
  /** Exam-traps deadline (epoch ms). */
  endsAt?: number;
  /** Active practice difficulty (adaptive or student-overridden). */
  difficulty?: PracticeDifficulty;
}

/* Practice: interleaved problems, answered, rated for confidence, then
   checked. Mixing topics is harder in the moment and is what makes it hold
   on the exam (Rohrer et al., 2020), so up to two other open trouble spots
   from the ledger are mixed in with the objective. */
export function PracticeMode({ session, ctl, onFlag, onSwitchMode }: ModeProps) {
  const { settings } = useSettings();
  const { ranked } = useMisconceptions();
  const record = useRecordMisconceptions();
  const task = useAiTask();
  const data = useMemo<PracticeData>(
    () => ({
      mixedWith: [],
      answers: {},
      struck: {},
      ...((session.data.practice as PracticeData | undefined) ?? {}),
    }),
    [session.data.practice],
  );
  const [chosen, setChosen] = useState<number | null>(null);
  /* "Pick an answer first." — said when Check is pressed with nothing
     picked. Check is aria-disabled, not disabled, so it stays in the focus
     order and can explain itself. */
  const [nudge, setNudge] = useState(false);
  const [confidence, setConfidence] = useState<Confidence | null>(null);
  const [now, setNow] = useState(() => Date.now());
  /* A question asked about the problem, and the tutor's hint back. Not
     persisted: it belongs to this attempt at this problem. */
  const [aside, setAside] = useState<{ q: string; a?: string } | null>(null);

  const traps = session.preset === "traps";
  const [searchParams] = useSearchParams();
  const paramDiff = searchParams.get("difficulty");
  const objectiveCanonical = canonicalTopicKey(session.objective);
  const initialDiff: PracticeDifficulty =
    data.difficulty ??
    session.difficulty ??
    (isPracticeDifficulty(paramDiff)
      ? paramDiff
      : traps
        ? "exam_style"
        : ranked.some(
              (m) =>
                (m.reappearedCount ?? 0) > 0 &&
                (canonicalTopicKey(m.concept) === objectiveCanonical ||
                  normaliseTopicKey(m.concept) === normaliseTopicKey(session.objective)),
            )
          ? "foundation"
          : "standard");
  const [selectedDifficulty, setSelectedDifficulty] = useState<PracticeDifficulty>(initialDiff);
  const resolvedDiff = useMemo(
    () =>
      resolveDifficulty(selectedDifficulty, {
        recommended: initialDiff,
        ...toQuizDifficulty(initialDiff),
        reason: "",
      }),
    [selectedDifficulty, initialDiff],
  );

  const generate = (overrideDiff?: PracticeDifficulty) => {
    const activeDiff = overrideDiff ?? selectedDifficulty;
    const quizDiff = toQuizDifficulty(activeDiff).quizDifficulty;
    if (session.difficulty !== activeDiff) {
      ctl.update((s) => ({ ...s, difficulty: activeDiff }));
    }
    /* Interleave only mistakes from this subject. The ledger spans every
       subject, so without the filter an Arithmetic Progressions session was
       asked to mix in photosynthesis. A typed-in session has no subject, so
       there a mistake qualifies when its subject is named in what the
       student typed ("GCSE Biology: enzymes" mixes Biology rows). */
    const subject = session.subject?.trim().toLowerCase() ?? "";
    const objective = session.objective.toLowerCase();
    const sameSubject = (rowSubject: string) => {
      const s = rowSubject.trim().toLowerCase();
      if (!s) return false;
      if (subject) return s === subject;
      return new RegExp(`(^|[^\\p{L}\\p{N}])${s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\p{L}\\p{N}])`, "u").test(objective);
    };
    const mixedWith = ranked
      .filter((m) => sameSubject(m.subject))
      .map((m) => m.concept)
      .filter((c) => c.toLowerCase() !== objective)
      .slice(0, 2);
    /* Set only when the AI was asked to mix them in: bank problems are on the
       objective alone, and the meta line must not claim otherwise. */
    let mixed: string[] = [];
    const label = [session.subject, session.objective].filter(Boolean).join(" ");
    task.run(
      async () =>
        /* The bank first only at standard difficulty, when the objective
           clearly names a banked spec topic: bank rows are not calibrated
           for foundation/challenging/exam_style, so calibrated difficulty
           always generates at that level (and foundation outages exclude
           Higher/HL bank rows). */
        (overrideDiff === undefined && activeDiff === "standard"
          ? await bankFirst(label, PRACTICE_PROBLEMS)
          : null) ??
        /* When the AI can't write problems (an outage, or today's allowance
           is used up), practice still runs: the question bank has
           questions on the spec topic this objective maps to. */
        generateQuizQuestions({
          sourceText: `Topic: ${fenceUntrusted(session.objective)}${
            mixedWith.length
              ? `\nInterleave about a third of the problems with these related topics: ${mixedWith
                  .map((t) => fenceUntrusted(t))
                  .join("; ")}.`
              : ""
          }${traps || activeDiff === "exam_style" ? "\nWrite exam-style questions whose wrong options are the traps examiners set." : ""}`,
          topic: fenceUntrusted(session.objective),
          settings,
          options: { questionCount: PRACTICE_PROBLEMS, difficulty: quizDiff },
        })
          .then((questions) => {
            mixed = mixedWith;
            return questions;
          })
          .catch(async (err) => {
          const bankLabel = [session.subject, session.objective].filter(Boolean).join(" ");
          const fromBank = await (activeDiff === "foundation"
            ? bankPracticeFor(bankLabel, PRACTICE_PROBLEMS, { excludeHigherTiers: true })
            : bankPracticeFor(bankLabel, PRACTICE_PROBLEMS)
          ).catch(() => null);
          if (fromBank && fromBank.length >= MIN_BANK_PROBLEMS) return fromBank;
          throw err;
        }),
      (questions) => {
        ctl.update((s) => ({
          ...s,
          difficulty: activeDiff,
          plan: questions.map((q, i) => ({
            id: `p${i + 1}`,
            label: q.topic ? `Problem ${i + 1} · ${q.topic}` : `Problem ${i + 1}`,
          })),
          currentStep: 0,
          data: {
            ...s.data,
            practice: {
              questions,
              mixedWith: mixed,
              answers: {},
              struck: {},
              difficulty: activeDiff,
              endsAt: traps || activeDiff === "exam_style" ? Date.now() + (s.minutes ?? TRAPS_MINUTES) * 60_000 : undefined,
            },
          },
        }));
      },
    );
  };

  useEffect(() => {
    if (!data.questions) task.once("generate", generate);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* The clock only exists for Exam traps. */
  useEffect(() => {
    if (!data.endsAt || session.status === "done") return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [data.endsAt, session.status]);

  const index = session.currentStep;
  const question = data.questions?.[index];
  const answer = data.answers[index];
  const done = session.status === "done" || (data.questions && index >= data.questions.length);
  const secondsLeft = data.endsAt ? Math.max(0, Math.round((data.endsAt - now) / 1000)) : null;

  useEffect(() => {
    if (secondsLeft === 0 && session.status !== "done") ctl.finish();
  }, [secondsLeft, session.status, ctl]);

  const check = (pick: number | null = chosen, response?: string, feedback?: string) => {
    if (!question || pick === null) return;
    const chosen = pick;
    const correct = chosen === question.correctIndex;
    const answers = {
      ...data.answers,
      [index]: {
        chosen,
        correct,
        confidence,
        ...(response !== undefined ? { response } : {}),
        ...(feedback ? { feedback } : {}),
      },
    };
    ctl.setModeData<PracticeData>("practice", { ...data, answers });
    /* Every checked problem is a scored event, so Today and Progress learn
       from Practice the way they learn from flashcards. A guess that landed
       counts for half: it is not nothing, and it is not knowing. */
    void learningEventsApi
      .record({
        source: "quick_check",
        topicKey: normaliseTopicKey(question.topic || session.objective),
        score: correct ? (confidence === "guess" ? 0.5 : 1) : 0,
        clientId: `practice:${session.id}:${index}`,
        payload: {
          mode: "practice",
          kind: "practice",
          confidence,
          items: [
            {
              ...storedAnswer(question, chosen, { topic: session.objective, confidence, response }),
              /* Struck-out options (the Hint) raise the odds of a guess. */
              ...(question.answerType === "numeric"
                ? {}
                : { options: Math.max(2, question.choices.length - (data.struck[index]?.length ?? 0)) }),
            },
          ],
        },
      })
      .catch(() => {
        /* Best-effort, like every other evidence write. */
      });
    /* A lucky guess is not evidence of knowing — it is rescheduled, not
       credited. Wrong answers are evidence either way. */
    if (!(correct && confidence === "guess")) {
      record(
        candidatesFromQuizAnswers(
          [
            {
              topic: question.topic || session.objective,
              correct,
              question: question.question,
              chosen: response ?? question.choices[chosen],
            },
          ],
          { subject: session.subject, attemptId: session.id },
        ),
      );
    }
  };

  const askAbout = (q: string) => {
    if (!question) return;
    setAside({ q });
    task.run(
      () =>
        askInSession({
          question: `${q}\n(Give me a hint, not the answer.)`,
          history: [],
          context: buildSessionContext({
            objective: session.objective,
            step: question.question,
            mode: "practice",
          }),
          topic: [session.subject, session.objective].filter(Boolean).join(" "),
          settings,
        }),
      (a) => setAside({ q, a }),
    );
  };

  const next = () => {
    setNudge(false);
    setAside(null);
    setChosen(null);
    setConfidence(null);
    if (data.questions && index + 1 >= data.questions.length) ctl.finish();
    else ctl.setStep(index + 1);
  };

  /* A hint narrows the options but never down to the answer alone: at least
     one wrong option stays. Striking them all gave the answer away, and the
     "correct" pick that followed counted as full evidence of knowing it. */
  const struckHere = data.struck[index] ?? [];
  const canStrike = !!question && question.choices.length - struckHere.length > 2;
  const strike = () => {
    if (!question || !canStrike) return;
    const already = struckHere;
    const wrong = question.choices
      .map((_, i) => i)
      .filter((i) => i !== question.correctIndex && !already.includes(i) && i !== chosen);
    if (!wrong.length) return;
    ctl.setModeData<PracticeData>("practice", {
      ...data,
      struck: { ...data.struck, [index]: [...already, wrong[0]] },
    });
  };

  const hinted = struckHere.length > 0;
  const lastQuestion = !!data.questions && index + 1 >= data.questions.length;
  const right = Object.values(data.answers).filter((a) => a.correct).length;
  const guessed = Object.values(data.answers).filter(
    (a) => a.correct && a.confidence === "guess",
  ).length;

  return (
    <>
      <div className={styles.scroll}>
        <div className={styles.column}>
          {question && !done ? (
            <>
              <div className={styles.metaRow}>
                <span className={text.meta}>
                  Problem {index + 1} of {data.questions?.length}
                  {data.mixedWith.length ? ` · mixed with ${data.mixedWith.join(", ")}` : ""}
                </span>
                <span className={text.meta}>
                  <select
                    aria-label="Practice difficulty"
                    value={resolvedDiff.active}
                    onChange={(e) => {
                      const next = e.target.value as PracticeDifficulty;
                      setSelectedDifficulty(next);
                      generate(next);
                    }}
                  >
                    {PRACTICE_DIFFICULTIES.map((d) => (
                      <option key={d} value={d}>
                        {DIFFICULTY_LABELS[d]}
                      </option>
                    ))}
                  </select>{" "}
                  ·{" "}
                  {secondsLeft !== null
                    ? `${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, "0")} left`
                    : "No timer"}
                </span>
              </div>
              <p className={styles.problem}>{renderMathText(question.question)}</p>
              {question.attribution ? (
                <p className={styles.caption}>{question.attribution}</p>
              ) : null}
              {question.answerType === "numeric" && question.numeric ? (
                answer ? null : (
                  <NumericAnswerInput
                    numeric={question.numeric}
                    submitLabel="Check my answer"
                    onAnswer={(response, verdict) =>
                      check(
                        verdict.correct ? 0 : NUMERIC_WRONG,
                        response,
                        verdict.correct ? undefined : numericFeedback(verdict, question.numeric!),
                      )
                    }
                  />
                )
              ) : (
              <ul className={styles.options} aria-label="Choices">
                {question.choices.map((choice, i) => {
                  const struck = data.struck[index]?.includes(i);
                  return (
                    <li key={i}>
                      <button
                        type="button"
                        className={styles.option}
                        aria-pressed={(answer?.chosen ?? chosen) === i}
                        /* After Check the options keep focus (aria-disabled,
                           not disabled) and the result is in the name, so a
                           screen reader hears "B: It goes down. Your answer ·
                           right". */
                        aria-label={
                          answer && !struck
                            ? `${KEYS[i]}: ${choice}${
                                answer.chosen === i
                                  ? `. Your answer · ${answer.correct ? "right" : "not quite"}`
                                  : i === question.correctIndex
                                    ? ". The right answer"
                                    : ""
                              }`
                            : undefined
                        }
                        data-result={
                          answer && i === question.correctIndex
                            ? "right"
                            : answer && answer.chosen === i
                              ? "wrong"
                              : undefined
                        }
                        aria-disabled={Boolean(answer) || struck || undefined}
                        onClick={() => {
                          if (answer || struck) return;
                          setChosen(i);
                          setNudge(false);
                        }}
                      >
                        <span className={styles.key} aria-hidden="true">
                          {KEYS[i]}
                        </span>
                        {struck ? <s>{renderMathText(choice)}</s> : renderMathText(choice)}
                        {struck ? <span className={styles.srOnly}> (ruled out by a hint)</span> : null}
                      </button>
                    </li>
                  );
                })}
              </ul>
              )}
              {answer ? (
                <>
                  <div
                    className={styles.feedback}
                    data-result={answer.correct ? "right" : "notyet"}
                    role="status"
                    aria-live="polite"
                  >
                    <p className={styles.verdict}>
                      {answer.correct ? "Right" : "Not quite"}
                    </p>
                    <p className={styles.feedbackText}>
                      {answer.correct
                        ? answer.confidence === "guess"
                          ? "Right, but you guessed. It will come back sooner so it sticks. "
                          : hinted
                            ? "Nicely worked out. You used a hint, so keep an eye on this one. "
                            : ""
                        : question.answerType === "numeric"
                          ? `${answer.feedback ?? ""} The answer is ${question.choices[0]}. `
                          : ""}
                      {answer.correct ? (question.feedback ?? "") : ""}
                    </p>
                  </div>
                  {!answer.correct && answer.chosen >= 0 ? (
                    <WrongAnswerNote
                      question={question}
                      chosenIndex={answer.chosen}
                      explanation={question.feedback}
                    />
                  ) : null}
                  <ReportProblem questionRef={questionRef(question)} questionText={question.question} />
                  <div className={styles.actions}>
                    <Button variant="primary" onClick={next}>
                      {lastQuestion ? "Finish" : "Next"}
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <ConfidencePicker value={confidence} onChange={setConfidence} />
                  {question.answerType === "numeric" ? null : (
                    <div className={styles.checkBar}>
                      <Button variant="ghost" onClick={strike} aria-disabled={!canStrike || undefined}>
                        {canStrike ? "I’m stuck" : "No more hints: it’s one of these two"}
                      </Button>
                      <Button
                        variant="primary"
                        size="lg"
                        aria-disabled={chosen === null || undefined}
                        onClick={() => (chosen === null ? setNudge(true) : check())}
                      >
                        Check
                      </Button>
                    </div>
                  )}
                  <p className={styles.nudge} role="status">
                    {nudge && chosen === null ? "Pick an answer first." : ""}
                  </p>
                </>
              )}
            </>
          ) : null}

          {done && data.questions ? (
            <div className={styles.check}>
              <p className={text.meta}>Practice done</p>
              <p className={styles.checkQuestion}>
                {right} of {data.questions.length} right
                {guessed ? `, ${guessed} of them guessed` : ""}.
              </p>
              <p className={styles.caption}>
                Wrong and guessed answers go back into your plan; Today will
                bring them round again.
              </p>
            </div>
          ) : null}

          {aside?.a ? (
            <TutorTurn meta="Hint">
              <p>{aside.a}</p>
            </TutorTurn>
          ) : null}

          <Pending
            pending={task.pending}
            error={task.error}
            stopped={task.stopped}
            caption={
              aside
                ? "Reading your question"
                : `Writing ${PRACTICE_PROBLEMS} problems on ${session.objective}`
            }
            onStop={task.stop}
            onRetry={data.questions ? task.again : generate}
            onFallback={() => onSwitchMode("recall")}
          />
        </div>
      </div>
      <SessionComposer
        placeholder="Stuck? Ask about this problem…"
        inputLabel="Ask about this problem"
        onSend={askAbout}
        busy={task.pending}
        disabled={!question || Boolean(done) || Boolean(answer)}
        actions={[
          { label: "Skip step", onClick: next, disabled: !question || Boolean(done) },
        ]}
        onFlag={question?.feedback ? () => onFlag(question.feedback ?? "") : undefined}
      />
    </>
  );
}
