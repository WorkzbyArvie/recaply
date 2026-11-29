import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getAuthUserId } from "@/lib/auth/session";
import { jsonError, log, readJson } from "@/lib/http";
import { parseIdList, parseSubject, parseTitle } from "@/lib/reviewer/input";
import { createReviewer, ServiceError } from "@/lib/reviewer/service";

export async function GET() {
  const userId = await getAuthUserId();
  if (!userId) return jsonError(401, "Not authenticated.");
  const reviewers = await db.reviewer.findMany({
    where: { userId },
    orderBy: { updatedAt: "desc" },
    select: { id: true, title: true, subject: true, updatedAt: true, _count: { select: { sections: true, studyItems: true, sources: true } } },
  });
  return NextResponse.json({ reviewers });
}

/** Body: { title, subject?, assetIds: [...] } — assets must be the caller's and READY. */
export async function POST(req: Request) {
  const userId = await getAuthUserId();
  if (!userId) return jsonError(401, "Not authenticated.");
  const body = (await readJson(req)) as Record<string, unknown> | undefined;
  const title = parseTitle(body?.title);
  const subject = parseSubject(body?.subject);
  const assetIds = parseIdList(body?.assetIds, "assetIds", 20);
  if (!title.ok) return jsonError(400, title.error);
  if (!subject.ok) return jsonError(400, subject.error);
  if (!assetIds.ok) return jsonError(400, assetIds.error);
  try {
    const id = await createReviewer(userId, { title: title.value, subject: subject.value, assetIds: assetIds.value });
    log("reviewer.created", { userId, reviewerId: id, assets: assetIds.value.length });
    return NextResponse.json({ id }, { status: 201 });
  } catch (err) {
    if (err instanceof ServiceError) return jsonError(err.status, err.message);
    throw err;
  }
}
