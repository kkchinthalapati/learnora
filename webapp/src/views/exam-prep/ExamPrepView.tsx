import { Link } from "react-router";
import { Icon } from "../../components/Icon";
import type { IconName } from "../../components/icons";
import { PageHeader } from "../../components/PageHeader";
import styles from "./examPrep.module.css";

/* Exam Prep: one front door for the exam-shaped tools that used to be
 * reachable only by URL or the command palette. It owns no feature of its
 * own — every card is a link to an existing route. */

const TOOLS: ReadonlyArray<{ to: string; title: string; blurb: string; icon: IconName }> = [
  {
    to: "/exams",
    title: "Exams",
    blurb: "Your exam dates, what each one covers, and a placement check for where to start.",
    icon: "calendar",
  },
  {
    to: "/exam-detective",
    title: "Exam traps",
    blurb: "Analyse a past paper for the trap patterns that cost marks, then drill them.",
    icon: "target",
  },
  {
    to: "/mark",
    title: "Mark my answer",
    blurb: "Photograph a handwritten answer and mark it against the mark scheme.",
    icon: "camera",
  },
  {
    to: "/study",
    title: "Study Lab",
    blurb: "Explain, practise and teach back: the study tools, including timed exam practice.",
    icon: "brain",
  },
];

export function ExamPrepView() {
  return (
    <>
      <PageHeader
        as="h1"
        title="Exam prep"
        sub="Everything for getting ready for an exam, in one place."
      />
      <ul className={styles.grid}>
        {TOOLS.map((tool) => (
          <li key={tool.to}>
            <Link to={tool.to} className={styles.tool}>
              <Icon name={tool.icon} size={20} />
              <span className={styles.text}>
                <span className={styles.title}>{tool.title}</span>
                <span className={styles.blurb}>{tool.blurb}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <p className={styles.more}>
        Your notes, flashcards and quizzes live in the <Link to="/library">Library</Link>; your
        week of study is in the <Link to="/plan">Plan</Link>.
      </p>
    </>
  );
}
