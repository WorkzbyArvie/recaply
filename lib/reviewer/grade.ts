// Server-side grading + mastery math. Pure; no Prisma imports so the self-check can run it.
import type { Answer, StudyItemTypeValue } from "./generate.ts";

export type SelfRatingValue = "GOT_IT" | "SHAKY" | "MISSED";
export const SELF_RATINGS: SelfRatingValue[] = ["GOT_IT", "SHAKY", "MISSED"];

export const normalize = (s: string) =>
  s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/\b(the|a|an)\b/g, "").replace(/[^a-z0-9]+/g, " ").trim();

function editDistance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]!;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = row[j]!;
      row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return row[b.length]!;
}

/** Returns null when the response has the wrong shape for this item type. */
export function grade(type: StudyItemTypeValue, answer: Answer, response: unknown): { isCorrect: boolean } | null {
  const r = (response ?? {}) as Record<string, unknown>;
  switch (type) {
    case "MULTIPLE_CHOICE":
      if (answer.kind !== "choice" || !Number.isInteger(r.index)) return null;
      return { isCorrect: r.index === answer.index };
    case "TRUE_FALSE":
      if (answer.kind !== "bool" || typeof r.value !== "boolean") return null;
      return { isCorrect: r.value === answer.value };
    case "SHORT_RECALL": {
      if (answer.kind !== "recall" || typeof r.text !== "string" || r.text.length > 500) return null;
      const given = normalize(r.text);
      if (!given) return { isCorrect: false };
      // Tolerate small typos: one edit per 6 characters.
      return { isCorrect: answer.accepted.some((a) => editDistance(given, normalize(a)) <= Math.floor(normalize(a).length / 6)) };
    }
    case "FLASHCARD":
      return null; // flashcards are self-rated, never quiz-graded
  }
}

const RATING_SCORE: Record<SelfRatingValue, number> = { GOT_IT: 1, SHAKY: 0.5, MISSED: 0 };
export const ratingScore = (r: SelfRatingValue) => RATING_SCORE[r];

/** Exponential moving average toward the latest score; weight rises as mastery falls (weak-first ordering). */
export function nextMastery(current: number, score: number) {
  const mastery = Math.round((current + 0.3 * (score - current)) * 10000) / 10000;
  const weight = Math.round((1 + 2 * (1 - mastery)) * 1000) / 1000;
  return { mastery, weight };
}
