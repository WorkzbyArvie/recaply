// Extraction worker. Run: npm run worker   (node --env-file=.env scripts/worker.ts)
// Postgres-backed queue: jobs are claimed with FOR UPDATE SKIP LOCKED and a lockedUntil lease,
// so several workers can run safely and a crashed worker's job is reclaimed after the lease expires.
import prismaPkg from "@prisma/client";
import { extract } from "../lib/extraction/index.ts";
import { terminateOcr } from "../lib/extraction/image.ts";
import { ExtractionError, LOW_CONFIDENCE_THRESHOLD } from "../lib/extraction/types.ts";
import { download, ensureBucket } from "../lib/storage.ts";
import { runNextReviewerJob } from "../lib/reviewer/job.ts";

const { PrismaClient } = prismaPkg;
const db = new PrismaClient();

const MAX_ATTEMPTS = 3;
const LEASE_SECONDS = 720; // must exceed JOB_TIMEOUT_MS so a live job is never reclaimed
// Image-only PDFs are OCR'd page by page (~2–5 s each), so allow up to 10 minutes per file.
const JOB_TIMEOUT_MS = 600_000;
const IDLE_POLL_MS = 2_000;

const log = (event: string, fields: Record<string, unknown> = {}) =>
  console.log(JSON.stringify({ ts: new Date().toISOString(), event, ...fields }));

type Claimed = { id: string; userId: string; assetId: string; attempts: number };

async function claim(): Promise<Claimed | null> {
  const rows = await db.$queryRaw<Claimed[]>`
    UPDATE "ExtractionJob" SET
      status = 'PROCESSING'::"JobStatus",
      attempts = attempts + 1,
      "lockedUntil" = now() + make_interval(secs => ${LEASE_SECONDS}),
      "startedAt" = COALESCE("startedAt", now()),
      "updatedAt" = now()
    WHERE id = (
      SELECT id FROM "ExtractionJob"
      WHERE attempts < ${MAX_ATTEMPTS}
        AND (status = 'QUEUED'::"JobStatus" OR (status = 'PROCESSING'::"JobStatus" AND "lockedUntil" < now()))
      ORDER BY "queuedAt"
      FOR UPDATE SKIP LOCKED
      LIMIT 1
    )
    RETURNING id, "userId", "assetId", attempts`;
  return rows[0] ?? null;
}

/** Leases that expired on the final attempt are failed, not retried forever. */
async function failExhausted() {
  const n = await db.extractionJob.updateMany({
    where: { status: "PROCESSING", lockedUntil: { lt: new Date() }, attempts: { gte: MAX_ATTEMPTS } },
    data: {
      status: "FAILED",
      errorCode: "TIMEOUT",
      errorMessage: "Processing took too long. Try uploading a smaller file.",
      lockedUntil: null,
      finishedAt: new Date(),
    },
  });
  if (n.count) log("job.exhausted", { count: n.count });
}

const withTimeout = <T>(p: Promise<T>) =>
  Promise.race([
    p,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new ExtractionError("TIMEOUT", "Processing took too long.", true)), JOB_TIMEOUT_MS).unref(),
    ),
  ]);

// Only the worker that holds the current lease (same attempt number) may write results.
const leaseWhere = (job: Claimed) => ({ id: job.id, status: "PROCESSING" as const, attempts: job.attempts });

async function run(job: Claimed) {
  const asset = await db.uploadedAsset.findUnique({
    where: { userId_id: { userId: job.userId, id: job.assetId } },
    select: { kind: true, storageKey: true, batchId: true, batchOrder: true, rotation: true },
  });
  if (!asset) throw new ExtractionError("STORAGE", "The uploaded file no longer exists.");

  let bytes: Uint8Array;
  try {
    bytes = await download(asset.storageKey);
  } catch {
    throw new ExtractionError("STORAGE", "Couldn't read the uploaded file. Retrying.", true);
  }
  const result = await withTimeout(
    extract(asset.kind, bytes, { photoIndex: asset.batchId ? asset.batchOrder + 1 : 1, rotation: asset.rotation }),
  );

  await db.$transaction(async (tx) => {
    // Idempotent re-run: replace any blocks from an earlier, interrupted attempt.
    await tx.sourceBlock.deleteMany({ where: { userId: job.userId, assetId: job.assetId } });
    await tx.sourceBlock.createMany({
      data: result.blocks.map((b) => ({
        userId: job.userId,
        assetId: job.assetId,
        ...b,
        lowConfidence: b.ocrConfidence !== null && b.ocrConfidence < LOW_CONFIDENCE_THRESHOLD,
      })),
    });
    const done = await tx.extractionJob.updateMany({
      where: leaseWhere(job),
      data: {
        status: "READY",
        lockedUntil: null,
        finishedAt: new Date(),
        pagesTotal: result.unitsTotal,
        pagesDone: result.unitsTotal - result.unitsFailed.length,
        errorCode: null,
        errorMessage: result.unitsFailed.length ? `Skipped unreadable: ${result.unitsFailed.join(", ")}` : null,
      },
    });
    if (done.count === 0) throw new Error("Lease lost; another worker owns this job.");
  });
  log("job.ready", { jobId: job.id, userId: job.userId, blocks: result.blocks.length, skipped: result.unitsFailed });
}

async function fail(job: Claimed, err: unknown) {
  const known = err instanceof ExtractionError;
  const retry = (known ? err.retryable : true) && job.attempts < MAX_ATTEMPTS;
  await db.extractionJob.updateMany({
    where: leaseWhere(job),
    data: retry
      ? { status: "QUEUED", lockedUntil: null }
      : {
          status: "FAILED",
          lockedUntil: null,
          finishedAt: new Date(),
          errorCode: known ? err.code : "INTERNAL",
          errorMessage: known ? err.message : "Something went wrong while reading this file.",
        },
  });
  log(retry ? "job.retry" : "job.failed", {
    jobId: job.id,
    userId: job.userId,
    attempt: job.attempts,
    code: known ? err.code : "INTERNAL",
    error: err instanceof Error ? err.message : String(err),
  });
}

/** Housekeeping: expired sessions and finished rate-limit windows. Cheap, indexed deletes. */
const CLEANUP_EVERY_MS = 60 * 60 * 1000;
let lastCleanup = 0;
async function cleanup() {
  if (Date.now() - lastCleanup < CLEANUP_EVERY_MS) return;
  lastCleanup = Date.now();
  const now = new Date();
  const [sessions, limits] = await Promise.all([
    db.session.deleteMany({ where: { expiresAt: { lt: now } } }),
    db.rateLimit.deleteMany({ where: { resetAt: { lt: now } } }),
  ]);
  log("cleanup.done", { sessions: sessions.count, rateLimits: limits.count });
}

let stopping = false;
for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => (stopping = true));

async function main() {
  await ensureBucket();
  log("worker.started", { maxAttempts: MAX_ATTEMPTS, leaseSeconds: LEASE_SECONDS });
  const once = process.argv.includes("--once"); // drain the queue then exit (used by checks)
  while (!stopping) {
    await cleanup();
    await failExhausted();
    const job = await claim();
    if (!job) {
      try {
        if (await runNextReviewerJob(db, log)) continue; // reviewer builds run when no extraction is waiting
      } catch (err) {
        log("reviewer.job_crashed", { error: err instanceof Error ? err.message : String(err) });
      }
      if (once) break;
      await new Promise((r) => setTimeout(r, IDLE_POLL_MS));
      continue;
    }
    try {
      await run(job);
    } catch (err) {
      await fail(job, err);
    }
  }
  await terminateOcr();
  await db.$disconnect();
  log("worker.stopped");
}

main().catch(async (err) => {
  log("worker.crashed", { error: err instanceof Error ? err.message : String(err) });
  await db.$disconnect();
  process.exit(1);
});
