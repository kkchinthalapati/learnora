import { useMemo, useState } from "react";
import { activePairs, tellApartHref } from "../../lib/confusionPairs";
import { habitHref, habitSentence, habitsForStudent } from "../../lib/errorHabits";
import { useNavigate } from "react-router";
import { MisconceptionRepair } from "../../components/learning/MisconceptionRepair";
import { detectFromDiagnosis } from "../../lib/misconceptionCatalogue";
import {
  isNamedPattern,
  LIFECYCLE_STAGE_LABEL,
  mistakeLifecycleStage,
  mistakeTitle,
} from "../../lib/mistakeLoop";
import { Button } from "../../components/Button";
import { ButtonLink } from "../../components/ButtonLink";
import { canArguePastYou, pastYouHref } from "../../lib/pastYou";
import { Card } from "../../components/Card";
import { Icon } from "../../components/Icon";
import { Skeleton } from "../../components/Skeleton";
import {
  useDismissMisconception,
  useMisconceptions,
} from "../../hooks/useMisconceptions";
import { CognitiveBridge } from "../../lib/cognitiveBridge";
import type { Misconception } from "../../lib/misconceptions";
import styles from "./MisconceptionLedgerCard.module.css";
import { newSessionHref } from "../../lib/sessionModes";
import { checkBackHref, mixUpState, shortDate } from "../../lib/checkBack";

/* The ledger, made visible.
 *
 * Every other dashboard card reports activity — cards reviewed, streak held,
 * retention percentage. This one reports understanding, which is the thing a
 * student actually came here to change, and it is the only place in the app
 * where the diagnoses made by the Debugger, Feynman, the Pre-Mortem radar and
 * Sparring are gathered in one list instead of dying inside their own tool.
 *
 * The recurrence count is the point. "Seen 3 times, across the debugger and
 * your quizzes" is a claim nothing else in this app can make, and it is what
 * turns a pile of one-shot AI toys into a study partner with a memory — so it
 * is stated on the row rather than hidden behind a detail view.
 */

/* 2026-10 revamp: rows are labelled by where they are in the loop, not by
   severity. "Blocking" in red read as a telling-off; a state with a date
   reads as a plan. */
function stateBadge(m: Misconception, now: Date): { label: string; tone: "ready" | "fixing" } {
  const stage = mistakeLifecycleStage(m, now);
  if (stage === "check_back_ready" || stage === "reappeared") {
    return { label: LIFECYCLE_STAGE_LABEL[stage], tone: "ready" };
  }
  if (stage === "awaiting_revisit" && m.retestDueAt) {
    return { label: `Check ${shortDate(m.retestDueAt)}`, tone: "fixing" };
  }
  return { label: LIFECYCLE_STAGE_LABEL[stage], tone: "fixing" };
}

/* The five Study modes are the names students see now (2026-09 redesign);
   "debugger", "feynman" and "sparring" are the storage keys they kept. */
const TOOL_LABEL: Record<Misconception["originTool"], string> = {
  debugger: "an Explain session",
  feynman: "a Teach session",
  premortem: "Exam traps practice",
  sparring: "a Socratic session",
  quiz: "your quizzes",
  notes: "your notes",
  review: "review",
  "exam-detective": "the Exam Detective",
};

/** How many rows the card shows before deferring to the full list. Enough to
 *  be useful at a glance, few enough that the card does not become a wall of
 *  everything the student has ever got wrong — which would read as a telling-off
 *  rather than a next step. */
const VISIBLE_ROWS = 4;

/** Habits shown on the card before deferring to the habit page. */
const MAX_HABIT_ROWS = 2;

export function MisconceptionLedgerCard() {
  const navigate = useNavigate();
  const { ranked, all, isPending, isError } = useMisconceptions();
  /* Fixed first: a collection of corrected beliefs, not a list of failures. */
  const fixed = all
    .filter((m) => m.status === "resolved")
    .sort((a, b) => (b.resolvedAt ?? "").localeCompare(a.resolvedAt ?? ""));
  const now = new Date();
  const dismiss = useDismissMisconception();
  const [expanded, setExpanded] = useState(false);
  /* The row whose quick fix is open, if any. */
  const [fixing, setFixing] = useState<string | null>(null);

  const shown = expanded ? ranked : ranked.slice(0, VISIBLE_ROWS);

  /* Rows whose own belief is mixing two ideas up get a side-by-side sort
     (lib/confusionPairs.ts), keyed by row id. */
  const pairsByRow = useMemo(() => {
    const byRow = new Map<string, string>();
    for (const p of activePairs(all)) {
      if (p.kind !== "named") continue;
      for (const r of p.rows) if (!byRow.has(r.id)) byRow.set(r.id, p.pair.id);
    }
    return byRow;
  }, [all]);

  /* The same kind of mistake in more than one subject (lib/errorHabits.ts):
     at most two, so it stays an insight and not another list. */
  const habits = useMemo(() => habitsForStudent(all).slice(0, MAX_HABIT_ROWS), [all]);

  /* Hands the concept to whichever tool the student picks next, using the
     bridge that already exists for tool-to-tool handoff — so "work on this"
     lands in the Debugger with the concept filled in rather than dumping them
     on an empty form. */
  const handleWorkOnIt = (m: Misconception) => {
    CognitiveBridge.setPayload({
      subject: m.subject,
      topic: m.concept,
      concept: m.concept,
      sourceTool: "notes",
      evidencePrompt: m.summary,
      misconceptions: [m.summary].filter(Boolean),
      severity: m.severity,
      suggestedAction: "debug_stack",
    });
    navigate(newSessionHref("explain", { topic: m.concept, misconception: m.id }));
  };

  return (
    <Card
      as="section"
      aria-label="Mistakes you're fixing"
      variant="elevated"
      className={styles.widget}
      aria-busy={isPending || undefined}
    >
      <div className={styles.header}>
        <div className={styles.headerTitleGroup}>
          <div>
            <h2 className={styles.title}>Mistakes you're fixing</h2>
          </div>
        </div>
      </div>

      {isPending ? (
        <div className={styles.loadingStack}>
          <Skeleton label="Loading your mix-ups" height={56} />
          <Skeleton height={56} />
        </div>
      ) : isError ? (
        <p role="alert" className={styles.empty}>
          We couldn’t load your mix-ups just now. That’s on our side.
        </p>
      ) : ranked.length === 0 && fixed.length === 0 ? (
        /* Deliberately not framed as an achievement. An empty ledger on a new
           account means the tools have not run yet, not that the student
           understands everything, and congratulating them for it would be the
           app's first lie. */
        <div className={styles.empty}>
          <p className={styles.emptyLead}>Nothing to fix yet.</p>
          <p className={styles.emptyBody}>
            If you mix something up in a session, a practice problem or a quiz,
            it’ll show here and we’ll help you sort it.
          </p>
          <Button variant="secondary" onClick={() => navigate(newSessionHref("explain"))}>
            Diagnose a mistake
          </Button>
        </div>
      ) : (
        <>
          {fixed.length > 0 ? (
            <section aria-labelledby="mixups-fixed">
              <h3 id="mixups-fixed" className={styles.groupTitle}>
                Fixed · {fixed.length}
              </h3>
              <ul className={styles.list}>
                {fixed.map((m) => (
                  <li key={m.id} className={`${styles.row} ${styles.fixedRow}`}>
                    <div className={styles.rowMain}>
                      <h4 className={styles.concept}>{mistakeTitle(m)}</h4>
                      <p className={styles.provenance}>
                        Proved on a new question
                        {m.resolvedAt ? ` · ${shortDate(m.resolvedAt)}` : ""}
                      </p>
                    </div>
                    <span className={`${styles.badge} ${styles.badgeFixed}`}>Fixed</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {habits.length > 0 ? (
            <section aria-labelledby="mixups-habits">
              <h3 id="mixups-habits" className={styles.groupTitle}>
                Same mistake, different subjects
              </h3>
              <ul className={styles.list}>
                {habits.map((h) => (
                  <li key={h.habit.slug} className={styles.row}>
                    <div className={styles.rowMain}>
                      <h4 className={styles.concept}>{h.habit.name}</h4>
                      <p className={styles.provenance}>{habitSentence(h)}</p>
                    </div>
                    <div className={styles.rowActions}>
                      <ButtonLink variant="secondary" to={habitHref(h.habit)}>
                        See where
                      </ButtonLink>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {ranked.length > 0 ? (
            <h3 className={styles.groupTitle}>Fixing · {ranked.length}</h3>
          ) : null}
          <ul className={styles.list}>
            {shown.map((m) => (
              <li key={m.id} className={styles.row}>
                <div className={styles.rowMain}>
                  <div className={styles.rowHead}>
                    {(() => {
                      const badge = stateBadge(m, now);
                      return (
                        <span
                          className={`${styles.badge} ${badge.tone === "ready" ? styles.badgeReady : styles.badgeFixing}`}
                        >
                          {badge.label}
                        </span>
                      );
                    })()}
                    <h4 className={styles.concept}>{mistakeTitle(m)}</h4>
                    {m.subject && (
                      <span className={styles.subject}>{m.subject}</span>
                    )}
                  </div>

                  {m.summary && isNamedPattern(m) && <p className={styles.summary}>{m.summary}</p>}

                  <p className={styles.provenance}>
                    {m.timesObserved > 1 ? (
                      <>
                        <strong>Seen {m.timesObserved} times</strong> — first
                        found by {TOOL_LABEL[m.originTool]}
                      </>
                    ) : (
                      <>Found by {TOOL_LABEL[m.originTool]}</>
                    )}
                    {m.timesCorrected > 0 && (
                      <> · got it right {m.timesCorrected}×</>
                    )}
                    {m.status === "improving" && (
                      <span className={styles.improving}> · improving</span>
                    )}
                  </p>
                </div>

                <div className={styles.rowActions}>
                  {mixUpState(m, now) === "check_back_ready" ? (
                    <Button variant="primary" onClick={() => navigate(checkBackHref(m.id))}>
                      Try it · 1 min
                    </Button>
                  ) : null}
                  {pairsByRow.get(m.id) ? (
                    <Button variant="ghost" onClick={() => navigate(tellApartHref(pairsByRow.get(m.id)!))}>
                      Tell apart
                    </Button>
                  ) : null}
                  {detectFromDiagnosis(m.concept, m.summary) && (
                    <Button
                      variant="ghost"
                      aria-expanded={fixing === m.id}
                      onClick={() => setFixing((id) => (id === m.id ? null : m.id))}
                    >
                      Quick fix
                    </Button>
                  )}
                  {canArguePastYou(m) ? (
                    <ButtonLink variant="ghost" to={pastYouHref(m.id)}>
                      Argue with past you
                    </ButtonLink>
                  ) : null}
                  <Button variant="secondary" onClick={() => handleWorkOnIt(m)}>
                    Work on it
                  </Button>
                  <button
                    type="button"
                    className={styles.dismiss}
                    onClick={() => dismiss.mutate(m.id)}
                    aria-label={`Remove "${m.concept}" from your ledger`}
                  >
                    <Icon name="x" size={14} />
                  </button>
                </div>
                {/* A diagnosis the catalogue knows comes with a ready-made
                    repair and check, so it can be fixed right here. */}
                {fixing === m.id && (() => {
                  const entry = detectFromDiagnosis(m.concept, m.summary);
                  return entry ? (
                    <div className={styles.fix}>
                      <MisconceptionRepair
                        entry={entry}
                        sourceId={`ledger:${m.id}`}
                        tool={m.originTool}
                        detail="Opened from Mistakes to Review"
                        recordEvidence={false}
                        ledgerRow={m}
                      />
                    </div>
                  ) : null;
                })()}
              </li>
            ))}
          </ul>

          <details className={styles.how}>
            <summary>How this works</summary>
            <p>
              When an answer shows a mix-up, you get a short re-teach. At
              least two days later we check it with a new question you haven’t
              seen. Right on that one, and it moves to Fixed. If not, nothing
              is lost: it stays in Fixing with a fresh re-teach and a new date.
            </p>
          </details>

          {ranked.length > VISIBLE_ROWS && (
            <button
              type="button"
              className={styles.toggle}
              onClick={() => setExpanded((v) => !v)}
            >
              {expanded
                ? "Show fewer"
                : `Show ${ranked.length - VISIBLE_ROWS} more`}
            </button>
          )}
        </>
      )}
    </Card>
  );
}
