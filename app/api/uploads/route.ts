import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getAuthUserId } from "@/lib/auth/session";
import { rateLimit } from "@/lib/auth/rate-limit";
import { jsonError, log, readJson } from "@/lib/http";
import { assetKey, createSignedUpload } from "@/lib/storage";
import { parseUploadRequest } from "@/lib/uploads";

/** Step 1 of an upload: reserve assets and hand back one-time signed upload URLs. */
export async function POST(req: Request) {
  const userId = await getAuthUserId();
  if (!userId) return jsonError(401, "Not authenticated.");
  const limit = await rateLimit(`uploads:${userId}`, 60, 60 * 60 * 1000);
  if (!limit.allowed) return jsonError(429, "Upload limit reached. Try again later.", { "Retry-After": String(limit.retryAfterSec) });

  const parsed = parseUploadRequest(await readJson(req));
  if (!parsed.ok) return jsonError(400, parsed.error);
  const { files, batch } = parsed.value;

  const batchId = batch ? randomUUID() : null;
  const rows = files.map((f, i) => {
    const id = randomUUID();
    return {
      id,
      userId,
      kind: f.kind,
      originalName: f.originalName,
      mimeType: f.mimeType,
      sizeBytes: BigInt(f.sizeBytes),
      storageKey: assetKey(userId, id, f.fileName),
      batchId,
      batchOrder: i,
    };
  });
  await db.uploadedAsset.createMany({ data: rows });
  const uploads = await Promise.all(
    rows.map(async (r) => ({ assetId: r.id, kind: r.kind, ...(await createSignedUpload(r.storageKey)) })),
  );
  log("uploads.reserved", { userId, count: rows.length, batchId });
  return NextResponse.json({ batchId, uploads }, { status: 201 });
}
