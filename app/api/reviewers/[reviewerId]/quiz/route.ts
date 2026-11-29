import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getAuthUserId } from "@/lib/auth/session";
import { jsonError, log, readJson } from "@/lib/http";
import type { Answer } from "@/lib/reviewer/generate";
import { grade, nextMastery } from "@/lib/reviewer/grade";
import { parseLimit, parseQuizSubmission } from "@/lib/reviewer/input";
import { TX_OPTIONS } from "@/lib/reviewer/service";
import { isUuid } from "@/lib/uploads";

const QUIZ_TYPES = ["MULTIPLE_CHOICE", "TRUE_FALSE", "SHORT_RECALL"] as const;
type Params = { params: Promise<{ reviewerId: string }> };

/** Weak-first questions. Answers are never included. */
export async function GET(req: Request, ctx: Params) {
  const userId = await getAuthUserId();
  if (!userId) return jsonError(401, "Not authenticated.");
  const { reviewerId } = await ctx.params;
  if (!isUuid(reviewerId)) return jsonError(404, "Reviewer not found.");
  const limit = parseLimit(new URL(req.url).searchParams.get("limit"), 10, 50);

  const questions = await db.studyItem.findMany({
    where: { userId, reviewerId, type: { in: [...QUIZ_TYPES] } },
    orderBy: [{ mastery: "asc" }, { weight: "desc" }, { lastStudiedAt: { sort: "asc", nulls: "first" } }, { id: "asc" }],
    take: limit,
    select: { id: true, type: true, prompt: true, choices: true },
  });
  return NextResponse.json({ questions });
}

const displayAnswer = (a: Answer, choices: unknown) =>
  a.kind === "choice" ? (Array.isArray(choices) ? choices[a.index] : null) : a.kind === "bool" ? a.value : a.kind === "recall" ? a.accepted[0] : a.text;

/** Grade on the server, record attempts and update mastery atomically. Body: { answers: [{ studyItemId, response }] } */
export async function POST(req: Request, ctx: Params) {
  const userId = await getAuthUserId();
  if (!userId) return jsonError(401, "Not authenticated.");
  const { reviewerId } = await ctx.params;
  if (!isUuid(reviewerId)) return jsonError(404, "Reviewer not found.");
  const parsed = parseQuizSubmission(await readJson(req));
  if (!parsed.ok) return jsonError(400, parsed.error);

  const items = await db.studyItem.findMany({
    where: { userId, reviewerId, id: { in: parsed.value.map((a) => a.studyItemId) }, type: { in: [...QUIZ_TYPES] } },
    select: {
      id: true, type: true, choices: true, answer: true, explanation: true, mastery: true,
      sourceBlock: { select: { id: true, assetId: true, sourceKind: true, sourceIndex: true } },
    },
  });
  if (items.length !== parsed.value.length) return jsonError(404, "Some questions were not found.");
  const byId = new Map(items.map((i) => [i.id, i]));

  const graded: { item: (typeof items)[number]; response: unknown; isCorrect: boolean; mastery: number; weight: number }[] = [];
  for (const a of parsed.value) {
    const item = byId.get(a.studyItemId)!;
    const g = grade(item.type, item.answer as Answer, a.response);
    if (!g) return jsonError(400, `Answer for ${a.studyItemId} has the wrong format.`);
    graded.push({ item, response: a.response, isCorrect: g.isCorrect, ...nextMastery(item.mastery.toNumber(), g.isCorrect ? 1 : 0) });
  }

  const quizRunId = randomUUID();
  const now = new Date();
  await db.$transaction(async (tx) => {
    await tx.studyAttempt.createMany({
      data: graded.map((g) => ({
        userId, studyItemId: g.item.id, quizRunId, response: g.response as object, isCorrect: g.isCorrect, score: g.isCorrect ? 1 : 0,
      })),
    });
    for (const g of graded) {
      await tx.studyItem.update({
        where: { userId_id: { userId, id: g.item.id } },
        data: { mastery: g.mastery, weight: g.weight, lastStudiedAt: now },
      });
    }
  }, TX_OPTIONS);

  const correct = graded.filter((g) => g.isCorrect).length;
  log("quiz.submitted", { userId, reviewerId, quizRunId, total: graded.length, correct });
  return NextResponse.json({
    quizRunId,
    correct,
    total: graded.length,
    score: Math.round((correct / graded.length) * 10000) / 10000,
    results: graded.map((g) => ({
      studyItemId: g.item.id,
      isCorrect: g.isCorrect,
      correctAnswer: displayAnswer(g.item.answer as Answer, g.item.choices),
      explanation: g.item.explanation,
      source: g.item.sourceBlock,
      mastery: g.mastery,
    })),
  });
}
