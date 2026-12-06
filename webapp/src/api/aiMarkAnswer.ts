/* Photo marking — the model's half (lib/photoMarking.ts decides what its
 * reply may count for).
 *
 * One call: the photo of the student's handwritten answer goes as the
 * attachment (the edge function sends images only to a vision model, and
 * answers "photo reading is unavailable" rather than guessing when none is
 * up); the numbered scheme and the question go in the app context. There is
 * no local stand-in: a mark the model didn't give is not a mark. A failure
 * throws, and the screen offers to try again.
 *
 * The typed route (`markAnswerText`) is the same call without the photo: the
 * student's own words go in the request instead. It needs no vision model, so
 * it still works when photo reading is down.
 *
 * Billed as the Exam Deconstructor, the past-paper tool. */

import { AiError, callEdge } from "./ai";
import { fileToPayload } from "./studyPackage";
import { fenceUntrusted } from "../lib/actionTags";
import { extractJSON } from "../lib/aiJson";
import { readMarking, type Marking, type RawMarking, type SchemePoint } from "../lib/photoMarking";
import type { Settings } from "../lib/settings";
import { levelRules, studentStandard } from "../lib/studentLevel";

export const MARK_REQUEST = "Mark the handwritten answer in the attached photo against the mark scheme in the app context.";
export const MARK_TEXT_REQUEST = "Mark the student's typed answer in the app context against the mark scheme.";
export const MARK_TEXT_REQUEST_PREFIX = "Mark this typed answer against the mark scheme in the app context.";

/** How long the screen waits for a mark before saying so and pointing at the
 *  typed route. The live chain can take ~30s for a photo; past this a clear
 *  way out serves the student better than a longer spinner. */
export const MARK_TIMEOUT_MS = 15000;
export const MARK_TIMEOUT_MESSAGE =
  "Marking is taking too long. Try again, or use the “Type or paste” tab to enter your answer as text instead.";
/** The server's own advice is "paste or type the text instead"; this screen
 *  has a text tab, so say where it is. */
export const MARK_PHOTO_UNAVAILABLE_MESSAGE =
  "Photo reading isn’t available right now. Use the “Type or paste” tab to enter your answer as text instead.";

export type AnswerSource = "photo" | "text";

export function buildMarkingContext(
  scheme: readonly SchemePoint[],
  question: string,
  subject: string,
  level: string,
  specLine = "",
  sourceOrAnswer: AnswerSource | string = "photo",
): string {
  const isText = sourceOrAnswer !== "photo";
  const inlineAnswer =
    sourceOrAnswer !== "photo" && sourceOrAnswer !== "text" && sourceOrAnswer.trim().length > 0
      ? sourceOrAnswer
      : null;
  const intro =
    !isText
      ? "The attached photo is a student's own handwritten answer."
      : inlineAnswer
        ? "The student typed or pasted their own answer below."
        : "The student's own typed answer is in the request, between triple quotes.";
  const reading = !isText
    ? `- Read the handwriting first. If you cannot read enough of it to mark fairly, set "legible" to false, say in "unreadable" what you couldn't read, and leave "points" empty. Never guess at words you can't read.`
    : `- The answer is typed, so "legible" is true unless it is empty or not an attempt at the question; then set it to false, say why in "unreadable", and leave "points" empty.`;
  return `This screen is "Mark my answer". You are an exam marker. ${intro}

SUBJECT: ${fenceUntrusted(subject)}
${question.trim() ? `QUESTION (as the student typed it): """${fenceUntrusted(question)}"""\n` : ""}${
    inlineAnswer ? `STUDENT ANSWER: """${fenceUntrusted(inlineAnswer)}"""\n` : ""
  }MARK SCHEME (the student pasted it from the paper they are practising; each point is numbered by the app):
${scheme.map((p, i) => `  [${i}] """${fenceUntrusted(p.text)}""" (${p.marks} mark${p.marks === 1 ? "" : "s"})`).join("\n")}

${levelRules(level, specLine)}

HOW TO MARK:
${reading}
- Mark every numbered point, by its number, against what is actually written. Award a point only if the answer says it, or says something a marker following this scheme would accept as the same. Do not award for things implied, crossed out, or that you would have liked to see.
- For an awarded point, copy into "evidence" the exact words from the answer that earn it. If you can't point to the words, don't award it.
- For a missed point, say in "note", in under 12 words, what was missing. Do not write the answer out for them.
- Do not add up marks. Do not invent points that are not in the scheme.
- "beliefs": only where the student's own words state something wrong (not where they left something out), give the concept, the wrong idea in a short sentence, and the exact words that state it. Usually there are none; then give an empty list.

Reply with ONLY raw JSON:
{"legible": true, "unreadable": "", "points": [{"index": 0, "awarded": true, "evidence": "exact words", "note": ""}], "beliefs": [{"concept": "short name", "belief": "the wrong idea", "quote": "exact words"}]}`;
}

/** A signal that aborts on the caller's cancel or after `ms`, and records
 *  which of the two it was. */
function withDeadline(outer: AbortSignal | undefined, ms: number) {
  const controller = new AbortController();
  const state = { timedOut: false };
  const timer = setTimeout(() => {
    state.timedOut = true;
    controller.abort();
  }, ms);
  const onOuter = () => controller.abort();
  if (outer?.aborted) controller.abort();
  else outer?.addEventListener("abort", onOuter, { once: true });
  return {
    signal: controller.signal,
    state,
    done: () => {
      clearTimeout(timer);
      outer?.removeEventListener("abort", onOuter);
    },
  };
}

async function markVia(
  source: AnswerSource,
  attach: () => Promise<{ file?: Awaited<ReturnType<typeof fileToPayload>> }>,
  request: string,
  scheme: readonly SchemePoint[],
  question: string,
  subject: string,
  settings: Settings | undefined,
  signal: AbortSignal | undefined,
): Promise<Marking> {
  const deadline = withDeadline(signal, MARK_TIMEOUT_MS);
  try {
    const [{ level, specLine }, extras] = await Promise.all([studentStandard(`${subject} ${question}`), attach()]);
    // No retry: a replay would spend a second deadline on the same wait.
    const { text } = await callEdge(
      {
        history: [{ role: "user", content: request }],
        mode: "solver",
        tool: "examDeconstructor",
        ...extras,
        context: buildMarkingContext(scheme, question, subject, level, specLine, source),
        ...(settings ? { settings } : {}),
      },
      undefined,
      0,
      deadline.signal,
    );
    const marking = readMarking(extractJSON<RawMarking>(text), scheme);
    if (!marking) throw new AiError("The marker answered, but not in a way I could read.", { retryable: true });
    return marking;
  } catch (err) {
    if (deadline.state.timedOut && !signal?.aborted) {
      throw new AiError(MARK_TIMEOUT_MESSAGE, { retryable: false });
    }
    // 422 here is the edge function's "image model isn't available" reply.
    if (source === "photo" && err instanceof AiError && err.status === 422) {
      throw new AiError(MARK_PHOTO_UNAVAILABLE_MESSAGE, { retryable: false, status: 422 });
    }
    throw err;
  } finally {
    deadline.done();
  }
}

export function markAnswerPhoto(
  photo: File,
  scheme: readonly SchemePoint[],
  question: string,
  subject: string,
  settings?: Settings,
  signal?: AbortSignal,
): Promise<Marking> {
  return markVia(
    "photo",
    async () => ({ file: await fileToPayload(photo) }),
    MARK_REQUEST,
    scheme,
    question,
    subject,
    settings,
    signal,
  );
}

/** The typed route: the same marker and reply rules, with the student's words
 *  in the request instead of a photo. */
export function markAnswerText(
  answer: string,
  scheme: readonly SchemePoint[],
  question: string,
  subject: string,
  settings?: Settings,
  signal?: AbortSignal,
): Promise<Marking> {
  return markVia(
    "text",
    async () => ({}),
    `${MARK_TEXT_REQUEST_PREFIX}\n\nSTUDENT ANSWER: """${fenceUntrusted(answer)}"""`,
    scheme,
    question,
    subject,
    settings,
    signal,
  );
}
