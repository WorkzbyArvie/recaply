import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { getAuthUserId } from "@/lib/auth/session";
import { jsonError, log, readJson } from "@/lib/http";
import { parseSectionBody } from "@/lib/reviewer/generate";
import { parseTitle } from "@/lib/reviewer/input";
import { isUuid } from "@/lib/uploads";

type Params = { params: Promise<{ reviewerId: string; sectionId: string }> };

/**
 * Edit a section. Body: { title?, body? } stores a user override (kept across regeneration),
 * or { reset: true } drops the override and shows the generated content again.
 */
export async function PATCH(req: Request, ctx: Params) {
  const userId = await getAuthUserId();
  if (!userId) return jsonError(401, "Not authenticated.");
  const { reviewerId, sectionId } = await ctx.params;
  if (!isUuid(reviewerId) || !isUuid(sectionId)) return jsonError(404, "Section not found.");
  const input = (await readJson(req)) as Record<string, unknown> | undefined;
  if (!input) return jsonError(400, "Invalid request body.");

  let data: Prisma.ReviewerSectionUpdateManyMutationInput;
  if (input.reset === true) {
    data = { overrideBody: Prisma.DbNull, isOverridden: false };
  } else {
    data = { isOverridden: true };
    if (input.title !== undefined) {
      const t = parseTitle(input.title);
      if (!t.ok) return jsonError(400, t.error);
      data.title = t.value;
    }
    if (input.body !== undefined) {
      const body = parseSectionBody(input.body);
      if (!body) return jsonError(400, "body must have bullets, keyTerms, definitions, formulas, explanation and examples.");
      data.overrideBody = body;
    }
    if (data.title === undefined && data.overrideBody === undefined) return jsonError(400, "Nothing to update.");
  }
  // updateMany with full ownership filter: a foreign or mismatched section updates 0 rows.
  const res = await db.reviewerSection.updateMany({ where: { userId, reviewerId, id: sectionId }, data });
  if (res.count === 0) return jsonError(404, "Section not found.");
  log("section.edited", { userId, reviewerId, sectionId, reset: input.reset === true });
  return NextResponse.json({ ok: true });
}
