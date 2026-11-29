import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getAuthUserId } from "@/lib/auth/session";
import { jsonError, log, readJson } from "@/lib/http";
import type { Answer } from "@/lib/reviewer/generate";
import { nextMastery, ratingScore, SELF_RATINGS, type SelfRatingValue } from "@/lib/reviewer/grade";
import { parseLimit } from "@/lib/reviewer/input";
import { isUuid } from "@/lib/uploads";

type Params = { params: Promise<{ reviewerId: string }> };

/** Weak-first deck. Flashcards are self-rated, so the back of the card is included. */
export async function GET(req: Request, ctx: Params) {
  const userId = await getAuthUserId();
  if (!userId) return jsonError(401, "Not authenticated.");
  const { reviewerId } = await ctx.params;
  if (!isUuid(reviewerId)) return jsonError(404, "Reviewer not found.");
  const limit = parseLimit(new URL(req.url).searchParams.get("limit"), 20, 100);

  const cards = await db.studyItem.findMany({
    where: { userId, reviewerId, type: "FLASHCARD" },
    orderBy: [{ mastery: "asc" }, { weight: "desc" }, { lastStudiedAt: { sort: "asc", nulls: "first" } }, { id: "asc" }],
    take: limit,
    select: {
      id: true, prompt: true, answer: true, mastery: true, lastRating: true,
      sourceBlock: { select: { id: true, assetId: true, sourceKind: true, sourceIndex: true } },
    },
  });
  return NextResponse.json({
    cards: cards.map((c) => ({
      id: c.id,
      front: c.prompt,
      back: (c.answer as Answer).kind === "text" ? (c.answer as { text: string }).text : "",
      mastery: c.mastery.toNumber(),
      lastRating: c.lastRating,
      source: c.sourceBlock,
    })),
  });
}

/** Body: { studyItemId, rating: "GOT_IT" | "SHAKY" | "MISSED" } */
export async function POST(req: Request, ctx: Params) {
  const userId = await getAuthUserId();
  if (!userId) return jsonError(401, "Not authenticated.");
  const { reviewerId } = await ctx.params;
  if (!isUuid(reviewerId)) return jsonError(404, "Reviewer not found.");
  const body = (await readJson(req)) as { studyItemId?: unknown; rating?: unknown } | undefined;
  if (!isUuid(body?.studyItemId)) return jsonError(400, "studyItemId is required.");
  if (!SELF_RATINGS.includes(body.rating as SelfRatingValue)) return jsonError(400, "rating must be GOT_IT, SHAKY or MISSED.");
  const rating = body.rating as SelfRatingValue;
  const studyItemId = body.studyItemId;

  const result = await db.$transaction(async (tx) => {
    const item = await tx.studyItem.findFirst({
      where: { userId, reviewerId, id: studyItemId, type: "FLASHCARD" },
      select: { mastery: true },
    });
    if (!item) return null;
    const score = ratingScore(rating);
    const next = nextMastery(item.mastery.toNumber(), score);
    await tx.studyAttempt.create({ data: { userId, studyItemId, rating, score } });
    await tx.studyItem.update({
      where: { userId_id: { userId, id: studyItemId } },
      data: { mastery: next.mastery, weight: next.weight, lastRating: rating, lastStudiedAt: new Date() },
    });
    return next;
  });
  if (!result) return jsonError(404, "Flashcard not found.");
  log("flashcard.rated", { userId, reviewerId, studyItemId, rating });
  return NextResponse.json(result);
}
