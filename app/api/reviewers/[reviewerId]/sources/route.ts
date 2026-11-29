import { NextResponse } from "next/server";
import { getAuthUserId } from "@/lib/auth/session";
import { jsonError, log, readJson } from "@/lib/http";
import { parseIdList } from "@/lib/reviewer/input";
import { addSources, ServiceError } from "@/lib/reviewer/service";
import { isUuid } from "@/lib/uploads";

/** Merge more files into this reviewer. Body: { assetIds: [...] } */
export async function POST(req: Request, ctx: { params: Promise<{ reviewerId: string }> }) {
  const userId = await getAuthUserId();
  if (!userId) return jsonError(401, "Not authenticated.");
  const { reviewerId } = await ctx.params;
  if (!isUuid(reviewerId)) return jsonError(404, "Reviewer not found.");
  const ids = parseIdList(((await readJson(req)) as { assetIds?: unknown } | undefined)?.assetIds, "assetIds", 20);
  if (!ids.ok) return jsonError(400, ids.error);
  try {
    const added = await addSources(userId, reviewerId, ids.value);
    log("reviewer.merged", { userId, reviewerId, added });
    return NextResponse.json({ added });
  } catch (err) {
    if (err instanceof ServiceError) return jsonError(err.status, err.message);
    throw err;
  }
}
