/* Topic identity across the app.
 *
 * A topic is a deck title in the trajectory model, a free-text task on the
 * timer, a concept in Feynman, a subject in Viva. None of those agree on
 * capitalisation or punctuation, and they never will, so evidence is keyed by
 * a normalised form and matched loosely — the same `includes` rule
 * `buildTopicStates` already uses for quiz weak-topics. */

export function normaliseTopicKey(label: string): string {
  return label
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Words that carry no distinguishing meaning in a concept or topic name.
 *  Shared between misconception deduping (`conceptKey`) and adaptive
 *  understanding matching (`canonicalTopicKey`). */
export const CONCEPT_FILLER = new Set([
  "the",
  "a",
  "an",
  "of",
  "in",
  "on",
  "for",
  "to",
  "and",
  "or",
  "is",
  "are",
  "that",
  "this",
  "how",
  "why",
  "what",
  "when",
  "with",
  "about",
  "student",
  "thinks",
  "believes",
  "confusion",
  "misconception",
  "concept",
  "rule",
  "idea",
]);

function singulariseWord(w: string): string {
  return w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w;
}

/**
 * Canonical, word-order-independent key for a topic or concept label.
 *
 * Strips accents, possessives, punctuation, single-character leftovers, and
 * filler words, optionally lightly singularises, then deduplicates and sorts
 * alphabetically so "Conservation of mass", "the mass conservation", and
 * stored `concept_key` values ("conservation mass") resolve to one key.
 */
export function canonicalTopicKey(
  raw: string,
  options: { singularise?: boolean; maxLength?: number } = {},
): string {
  const { singularise = true, maxLength = 120 } = options;
  const cleaned = raw
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    /* Possessives before punctuation so "Châtelier's" and "Chatelier" agree. */
    .replace(/['’]s\b/g, "");

  const wordsList = cleaned
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1 && !CONCEPT_FILLER.has(w))
    .map((w) => (singularise ? singulariseWord(w) : w));

  if (wordsList.length === 0) {
    return raw.toLowerCase().replace(/\s+/g, " ").trim().slice(0, maxLength);
  }

  return [...new Set(wordsList)].sort().join(" ").slice(0, maxLength);
}

/**
 * Resolve which candidate topic key a misconception (`concept` + stored
 * `conceptKey`) belongs to, or `null` if none match unambiguously.
 *
 * Precedence:
 *  1. Exact `normaliseTopicKey` match against a candidate's key or label.
 *  2. Exact `canonicalTopicKey` match (filler-stripped, accent-stripped,
 *     word-order-independent) against a candidate's key or label.
 *  3. Unambiguous `bestTopicMatch` against candidate labels/keys.
 */
export function resolveTopicKeyForConcept(
  concept: string,
  conceptKeyFallback: string | undefined,
  candidates: ReadonlyArray<{ key: string; label?: string }>,
): string | null {
  if (candidates.length === 0) return null;
  const normConcept = normaliseTopicKey(concept);
  const normFallback = conceptKeyFallback ? normaliseTopicKey(conceptKeyFallback) : "";

  for (const c of candidates) {
    const cKeyNorm = normaliseTopicKey(c.key);
    const cLabelNorm = c.label ? normaliseTopicKey(c.label) : "";
    if (
      (normConcept && (cKeyNorm === normConcept || cLabelNorm === normConcept)) ||
      (normFallback && (cKeyNorm === normFallback || cLabelNorm === normFallback))
    ) {
      return c.key;
    }
  }

  const canonConcept = concept.trim() ? canonicalTopicKey(concept) : "";
  const canonFallback = conceptKeyFallback?.trim()
    ? canonicalTopicKey(conceptKeyFallback)
    : "";

  for (const c of candidates) {
    const cKeyCanon = canonicalTopicKey(c.key);
    const cLabelCanon = c.label ? canonicalTopicKey(c.label) : "";
    if (
      (canonConcept && (cKeyCanon === canonConcept || cLabelCanon === canonConcept)) ||
      (canonFallback && (cKeyCanon === canonFallback || cLabelCanon === canonFallback))
    ) {
      return c.key;
    }
  }

  const candidateLabels = candidates.map((c) => c.label?.trim() || c.key);
  const probe = concept.trim() || conceptKeyFallback || "";
  const idx = probe ? bestTopicMatch(probe, candidateLabels) : -1;
  return idx !== -1 ? candidates[idx].key : null;
}

/* Words, lightly singularised, so "Cells" and "cell" agree. */
function words(key: string): string[] {
  return key
    .split(" ")
    .filter(Boolean)
    .map((w) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w));
}

/** True when every word of the shorter key appears as a whole word in the
 *  longer one. Empty never matches.
 *
 *  This used to be raw substring containment, so a quiz weak topic "pH"
 *  matched a deck titled "Photosynthesis" ("ph" is inside "photo…") and
 *  pulled its forecast down, and "art" matched "Heart". Whole words keep the
 *  loose matching this exists for ("Enzymes" ~ "Enzymes and rates") without
 *  those collisions. */
export function topicMatches(a: string, b: string): boolean {
  const wa = words(normaliseTopicKey(a));
  const wb = words(normaliseTopicKey(b));
  if (!wa.length || !wb.length) return false;
  const [short, long] = wa.length <= wb.length ? [wa, wb] : [wb, wa];
  const longSet = new Set(long);
  return short.every((w) => longSet.has(w));
}

/** Share of words two labels have in common (Jaccard), 0-1. */
function overlap(a: string, b: string): number {
  const wa = new Set(words(normaliseTopicKey(a)));
  const wb = new Set(words(normaliseTopicKey(b)));
  if (!wa.size || !wb.size) return 0;
  let shared = 0;
  for (const w of wa) if (wb.has(w)) shared += 1;
  return shared / (wa.size + wb.size - shared);
}

/** The one candidate `label` belongs to, by index, or -1.
 *
 *  `topicMatches` answers "could these be the same topic", and every place
 *  that used it as "this evidence belongs here" let one label feed several
 *  topics at once: a quiz answer on "Cells" counted toward "Cell division",
 *  "Cell transport" and "Specialised cells" alike. Evidence has to land in
 *  one place, so this picks: an exact normalised match first; otherwise the
 *  `topicMatches` candidate sharing the most words. A tie is ambiguous and
 *  attributes nothing — unattributed evidence is honest, evidence counted
 *  three times is not. */
export function bestTopicMatch(label: string, candidates: readonly string[]): number {
  const key = normaliseTopicKey(label);
  if (!key) return -1;
  const exact = candidates.findIndex((c) => normaliseTopicKey(c) === key);
  if (exact !== -1) return exact;
  let best = -1;
  let bestScore = 0;
  let tied = false;
  candidates.forEach((c, i) => {
    if (!topicMatches(label, c)) return;
    const score = overlap(label, c);
    if (score > bestScore + 1e-9) {
      best = i;
      bestScore = score;
      tied = false;
    } else if (Math.abs(score - bestScore) <= 1e-9) {
      tied = true;
    }
  });
  return tied ? -1 : best;
}
