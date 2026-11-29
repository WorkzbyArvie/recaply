import "server-only";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { aiEnabled, generateSectionsWithAI, toAiPages, AiGenerationError } from "./ai";
import { appendDrafts, loadBlocks, publicBody, syncItems } from "./build";
import { draftSections, type SectionBody } from "./generate";

type Tx = Prisma.TransactionClient;
export const TX_OPTIONS = { timeout: 30_000, maxWait: 10_000 };

export class ServiceError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const effectiveBody = (s: { generatedBody: Prisma.JsonValue; overrideBody: Prisma.JsonValue | null }) =>
  (s.overrideBody ?? s.generatedBody) as SectionBody;

/** Only the caller's own assets whose extraction finished may feed a reviewer. */
async function assertReadyAssets(tx: Tx, userId: string, assetIds: string[]) {
  const n = await tx.uploadedAsset.count({ where: { userId, id: { in: assetIds }, job: { status: "READY" } } });
  if (n !== assetIds.length) throw new ServiceError(400, "Every file must be yours and finished processing.");
}

/** Rule-based build, synchronous (fallback when no AI key is configured). */
async function appendRuleSections(tx: Tx, userId: string, reviewerId: string, assetIds: string[]) {
  const drafts = draftSections(await loadBlocks(tx, userId, { assetIds }, assetIds));
  if (drafts.length === 0) throw new ServiceError(400, "These files have no extracted text.");
  await appendDrafts(tx, userId, reviewerId, drafts);
  await syncItems(tx, userId, reviewerId, "all");
}

/**
 * With AI configured the reviewer is created as GENERATING and the worker builds it in the background
 * (a long lecture takes a minute or two). Without AI it is built immediately with the rule-based engine.
 */
export async function createReviewer(userId: string, input: { title: string; subject: string | null; assetIds: string[] }) {
  const ai = aiEnabled();
  return db.$transaction(async (tx) => {
    await assertReadyAssets(tx, userId, input.assetIds);
    const reviewer = await tx.reviewer.create({
      data: { userId, title: input.title, subject: input.subject, status: ai ? "GENERATING" : "READY" },
      select: { id: true },
    });
    await tx.reviewerSource.createMany({
      data: input.assetIds.map((assetId, position) => ({ userId, reviewerId: reviewer.id, assetId, position })),
    });
    if (!ai) await appendRuleSections(tx, userId, reviewer.id, input.assetIds);
    return reviewer.id;
  }, TX_OPTIONS);
}

/** Multi-file merge: new files' sections are appended (by the worker when AI is on). */
export async function addSources(userId: string, reviewerId: string, assetIds: string[]) {
  const ai = aiEnabled();
  return db.$transaction(async (tx) => {
    const reviewer = await tx.reviewer.findUnique({
      where: { userId_id: { userId, id: reviewerId } },
      select: { status: true, sources: { select: { assetId: true, position: true } } },
    });
    if (!reviewer) throw new ServiceError(404, "Reviewer not found.");
    if (reviewer.status === "GENERATING") throw new ServiceError(409, "This reviewer is still being built. Try again in a moment.");
    const already = new Set(reviewer.sources.map((s) => s.assetId));
    const fresh = assetIds.filter((id) => !already.has(id));
    if (fresh.length === 0) return 0;
    await assertReadyAssets(tx, userId, fresh);
    const start = Math.max(-1, ...reviewer.sources.map((s) => s.position)) + 1;
    await tx.reviewerSource.createMany({ data: fresh.map((assetId, i) => ({ userId, reviewerId, assetId, position: start + i })) });
    if (ai) {
      await tx.reviewer.update({
        where: { userId_id: { userId, id: reviewerId } },
        data: { status: "GENERATING", genAttempts: 0, lockedUntil: null, generationError: null },
      });
    } else {
      await appendRuleSections(tx, userId, reviewerId, fresh);
      await tx.reviewer.update({ where: { userId_id: { userId, id: reviewerId } }, data: { updatedAt: new Date() } });
    }
    return fresh.length;
  }, TX_OPTIONS);
}

/** Retry a FAILED background build. */
export async function retryGeneration(userId: string, reviewerId: string) {
  const res = await db.reviewer.updateMany({
    where: { userId, id: reviewerId, status: "FAILED" },
    data: { status: "GENERATING", genAttempts: 0, lockedUntil: null, generationError: null },
  });
  if (res.count === 0) throw new ServiceError(409, "Only a reviewer whose build failed can be retried.");
}

/** Rebuild one section from its (possibly OCR-corrected) sources. User overrides are never touched. */
export async function regenerateSection(userId: string, reviewerId: string, sectionId: string) {
  const section = await db.reviewerSection.findFirst({
    where: { userId, id: sectionId, reviewerId },
    select: { title: true, isOverridden: true, sources: { select: { sourceBlockId: true } } },
  });
  if (!section) throw new ServiceError(404, "Section not found.");
  const blocks = await loadBlocks(db, userId, { blockIds: section.sources.map((s) => s.sourceBlockId) }, []);
  const first = blocks[0];
  if (!first) throw new ServiceError(409, "This section has no source text left.");

  let body: SectionBody;
  let title: string;
  if (aiEnabled()) {
    // AI call happens outside the transaction; one topic usually comes back as one section.
    try {
      const drafts = await generateSectionsWithAI(toAiPages(blocks, new Map()));
      const head = drafts[0]!;
      body = { ...head.body, items: drafts.flatMap((d) => d.body.items ?? []), bullets: drafts.flatMap((d) => d.body.bullets) };
      title = head.title;
    } catch (err) {
      if (err instanceof AiGenerationError) throw new ServiceError(503, err.message);
      throw err;
    }
  } else {
    // Force one group: a section keeps its identity even if its sources span several pages.
    const [draft] = draftSections(blocks.map((b) => ({ ...b, assetId: first.assetId, sourceIndex: first.sourceIndex, sourceKind: first.sourceKind })));
    if (!draft) throw new ServiceError(409, "This section has no source text left.");
    body = draft.body;
    title = draft.title;
  }

  await db.$transaction(async (tx) => {
    await tx.reviewerSection.update({
      where: { userId_id: { userId, id: sectionId } },
      data: { generatedBody: body as Prisma.InputJsonValue, generatedAt: new Date(), ...(section.isOverridden ? {} : { title }) },
    });
    await syncItems(tx, userId, reviewerId, [sectionId]);
  }, TX_OPTIONS);
}

export async function regenerateQuiz(userId: string, reviewerId: string, seed: number) {
  return db.$transaction(async (tx) => {
    const exists = await tx.reviewer.count({ where: { userId, id: reviewerId } });
    if (!exists) throw new ServiceError(404, "Reviewer not found.");
    await syncItems(tx, userId, reviewerId, "all", seed);
  }, TX_OPTIONS);
}

/** Canonical reviewer read model, shared by GET /api/reviewers/[id] and the Study Workspace page. */
export async function getReviewerDetail(userId: string, reviewerId: string) {
  const r = await db.reviewer.findUnique({
    where: { userId_id: { userId, id: reviewerId } },
    select: {
      id: true, title: true, subject: true, status: true, generationError: true, createdAt: true, updatedAt: true,
      sources: { orderBy: { position: "asc" }, select: { asset: { select: { id: true, originalName: true, kind: true } } } },
      sections: {
        orderBy: { position: "asc" },
        select: {
          id: true, position: true, title: true, isOverridden: true, generatedAt: true, generatedBody: true, overrideBody: true,
          sources: { select: { sourceBlock: { select: { id: true, assetId: true, sourceKind: true, sourceIndex: true, lowConfidence: true, text: true, correctedText: true } } } },
        },
      },
      _count: { select: { studyItems: true } },
    },
  });
  if (!r) return null;
  return {
    id: r.id,
    title: r.title,
    subject: r.subject,
    status: r.status,
    generationError: r.generationError,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
    studyItemCount: r._count.studyItems,
    files: r.sources.map((s) => s.asset),
    sections: r.sections.map((s) => ({
      id: s.id,
      position: s.position,
      title: s.title,
      isOverridden: s.isOverridden,
      generatedAt: s.generatedAt.toISOString(),
      body: publicBody(effectiveBody(s)),
      // Jump to Source: assetId + sourceKind + sourceIndex. Text included for the inline OCR fixer.
      citations: s.sources
        .map(({ sourceBlock: b }) => ({
          id: b.id, assetId: b.assetId, sourceKind: b.sourceKind, sourceIndex: b.sourceIndex, lowConfidence: b.lowConfidence,
          text: b.correctedText ?? b.text,
        }))
        .sort((a, b) => a.sourceIndex - b.sourceIndex),
    })),
  };
}

export type ReviewerDetail = NonNullable<Awaited<ReturnType<typeof getReviewerDetail>>>;
