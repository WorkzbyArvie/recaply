import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getAuthUserId } from "@/lib/auth/session";
import { jsonError, log, readJson } from "@/lib/http";
import { isUuid, parseBatchArrangement } from "@/lib/uploads";

/** Reorder + rotate a photo batch. Allowed only before the batch is queued for processing. */
export async function PATCH(req: Request, ctx: { params: Promise<{ batchId: string }> }) {
  const userId = await getAuthUserId();
  if (!userId) return jsonError(401, "Not authenticated.");
  const { batchId } = await ctx.params;
  if (!isUuid(batchId)) return jsonError(404, "Batch not found.");
  const parsed = parseBatchArrangement(await readJson(req));
  if (!parsed.ok) return jsonError(400, parsed.error);

  const assets = await db.uploadedAsset.findMany({
    where: { userId, batchId },
    select: { id: true, job: { select: { id: true } } },
  });
  if (assets.length === 0) return jsonError(404, "Batch not found.");
  if (assets.some((a) => a.job)) return jsonError(409, "This batch is already being processed.");
  const ids = new Set(assets.map((a) => a.id));
  if (parsed.value.length !== ids.size || parsed.value.some((it) => !ids.has(it.assetId))) {
    return jsonError(400, "items must list every photo in the batch exactly once.");
  }

  await db.$transaction(
    parsed.value.map((it, i) =>
      db.uploadedAsset.update({
        where: { userId_id: { userId, id: it.assetId } },
        data: { batchOrder: i, rotation: it.rotation },
      }),
    ),
  );
  log("batches.arranged", { userId, batchId, count: ids.size });
  return NextResponse.json({ ok: true });
}
