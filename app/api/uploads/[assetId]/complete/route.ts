import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getAuthUserId } from "@/lib/auth/session";
import { jsonError, log } from "@/lib/http";
import { queueJobs } from "@/lib/jobs";
import { objectSize } from "@/lib/storage";
import { isUuid } from "@/lib/uploads";

/** Step 2: client confirms the bytes landed. Single files are queued now; batch photos wait for /process. */
export async function POST(_req: Request, ctx: { params: Promise<{ assetId: string }> }) {
  const userId = await getAuthUserId();
  if (!userId) return jsonError(401, "Not authenticated.");
  const { assetId } = await ctx.params;
  if (!isUuid(assetId)) return jsonError(404, "Upload not found.");

  const asset = await db.uploadedAsset.findUnique({
    where: { userId_id: { userId, id: assetId } },
    select: { id: true, status: true, storageKey: true, sizeBytes: true, batchId: true },
  });
  if (!asset) return jsonError(404, "Upload not found.");

  if (asset.status === "PENDING_UPLOAD") {
    const size = await objectSize(asset.storageKey);
    if (size === null) return jsonError(409, "The file hasn't finished uploading yet.");
    if (asset.sizeBytes !== null && BigInt(size) !== asset.sizeBytes) {
      return jsonError(409, "The uploaded file size doesn't match. Upload it again.");
    }
    await db.$transaction(async (tx) => {
      await tx.uploadedAsset.update({ where: { userId_id: { userId, id: assetId } }, data: { status: "UPLOADED" } });
      if (!asset.batchId) await queueJobs(tx, userId, [assetId]);
    });
    log("uploads.completed", { userId, assetId, queued: !asset.batchId });
  }
  return NextResponse.json({ ok: true, queued: !asset.batchId });
}
