-- CreateEnum
CREATE TYPE "ReviewerStatus" AS ENUM ('GENERATING', 'READY', 'FAILED');

-- AlterTable
ALTER TABLE "Reviewer" ADD COLUMN     "genAttempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "generationError" TEXT,
ADD COLUMN     "lockedUntil" TIMESTAMP(3),
ADD COLUMN     "status" "ReviewerStatus" NOT NULL DEFAULT 'READY';

-- CreateIndex
CREATE INDEX "Reviewer_status_lockedUntil_idx" ON "Reviewer"("status", "lockedUntil");

