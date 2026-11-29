import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getAuthUserId } from "@/lib/auth/session";
import { jsonError, log } from "@/lib/http";
import { isUuid } from "@/lib/uploads";

/** Re-queue a FAILED extraction with a fresh attempt budget. Only FAILED jobs move, so this is race-safe. */
export async function POST(_req: Request, ctx: { params: Promise<{ assetId: string }> }) {
  const userId = await getAuthUserId();
  if (!userId) return jsonError(401, "Not authenticated.");
  const { assetId } = await ctx.params;
  if (!isUuid(assetId)) return jsonError(404, "Upload not found.");
  const res = await db.extractionJob.updateMany({
    where: { userId, assetId, status: "FAILED" },
    data: { status: "QUEUED", attempts: 0, errorCode: null, errorMessage: null, lockedUntil: null, startedAt: null, finishedAt: null, queuedAt: new Date() },
  });
  if (res.count === 0) return jsonError(409, "Only failed files can be retried.");
  log("job.retry_requested", { userId, assetId });
  return NextResponse.json({ ok: true });
}
