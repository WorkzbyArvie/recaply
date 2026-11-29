import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getAuthUserId } from "@/lib/auth/session";
import { jsonError, log } from "@/lib/http";
import { queueJobs } from "@/lib/jobs";
import { isUuid } from "@/lib/uploads";

/** Queue every photo in the batch for OCR. Idempotent. */
export async function POST(_req: Request, ctx: { params: Promise<{ batchId: string }> }) {
  const userId = await getAuthUserId();
  if (!userId) return jsonError(401, "Not authenticated.");
  const { batchId } = await ctx.params;
  if (!isUuid(batchId)) return jsonError(404, "Batch not found.");

  const assets = await db.uploadedAsset.findMany({ where: { userId, batchId }, select: { id: true, status: true } });
  if (assets.length === 0) return jsonError(404, "Batch not found.");
  if (assets.some((a) => a.status !== "UPLOADED")) return jsonError(409, "Some photos haven't finished uploading.");

  await db.$transaction((tx) => queueJobs(tx, userId, assets.map((a) => a.id)));
  log("batches.queued", { userId, batchId, count: assets.length });
  return NextResponse.json({ ok: true, queued: assets.length });
}
