import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getAuthUserId } from "@/lib/auth/session";
import { jsonError } from "@/lib/http";
import { isUuid } from "@/lib/uploads";

/** Extracted text for one file, with OCR flags. ?lowConfidence=1 lists only blocks that need a check. */
export async function GET(req: Request, ctx: { params: Promise<{ assetId: string }> }) {
  const userId = await getAuthUserId();
  if (!userId) return jsonError(401, "Not authenticated.");
  const { assetId } = await ctx.params;
  if (!isUuid(assetId)) return jsonError(404, "Upload not found.");
  const onlyLow = new URL(req.url).searchParams.get("lowConfidence") === "1";

  const blocks = await db.sourceBlock.findMany({
    where: { userId, assetId, ...(onlyLow && { lowConfidence: true }) },
    orderBy: [{ sourceIndex: "asc" }, { blockOrder: "asc" }],
    select: { id: true, sourceKind: true, sourceIndex: true, blockOrder: true, text: true, correctedText: true, ocrConfidence: true, lowConfidence: true },
  });
  return NextResponse.json({
    blocks: blocks.map((b) => ({ ...b, ocrConfidence: b.ocrConfidence?.toNumber() ?? null })),
  });
}
