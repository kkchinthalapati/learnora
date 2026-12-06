import { supabase } from "../lib/supabase";
import { requireUserId } from "./session";
import type { Flashcard, FlashcardDue } from "./types";

/** Route slugs that stand for a computed set of cards, not a flashcard_decks
 *  row. They are not UUIDs, so they must never reach a `deck_id` filter
 *  (Postgres answers 400 "invalid input syntax for type uuid"). */
export const DAILY_DRILL_DECK_ID = "daily-drill";
export const VIRTUAL_DECK_IDS: readonly string[] = [DAILY_DRILL_DECK_ID];
export const isVirtualDeckId = (id: string): boolean => VIRTUAL_DECK_IDS.includes(id);

export const CARD_MEDIA_BUCKET = "card-media";
export const MAX_CARD_IMAGE_BYTES = 5 * 1024 * 1024;
export const ALLOWED_CARD_IMAGE_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
];

/** Cards per insert request when importing. */
export const IMPORT_CHUNK_SIZE = 500;

/** What a student can set on a card. Scheduling columns are deliberately not
 *  here — see `update`. */
export interface CardFields {
  front: string;
  back: string;
  frontImagePath?: string | null;
  backImagePath?: string | null;
}

/** A card's scheduling columns as they stood before a review — everything
 *  `updateReview` writes, so `restoreReview` can put all of it back. */
export interface ReviewScheduleSnapshot {
  nextReviewDate: string | null;
  interval: number;
  ease: number;
  stability: number | null;
  difficulty: number | null;
  /** `undefined` when the card was read before the column existed. */
  lastReviewedAt?: string | null;
}

/* Set once the database says `flashcards.last_reviewed_at` does not exist (a
 * build shipped ahead of supabase/migrations/20260929020000_…), so later
 * reviews go straight to the old unconditional write. Same pattern as
 * api/profile.ts's `settingsColumnMissing`. */
let lastReviewedColumnMissing = false;

function isMissingLastReviewedColumn(error: {
  code?: string;
  message?: string;
}): boolean {
  return (
    error.code === "42703" ||
    error.code === "PGRST204" ||
    /last_reviewed_at/i.test(error.message ?? "")
  );
}

/* Direct port of js/api.js's `Flashcards` object (:697-782). */
export const flashcardsApi = {
  async fetchByDeck(deckId: string): Promise<Flashcard[]> {
    if (!deckId || isVirtualDeckId(deckId)) return [];
    const userId = await requireUserId();
    const { data, error } = await supabase
      .from("flashcards")
      .select("*")
      .eq("deck_id", deckId)
      .eq("user_id", userId);
    if (error) throw new Error(error.message);
    return data ?? [];
  },

  async addBatch(
    deckId: string,
    cards: { front: string; back: string }[],
  ): Promise<Flashcard[]> {
    const userId = await requireUserId();
    const inserts = cards.map((c) => ({
      user_id: userId,
      deck_id: deckId,
      front: c.front,
      back: c.back,
    }));
    const { data, error } = await supabase
      .from("flashcards")
      .insert(inserts)
      .select();
    if (error) throw new Error(error.message);
    return data ?? [];
  },

  /* An imported deck can be thousands of cards. One insert that size is a
   * multi-megabyte request that can time out as a whole, so it goes in
   * chunks, in order. Each chunk is one statement, so a failure never leaves
   * a chunk half-written; `onProgress` gets the running total. */
  async addInChunks(
    deckId: string,
    cards: { front: string; back: string }[],
    onProgress?: (added: number) => void,
    chunkSize = IMPORT_CHUNK_SIZE,
  ): Promise<number> {
    let added = 0;
    for (let i = 0; i < cards.length; i += chunkSize) {
      const chunk = cards.slice(i, i + chunkSize);
      await flashcardsApi.addBatch(deckId, chunk);
      added += chunk.length;
      onProgress?.(added);
    }
    return added;
  },

  /* Card images live in the private `card-media` bucket, filed under the
   * owner's user id — the prefix the bucket's RLS policies check. They are
   * read back through short-lived signed URLs, the same shape
   * `materials.storage_path` uses. */
  async uploadImage(file: File): Promise<string> {
    const userId = await requireUserId();
    if (file.size > MAX_CARD_IMAGE_BYTES) {
      throw new Error("That image is larger than 5 MB. Try a smaller one.");
    }
    if (!ALLOWED_CARD_IMAGE_TYPES.includes(file.type)) {
      throw new Error("Card images must be a PNG, JPEG, WebP or GIF.");
    }

    const ext = file.name.split(".").pop()?.toLowerCase() || "png";
    const path = `${userId}/${Math.random().toString(36).substring(2)}_${Date.now()}.${ext}`;

    const { error } = await supabase.storage
      .from(CARD_MEDIA_BUCKET)
      .upload(path, file, { contentType: file.type });
    if (error) throw new Error(error.message);
    return path;
  },

  /* Best-effort: an image the student replaced or removed is no longer
   * referenced by any row, so failing to delete the object leaks storage but
   * must not fail the edit that already succeeded. */
  async removeImage(path: string): Promise<void> {
    const { error } = await supabase.storage
      .from(CARD_MEDIA_BUCKET)
      .remove([path]);
    if (error) {
      console.error("[flashcardsApi.removeImage] cleanup failed", error.message);
    }
  },

  async getImageUrl(path: string): Promise<string> {
    const { data, error } = await supabase.storage
      .from(CARD_MEDIA_BUCKET)
      .createSignedUrl(path, 3600);
    if (error) throw new Error(error.message);
    return data.signedUrl;
  },

  /* Single-card create/edit/delete. The deck was previously write-only from
   * the student's side: cards arrived in AI-generated batches and the only
   * way to remove a bad one was to delete the whole deck. A model that
   * mangles one card in thirty made the other twenty-nine collateral. */
  async add(deckId: string, card: CardFields): Promise<Flashcard> {
    const userId = await requireUserId();
    const { data, error } = await supabase
      .from("flashcards")
      .insert([
        {
          user_id: userId,
          deck_id: deckId,
          front: card.front,
          back: card.back,
          front_image_path: card.frontImagePath ?? null,
          back_image_path: card.backImagePath ?? null,
        },
      ])
      .select()
      .single();
    if (error) throw new Error(error.message);
    return data;
  },

  /* Editing only touches the card's text. Its scheduling columns are left
   * alone deliberately: fixing a typo on the back of a card is not evidence
   * about how well it is remembered, and resetting the schedule would punish
   * the student for correcting it. */
  async update(cardId: string, fields: CardFields): Promise<Flashcard> {
    const userId = await requireUserId();
    const { data, error } = await supabase
      .from("flashcards")
      .update({
        front: fields.front,
        back: fields.back,
        front_image_path: fields.frontImagePath ?? null,
        back_image_path: fields.backImagePath ?? null,
      })
      .eq("id", cardId)
      .eq("user_id", userId)
      .select()
      .single();
    if (error) throw new Error(error.message);
    return data;
  },

  async delete(cardId: string): Promise<void> {
    const userId = await requireUserId();
    const { error } = await supabase
      .from("flashcards")
      .delete()
      .eq("id", cardId)
      .eq("user_id", userId);
    if (error) throw new Error(error.message);
  },

  /* Stability and difficulty are written alongside the legacy columns: the
   * scheduler derives every future interval from them, so a review that
   * dropped them (as this did) made the next review start from scratch. They
   * are optional because a queued offline review recorded by an older build
   * carries only the legacy three. */
  /* `reviewedAt` is when the student graded the card, which for a review
   * replayed from the offline queue can be long before this write. The write
   * only lands if the card's stored `last_reviewed_at` is older (or unset), so
   * the newest review wins whichever device or queue delivers it last, and a
   * replay of a review that already landed matches no row — a no-op, never a
   * second application. Until the column is deployed this degrades to the old
   * unconditional write. */
  async updateReview(
    cardId: string,
    nextReviewDate: string,
    interval: number,
    ease: number,
    memory?: { stability?: number; difficulty?: number },
    reviewedAt: string = new Date().toISOString(),
  ): Promise<void> {
    const userId = await requireUserId();
    const update: Record<string, unknown> = {
      next_review_date: nextReviewDate,
      srs_interval: interval,
      ease_factor: ease,
    };
    if (typeof memory?.stability === "number") update.stability = memory.stability;
    if (typeof memory?.difficulty === "number") update.difficulty = memory.difficulty;

    if (!lastReviewedColumnMissing) {
      const { error } = await supabase
        .from("flashcards")
        .update({ ...update, last_reviewed_at: reviewedAt })
        .eq("id", cardId)
        .eq("user_id", userId)
        .or(`last_reviewed_at.is.null,last_reviewed_at.lt.${reviewedAt}`);
      if (!error) return;
      if (!isMissingLastReviewedColumn(error)) throw new Error(error.message);
      lastReviewedColumnMissing = true;
    }

    const { error } = await supabase
      .from("flashcards")
      .update(update)
      .eq("id", cardId)
      .eq("user_id", userId);
    if (error) throw new Error(error.message);
  },

  /* Undo of one review: puts back the scheduling columns `updateReview`
   * overwrote. `updateReview` only ever moves `last_reviewed_at` forward, so
   * it cannot carry a card back to an older state; this write goes the other
   * way and is guarded the other way — it only lands while the card still
   * holds the exact review being undone (`undoneReviewedAt`). A review that
   * never reached the server, or one a second device has already replaced
   * with a newer review, matches no row and is left alone. Until the column
   * is deployed there is nothing to match on, and this degrades to an
   * unconditional restore, as `updateReview` does. */
  async restoreReview(
    cardId: string,
    previous: ReviewScheduleSnapshot,
    undoneReviewedAt: string,
  ): Promise<void> {
    const userId = await requireUserId();
    const update: Record<string, unknown> = {
      next_review_date: previous.nextReviewDate,
      srs_interval: previous.interval,
      ease_factor: previous.ease,
      stability: previous.stability,
      difficulty: previous.difficulty,
    };

    if (!lastReviewedColumnMissing) {
      const { error } = await supabase
        .from("flashcards")
        .update({ ...update, last_reviewed_at: previous.lastReviewedAt ?? null })
        .eq("id", cardId)
        .eq("user_id", userId)
        .eq("last_reviewed_at", undoneReviewedAt);
      if (!error) return;
      if (!isMissingLastReviewedColumn(error)) throw new Error(error.message);
      lastReviewedColumnMissing = true;
    }

    const { error } = await supabase
      .from("flashcards")
      .update(update)
      .eq("id", cardId)
      .eq("user_id", userId);
    if (error) throw new Error(error.message);
  },

  /* Never-reviewed cards have a NULL next_review_date and are due
   * immediately — `.lte()` alone silently excludes them, so a brand-new deck
   * reported "0 due" while the review screen (which treats NULL as due)
   * happily served the same cards. */
  async fetchDueCount(): Promise<number> {
    const userId = await requireUserId();
    const { count, error } = await supabase
      .from("flashcards")
      .select("*", { count: "exact", head: true })
      .eq("user_id", userId)
      .or(
        `next_review_date.is.null,next_review_date.lte.${new Date().toISOString()}`,
      );
    if (error) throw new Error(error.message);
    return count ?? 0;
  },

  async fetchAllDue(limit = 50): Promise<FlashcardDue[]> {
    const userId = await requireUserId();
    const { data, error } = await supabase
      .from("flashcards")
      .select("*, flashcard_decks(title)")
      .eq("user_id", userId)
      .or(
        `next_review_date.is.null,next_review_date.lte.${new Date().toISOString()}`,
      )
      .order("next_review_date", { ascending: true, nullsFirst: true })
      .limit(limit);
    if (error) throw new Error(error.message);
    return (data ?? []) as FlashcardDue[];
  },

  /* The offline copy (lib/offlineCards.ts): every card that is due now or
   * will fall due before `beforeIso`, so a student who goes offline tonight
   * still has tomorrow's cards. Same NULL-means-due rule as fetchAllDue. */
  async fetchDueBefore(beforeIso: string, limit = 500): Promise<Flashcard[]> {
    const userId = await requireUserId();
    const { data, error } = await supabase
      .from("flashcards")
      .select("*")
      .eq("user_id", userId)
      .or(`next_review_date.is.null,next_review_date.lte.${beforeIso}`)
      .order("next_review_date", { ascending: true, nullsFirst: true })
      .limit(limit);
    if (error) throw new Error(error.message);
    return data ?? [];
  },

  async fetchWeakDecks(limit = 5): Promise<string[]> {
    const userId = await requireUserId();
    const { data, error } = await supabase
      .from("flashcards")
      .select("ease_factor, flashcard_decks!inner(title)")
      .eq("user_id", userId)
      .lt("ease_factor", 2.1)
      .order("ease_factor", { ascending: true })
      .limit(50);
    if (error) throw new Error(error.message);

    const counts: Record<string, number> = {};
    (data ?? []).forEach((row: any) => {
      const title = row.flashcard_decks?.title;
      if (title) counts[title] = (counts[title] || 0) + 1;
    });

    return Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, limit)
      .map(([title]) => title);
  },

  async fetchAll(): Promise<Flashcard[]> {
    const userId = await requireUserId();
    const { data, error } = await supabase
      .from("flashcards")
      .select("*")
      .eq("user_id", userId);
    if (error) throw new Error(error.message);
    return data ?? [];
  },
};
