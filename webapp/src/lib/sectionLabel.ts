import type { TranslationKey } from "./i18n";

/* Which top-level "section" a route belongs to, and its label — shared by
 * `Sidebar` (which item gets `.active`) and `Header` (what to show as the
 * current section). One function each, not duplicated per component.
 *
 * The vanilla derived the header's `#page-title` from whichever sidebar
 * link's text matched the current hash (`js/router.js:130-145`,
 * `js/ui.js:689-696`) — subject/notes/quiz/review pages have no sidebar
 * entry of their own, so the vanilla's title (and this one) stays "Library"
 * on all of them, same as it does on `/library` itself.
 *
 * `_updatePageTitle` re-ran on every `applyTranslations()` pass, since the
 * title is just the active nav link's already-translated text — so this
 * takes a `t` the same shape `useTranslation()` returns, and translates
 * exactly the sections the vanilla's sidebar itself translates (see
 * Sidebar.tsx's NAV_ITEMS comment: "This week's plan"/"Exams" have no
 * `data-i18n` there either, so they stay literal here too). */

export function isLibrarySection(pathname: string): boolean {
  return (
    pathname.startsWith("/library") ||
    pathname.startsWith("/folders/") ||
    pathname.startsWith("/notes/") ||
    pathname.startsWith("/quiz/") ||
    pathname.startsWith("/review/") ||
    pathname.startsWith("/decks/")
  );
}

export function isNotebooksSection(pathname: string): boolean {
  return pathname.startsWith("/notebooks");
}

export type PrimaryDestination =
  | "dashboard"
  | "library"
  | "plan"
  | "progress"
  | "study_lab";

export function primaryDestinationForPath(
  pathname: string,
): PrimaryDestination | null {
  /* Five destinations (2026-09 redesign). /dashboard redirects to Today, and
     the focus timer is a Plan page now — it was a destination of its own. */
  if (pathname === "/") return "dashboard";
  if (isNotebooksSection(pathname)) return "library";
  if (isLibrarySection(pathname)) return "library";
  if (
    pathname.startsWith("/plan") ||
    pathname.startsWith("/my-week") ||
    pathname.startsWith("/tasks") ||
    pathname.startsWith("/exams") ||
    pathname.startsWith("/timer")
  ) {
    return "plan";
  }
  if (
    pathname.startsWith("/analytics") ||
    pathname.startsWith("/trajectory")
  )
    return "progress";
  if (isStudyLabSection(pathname)) return "study_lab";
  return null;
}

/* The top bar's five destinations: Home (today's work & quick capture),
   Subjects (subjects, lessons, notes, library & notebooks), Practice
   (adaptive sessions, flashcards, quizzes, exam prep, exam traps & marking),
   Plan (week plan, free time, tasks & exams), and Progress (history, mastery &
   forecast). Timer, room and settings belong to none of them. */
export type TopDestination = "home" | "subjects" | "practice" | "plan" | "progress";

export function topDestinationForPath(pathname: string): TopDestination | null {
  if (pathname === "/" || pathname.startsWith("/capture")) return "home";
  if (
    pathname.startsWith("/study") ||
    pathname.startsWith("/exam-prep") ||
    pathname.startsWith("/exam-detective") ||
    pathname.startsWith("/mark") ||
    pathname.startsWith("/feynman") ||
    pathname.startsWith("/review/") ||
    pathname.startsWith("/quiz/") ||
    pathname.startsWith("/tell-apart") ||
    pathname.startsWith("/past-you") ||
    pathname.startsWith("/check-back")
  ) {
    return "practice";
  }
  if (
    pathname.startsWith("/subjects") ||
    pathname.startsWith("/lessons/") ||
    pathname.startsWith("/folders/") ||
    pathname.startsWith("/notes/") ||
    pathname.startsWith("/library") ||
    pathname.startsWith("/decks/") ||
    isNotebooksSection(pathname)
  ) {
    return "subjects";
  }
  if (
    pathname.startsWith("/plan") ||
    pathname.startsWith("/my-week") ||
    pathname.startsWith("/tasks") ||
    pathname.startsWith("/exams")
  ) {
    return "plan";
  }
  if (pathname.startsWith("/analytics") || pathname.startsWith("/trajectory")) {
    return "progress";
  }
  return null;
}

export function isStudyLabSection(pathname: string): boolean {
  /* Canonical routes only. /debugger, /sparring, /premortem, /exam-traps and
     /ai-tutor are <Navigate> redirects, so the router replaces them before any
     of this runs — matching on them here could never fire. */
  /* /solver, /feynman and /viva redirect into a Session now; only the
     debrief page survives under /feynman. Exam Detective is a page again. */
  return ["/study", "/feynman/debrief", "/exam-detective"].some((routePrefix) =>
    pathname.startsWith(routePrefix),
  );
}

export function isCommunitySection(pathname: string): boolean {
  return pathname.startsWith("/room") || pathname.startsWith("/friends");
}

/** What a path in no section is called: an unknown URL, or a page that
 *  titles itself and has no nav entry (/welcome-pro). */
export const FALLBACK_SECTION_LABEL = "Learnora";

export function sectionLabel(
  pathname: string,
  t: (key: TranslationKey) => string,
): string {
  if (pathname === "/") return "Home";
  if (pathname.startsWith("/lessons/")) return "Lesson";
  if (pathname.startsWith("/subjects")) return "Subjects";
  if (pathname.startsWith("/dashboard")) return t("nav_dashboard");
  if (isNotebooksSection(pathname)) return "Notebooks";
  /* A quiz or a review session is an activity, not the Library page; the
     header saying "Library" mid-quiz told the student they were somewhere
     else. The sidebar still lights Library via isLibrarySection. */
  if (pathname.startsWith("/quiz/")) return "Quiz";
  if (pathname.startsWith("/review/")) return "Flashcard review";
  /* The deck editor was in no section at all: the header read "Learnora"
     and no sidebar item was lit, so a student editing cards had no idea
     where in the app they were. */
  if (pathname.startsWith("/decks/")) return "Flashcards";
  if (isLibrarySection(pathname)) return t("nav_library");
  /* Same words as the sidebar row. It said "Focus" there and "Timer" here. */
  if (pathname.startsWith("/timer")) return t("nav_timer");
  if (pathname.startsWith("/tasks")) return t("nav_tasks");
  /* "Progress" everywhere — it is the rail's label and the student's own
     word for this. The page header used to say "Analytics", so one
     destination had two names depending on where you read it. */
  if (pathname.startsWith("/analytics")) return "Progress";
  if (pathname.startsWith("/trajectory")) return "Trajectory";
  if (pathname.startsWith("/study")) return "Study";
  if (pathname.startsWith("/feynman/debrief")) return "Teach debrief";
  if (pathname.startsWith("/exam-detective")) return "Exam traps";
  if (pathname.startsWith("/exam-prep")) return "Exam prep";
  if (pathname.startsWith("/my-week")) return "Free time";
  if (pathname.startsWith("/plan")) return "Plan";
  if (pathname.startsWith("/exams")) return "Exams";
  if (pathname.startsWith("/room")) return "Study Room";
  /* Covers /friends/add/:code too, so an invite link keeps the sidebar's
     Friends item highlighted the way NavLink's own prefix match already
     does — the landing page has no nav entry of its own. */
  if (pathname.startsWith("/friends")) return "Friends";
  if (pathname.startsWith("/settings")) return t("nav_settings");
  return FALLBACK_SECTION_LABEL;
}

/* Routes whose view renders its own page-level hero (eyebrow + title +
 * description, sometimes an action). On those, the shell's Header must not
 * also render a title, or the page prints its own name twice — which is
 * exactly what shipped: `/notebooks` rendered the word "Notebooks" as the
 * shell <h1> and again 150px below as the hub <h1>, and four more routes
 * printed a shell title above a longer restatement of the same thing
 * ("Explain it simply" over the hub's own longer hero title, "Study Room" over
 * "Virtual Study Circle", and so on).
 *
 * Two <h1>s per document is also an accessibility defect independent of how
 * it looks. The rule here is that a page has exactly one title: either the
 * shell supplies it (the common case, for views that are just content) or
 * the view does (these routes, whose heroes carry more than a name). */
const HERO_ROUTES = [
  "/",
  "/library",
  "/study",
  "/feynman",
  "/exam-detective",
  "/exam-prep",
  "/room",
  "/lessons",
  /* The notes page names the lesson in its own serif header. */
  "/notes",
  "/subjects",
  "/analytics",
  /* "Mark my answer" names itself in its PageHeader. */
  "/mark",
  "/classes",
  "/settings",
  /* The planner's four pages share one header (PlanSectionNav); an exam's
     own page and its placement check name the exam themselves. */
  "/plan",
  "/my-week",
  "/tasks",
  "/exams",
  /* "What do you want to learn?" is the capture page's own h1; the shell
     printed a second one above it, and that one just said "Learnora". */
  "/capture",
];

export function viewOwnsPageTitle(pathname: string): boolean {
  return HERO_ROUTES.some(
    (r) => pathname === r || pathname.startsWith(`${r}/`),
  );
}
