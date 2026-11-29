import "server-only";
import type { Prisma } from "@prisma/client";

/** Idempotent: ExtractionJob.assetId is unique, so re-queuing an asset is a no-op. */
export async function queueJobs(tx: Prisma.TransactionClient, userId: string, assetIds: string[]) {
  await tx.extractionJob.createMany({
    data: assetIds.map((assetId) => ({ userId, assetId })),
    skipDuplicates: true,
  });
}

export type AssetStatusDto = {
  id: string;
  kind: string;
  originalName: string;
  status: string;
  batchId: string | null;
  batchOrder: number;
  rotation: number;
  job: {
    status: string;
    attempts: number;
    errorCode: string | null;
    errorMessage: string | null;
    pagesTotal: number | null;
    pagesDone: number;
  } | null;
};
