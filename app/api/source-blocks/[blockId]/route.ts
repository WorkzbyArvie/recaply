import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getAuthUserId } from "@/lib/auth/session";
import { LOW_CONFIDENCE_THRESHOLD } from "@/lib/extraction/types";
import { jsonError, log, readJson } from "@/lib/http";
import { isUuid } from "@/lib/uploads";

/**
 * Patch misread OCR text. Body: { correctedText: string | null } (null restores the original).
 * Returns affected section ids so the client can offer "Regenerate section".
 */
export async function PATCH(req: Request, ctx: { params: Promise<{ blockId: string }> }) {
  const userId = await getAuthUserId();
  if (!userId) return jsonError(401, "Not authenticated.");
  const { blockId } = await ctx.params;
  if (!isUuid(blockId)) return jsonError(404, "Source not found.");
  const v = ((await readJson(req)) as { correctedText?: unknown } | undefined)?.correctedText;
  if (v !== null && (typeof v !== "string" || !v.trim() || v.length > 20000)) {
    return jsonError(400, "correctedText must be 1–20000 characters, or null to restore.");
  }

  const block = await db.sourceBlock.findUnique({
    where: { userId_id: { userId, id: blockId } },
    select: { ocrConfidence: true, sectionSources: { select: { sectionId: true } } },
  });
  if (!block) return jsonError(404, "Source not found.");

  const restoredLow = block.ocrConfidence !== null && block.ocrConfidence.toNumber() < LOW_CONFIDENCE_THRESHOLD;
  await db.sourceBlock.update({
    where: { userId_id: { userId, id: blockId } },
    data: { correctedText: v === null ? null : v.trim(), lowConfidence: v === null ? restoredLow : false },
  });
  log("source_block.corrected", { userId, blockId, restored: v === null });
  return NextResponse.json({ ok: true, affectedSectionIds: block.sectionSources.map((s) => s.sectionId) });
}
