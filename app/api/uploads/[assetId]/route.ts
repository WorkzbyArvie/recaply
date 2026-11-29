import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getAuthUserId } from "@/lib/auth/session";
import { jsonError, log } from "@/lib/http";
import type { AssetStatusDto } from "@/lib/jobs";
import { removeObjects, signedDownloadUrl } from "@/lib/storage";
import { isUuid } from "@/lib/uploads";

/** Asset + extraction status, with a 60-second signed preview URL once the bytes exist. */
export async function GET(_req: Request, ctx: { params: Promise<{ assetId: string }> }) {
  const userId = await getAuthUserId();
  if (!userId) return jsonError(401, "Not authenticated.");
  const { assetId } = await ctx.params;
  if (!isUuid(assetId)) return jsonError(404, "Upload not found.");

  const asset = await db.uploadedAsset.findUnique({
    where: { userId_id: { userId, id: assetId } },
    select: {
      id: true, kind: true, originalName: true, status: true, batchId: true, batchOrder: true, rotation: true, storageKey: true,
      job: { select: { status: true, attempts: true, errorCode: true, errorMessage: true, pagesTotal: true, pagesDone: true } },
    },
  });
  if (!asset) return jsonError(404, "Upload not found.");

  const { storageKey, ...dto } = asset;
  const previewUrl = asset.status === "UPLOADED" ? await signedDownloadUrl(storageKey, 60) : null;
  return NextResponse.json({ ...(dto satisfies AssetStatusDto), previewUrl });
}

/** Delete a file: DB rows first (cascades blocks, job, citations, linked study items), then the stored object. */
export async function DELETE(_req: Request, ctx: { params: Promise<{ assetId: string }> }) {
  const userId = await getAuthUserId();
  if (!userId) return jsonError(401, "Not authenticated.");
  const { assetId } = await ctx.params;
  if (!isUuid(assetId)) return jsonError(404, "Upload not found.");

  const asset = await db.uploadedAsset.findUnique({ where: { userId_id: { userId, id: assetId } }, select: { storageKey: true } });
  if (!asset) return jsonError(404, "Upload not found.");
  await db.uploadedAsset.delete({ where: { userId_id: { userId, id: assetId } } });
  try {
    await removeObjects([asset.storageKey]);
  } catch (err) {
    // Row is gone, so the object is unreachable (private bucket, no signed URL can be minted); log for cleanup.
    log("storage.orphan", { userId, assetId, error: (err as Error).message });
  }
  log("uploads.deleted", { userId, assetId });
  return NextResponse.json({ ok: true });
}
