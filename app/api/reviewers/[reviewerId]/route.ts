import { NextResponse } from "next/server";
import { getAuthUserId } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { jsonError, log } from "@/lib/http";
import { getReviewerDetail } from "@/lib/reviewer/service";
import { isUuid } from "@/lib/uploads";

/** Canonical reviewer: every comfort mode (Quick Scan, Guided Notes, Calm) is a projection of this. */
export async function GET(_req: Request, ctx: { params: Promise<{ reviewerId: string }> }) {
  const userId = await getAuthUserId();
  if (!userId) return jsonError(401, "Not authenticated.");
  const { reviewerId } = await ctx.params;
  if (!isUuid(reviewerId)) return jsonError(404, "Reviewer not found.");
  const detail = await getReviewerDetail(userId, reviewerId);
  return detail ? NextResponse.json(detail) : jsonError(404, "Reviewer not found.");
}

/** Delete a reviewer with its sections, study items and attempts. Source files are kept. */
export async function DELETE(_req: Request, ctx: { params: Promise<{ reviewerId: string }> }) {
  const userId = await getAuthUserId();
  if (!userId) return jsonError(401, "Not authenticated.");
  const { reviewerId } = await ctx.params;
  if (!isUuid(reviewerId)) return jsonError(404, "Reviewer not found.");
  const res = await db.reviewer.deleteMany({ where: { userId, id: reviewerId } });
  if (res.count === 0) return jsonError(404, "Reviewer not found.");
  log("reviewer.deleted", { userId, reviewerId });
  return NextResponse.json({ ok: true });
}

// Status is polled while a reviewer builds; never serve it from cache.
export const dynamic = "force-dynamic";
