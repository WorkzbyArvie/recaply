import { NextResponse } from "next/server";
import { getAuthUserId } from "@/lib/auth/session";
import { jsonError, log } from "@/lib/http";
import { regenerateSection, ServiceError } from "@/lib/reviewer/service";
import { isUuid } from "@/lib/uploads";

/** Rebuild generated content + study items from current (OCR-corrected) sources. Overrides survive. */
export async function POST(_req: Request, ctx: { params: Promise<{ reviewerId: string; sectionId: string }> }) {
  const userId = await getAuthUserId();
  if (!userId) return jsonError(401, "Not authenticated.");
  const { reviewerId, sectionId } = await ctx.params;
  if (!isUuid(reviewerId) || !isUuid(sectionId)) return jsonError(404, "Section not found.");
  try {
    await regenerateSection(userId, reviewerId, sectionId);
    log("section.regenerated", { userId, reviewerId, sectionId });
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof ServiceError) return jsonError(err.status, err.message);
    throw err;
  }
}

// AI regeneration of one topic can take ~30-60 s.
export const maxDuration = 120;
