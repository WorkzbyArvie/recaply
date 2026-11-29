import { NextResponse } from "next/server";
import { getAuthUserId } from "@/lib/auth/session";
import { jsonError, log } from "@/lib/http";
import { regenerateQuiz, ServiceError } from "@/lib/reviewer/service";
import { isUuid } from "@/lib/uploads";

/** Reshuffle choices/true-false variants. Items with unchanged prompts keep their mastery. */
export async function POST(_req: Request, ctx: { params: Promise<{ reviewerId: string }> }) {
  const userId = await getAuthUserId();
  if (!userId) return jsonError(401, "Not authenticated.");
  const { reviewerId } = await ctx.params;
  if (!isUuid(reviewerId)) return jsonError(404, "Reviewer not found.");
  try {
    await regenerateQuiz(userId, reviewerId, Date.now() % 1_000_000);
    log("quiz.regenerated", { userId, reviewerId });
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof ServiceError) return jsonError(err.status, err.message);
    throw err;
  }
}
