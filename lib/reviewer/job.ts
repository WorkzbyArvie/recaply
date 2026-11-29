// Background reviewer builder, run by scripts/worker.ts. Worker-safe: relative imports, Prisma passed in.
// Claims GENERATING reviewers with a lease, generates sections for files not yet covered, and commits atomically.
import type { PrismaClient } from "@prisma/client";
import { AiGenerationError, aiEnabled, generateSectionsWithAI, toAiPages } from "./ai.ts";
import { appendDrafts, coveredAssetIds, loadBlocks, syncItems } from "./build.ts";
import { draftSections, type SectionDraft } from "./generate.ts";

const MAX_ATTEMPTS = 3;
const LEASE_SECONDS = 20 * 60; // a long deck is several AI calls

type Log = (event: string, fields?: Record<string, unknown>) => void;
type Claimed = { id: string; userId: string; genAttempts: number };

async function claim(db: PrismaClient): Promise<Claimed | null> {
  const rows = await db.$queryRaw<Claimed[]>`
    UPDATE "Reviewer" SET
      "genAttempts" = "genAttempts" + 1,
      "lockedUntil" = now() + make_interval(secs => ${LEASE_SECONDS}),
      "updatedAt" = now()
    WHERE id = (
      SELECT id FROM "Reviewer"
      WHERE status = 'GENERATING'::"ReviewerStatus"
        AND ("lockedUntil" IS NULL OR "lockedUntil" < now())
      ORDER BY "updatedAt"
      FOR UPDATE SKIP LOCKED
      LIMIT 1
    )
    RETURNING id, "userId", "genAttempts"`;
  return rows[0] ?? null;
}

/** Returns true when a reviewer was processed (so the worker loops again without sleeping). */
export async function runNextReviewerJob(db: PrismaClient, log: Log): Promise<boolean> {
  const job = await claim(db);
  if (!job) return false;
  const { id: reviewerId, userId } = job;

  const sources = await db.reviewerSource.findMany({
    where: { userId, reviewerId },
    orderBy: { position: "asc" },
    select: { assetId: true, asset: { select: { originalName: true } } },
  });
  const covered = await coveredAssetIds(db, userId, reviewerId);
  const pending = sources.filter((s) => !covered.has(s.assetId));
  const order = pending.map((s) => s.assetId);
  const blocks = await loadBlocks(db, userId, { assetIds: order }, order);

  let drafts: SectionDraft[] = [];
  let note: string | null = null;
  if (blocks.length > 0) {
    const useRules = (why: string) => {
      drafts = draftSections(blocks);
      note = `${why} This reviewer was built with basic rules instead; use Regenerate later for AI notes.`;
    };
    if (!aiEnabled()) useRules("AI generation isn't configured.");
    else {
      try {
        drafts = await generateSectionsWithAI(toAiPages(blocks, new Map(pending.map((s) => [s.assetId, s.asset.originalName]))));
      } catch (err) {
        const retryable = !(err instanceof AiGenerationError) || err.retryable;
        log("reviewer.ai_failed", { reviewerId, userId, attempt: job.genAttempts, retryable, error: err instanceof Error ? err.message : String(err) });
        if (retryable && job.genAttempts < MAX_ATTEMPTS) {
          await db.reviewer.updateMany({ where: { id: reviewerId, genAttempts: job.genAttempts }, data: { lockedUntil: null } });
          return true;
        }
        useRules(err instanceof AiGenerationError ? err.message : "AI generation failed.");
      }
    }
  }

  // Commit only if we still hold the lease (same attempt number) and the reviewer still exists.
  await db.$transaction(
    async (tx) => {
      const owned = await tx.reviewer.updateMany({
        where: { id: reviewerId, userId, status: "GENERATING", genAttempts: job.genAttempts },
        data: { status: "READY", lockedUntil: null, generationError: note },
      });
      if (owned.count === 0) return; // deleted or reclaimed meanwhile
      await appendDrafts(tx, userId, reviewerId, drafts);
      await syncItems(tx, userId, reviewerId, "all");
    },
    { timeout: 60_000, maxWait: 10_000 },
  );
  log("reviewer.ready", { reviewerId, userId, sections: drafts.length, ai: !note, files: pending.length });
  return true;
}
