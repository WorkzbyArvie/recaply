-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "ThemeMode" AS ENUM ('LIGHT', 'DARK', 'SYSTEM');

-- CreateEnum
CREATE TYPE "ComfortPreset" AS ENUM ('STANDARD', 'CALM');

-- CreateEnum
CREATE TYPE "AssetKind" AS ENUM ('PPTX', 'PDF', 'DOCX', 'IMAGE');

-- CreateEnum
CREATE TYPE "AssetStatus" AS ENUM ('PENDING_UPLOAD', 'UPLOADED');

-- CreateEnum
CREATE TYPE "JobStatus" AS ENUM ('QUEUED', 'PROCESSING', 'READY', 'FAILED');

-- CreateEnum
CREATE TYPE "SourceKind" AS ENUM ('SLIDE', 'PAGE', 'PHOTO');

-- CreateEnum
CREATE TYPE "StudyItemType" AS ENUM ('FLASHCARD', 'MULTIPLE_CHOICE', 'TRUE_FALSE', 'SHORT_RECALL');

-- CreateEnum
CREATE TYPE "SelfRating" AS ENUM ('GOT_IT', 'SHAKY', 'MISSED');

-- CreateTable
CREATE TABLE "User" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "userAgent" TEXT,
    "ip" TEXT,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserPreference" (
    "userId" UUID NOT NULL,
    "themeMode" "ThemeMode" NOT NULL DEFAULT 'SYSTEM',
    "accentHex" CHAR(7) NOT NULL DEFAULT '#6C8CFF',
    "comfortPreset" "ComfortPreset" NOT NULL DEFAULT 'STANDARD',
    "fontScale" DECIMAL(3,2) NOT NULL DEFAULT 1.00,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserPreference_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "UploadedAsset" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "kind" "AssetKind" NOT NULL,
    "status" "AssetStatus" NOT NULL DEFAULT 'PENDING_UPLOAD',
    "originalName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" BIGINT,
    "storageKey" TEXT NOT NULL,
    "batchId" UUID,
    "batchOrder" INTEGER NOT NULL DEFAULT 0,
    "rotation" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UploadedAsset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExtractionJob" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "assetId" UUID NOT NULL,
    "status" "JobStatus" NOT NULL DEFAULT 'QUEUED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMP(3),
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "pagesTotal" INTEGER,
    "pagesDone" INTEGER NOT NULL DEFAULT 0,
    "queuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExtractionJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SourceBlock" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "assetId" UUID NOT NULL,
    "sourceKind" "SourceKind" NOT NULL,
    "sourceIndex" INTEGER NOT NULL,
    "blockOrder" INTEGER NOT NULL DEFAULT 0,
    "text" TEXT NOT NULL,
    "correctedText" TEXT,
    "ocrConfidence" DECIMAL(5,4),
    "lowConfidence" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SourceBlock_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Reviewer" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "subject" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Reviewer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReviewerSource" (
    "userId" UUID NOT NULL,
    "reviewerId" UUID NOT NULL,
    "assetId" UUID NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ReviewerSource_pkey" PRIMARY KEY ("reviewerId","assetId")
);

-- CreateTable
CREATE TABLE "ReviewerSection" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "reviewerId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "generatedBody" JSONB NOT NULL,
    "overrideBody" JSONB,
    "isOverridden" BOOLEAN NOT NULL DEFAULT false,
    "generatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReviewerSection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SectionSource" (
    "userId" UUID NOT NULL,
    "sectionId" UUID NOT NULL,
    "sourceBlockId" UUID NOT NULL,

    CONSTRAINT "SectionSource_pkey" PRIMARY KEY ("sectionId","sourceBlockId")
);

-- CreateTable
CREATE TABLE "StudyItem" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "reviewerId" UUID NOT NULL,
    "sectionId" UUID,
    "sourceBlockId" UUID,
    "type" "StudyItemType" NOT NULL,
    "prompt" TEXT NOT NULL,
    "choices" JSONB,
    "answer" JSONB NOT NULL,
    "explanation" TEXT,
    "mastery" DECIMAL(5,4) NOT NULL DEFAULT 0,
    "weight" DECIMAL(6,3) NOT NULL DEFAULT 1,
    "lastRating" "SelfRating",
    "lastStudiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StudyItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StudyAttempt" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "studyItemId" UUID NOT NULL,
    "quizRunId" UUID,
    "rating" "SelfRating",
    "response" JSONB,
    "isCorrect" BOOLEAN,
    "score" DECIMAL(5,4),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudyAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Session_tokenHash_key" ON "Session"("tokenHash");

-- CreateIndex
CREATE INDEX "Session_userId_idx" ON "Session"("userId");

-- CreateIndex
CREATE INDEX "Session_expiresAt_idx" ON "Session"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "UploadedAsset_storageKey_key" ON "UploadedAsset"("storageKey");

-- CreateIndex
CREATE INDEX "UploadedAsset_userId_createdAt_idx" ON "UploadedAsset"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "UploadedAsset_userId_batchId_batchOrder_idx" ON "UploadedAsset"("userId", "batchId", "batchOrder");

-- CreateIndex
CREATE UNIQUE INDEX "UploadedAsset_userId_id_key" ON "UploadedAsset"("userId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ExtractionJob_assetId_key" ON "ExtractionJob"("assetId");

-- CreateIndex
CREATE INDEX "ExtractionJob_userId_status_idx" ON "ExtractionJob"("userId", "status");

-- CreateIndex
CREATE INDEX "ExtractionJob_status_lockedUntil_idx" ON "ExtractionJob"("status", "lockedUntil");

-- CreateIndex
CREATE UNIQUE INDEX "ExtractionJob_userId_id_key" ON "ExtractionJob"("userId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ExtractionJob_userId_assetId_key" ON "ExtractionJob"("userId", "assetId");

-- CreateIndex
CREATE INDEX "SourceBlock_userId_assetId_idx" ON "SourceBlock"("userId", "assetId");

-- CreateIndex
CREATE INDEX "SourceBlock_userId_lowConfidence_idx" ON "SourceBlock"("userId", "lowConfidence");

-- CreateIndex
CREATE UNIQUE INDEX "SourceBlock_userId_id_key" ON "SourceBlock"("userId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "SourceBlock_assetId_sourceIndex_blockOrder_key" ON "SourceBlock"("assetId", "sourceIndex", "blockOrder");

-- CreateIndex
CREATE INDEX "Reviewer_userId_subject_idx" ON "Reviewer"("userId", "subject");

-- CreateIndex
CREATE INDEX "Reviewer_userId_updatedAt_idx" ON "Reviewer"("userId", "updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Reviewer_userId_id_key" ON "Reviewer"("userId", "id");

-- CreateIndex
CREATE INDEX "ReviewerSource_userId_assetId_idx" ON "ReviewerSource"("userId", "assetId");

-- CreateIndex
CREATE INDEX "ReviewerSection_userId_reviewerId_idx" ON "ReviewerSection"("userId", "reviewerId");

-- CreateIndex
CREATE UNIQUE INDEX "ReviewerSection_userId_id_key" ON "ReviewerSection"("userId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ReviewerSection_reviewerId_position_key" ON "ReviewerSection"("reviewerId", "position");

-- CreateIndex
CREATE INDEX "SectionSource_userId_sourceBlockId_idx" ON "SectionSource"("userId", "sourceBlockId");

-- CreateIndex
CREATE INDEX "StudyItem_userId_reviewerId_type_idx" ON "StudyItem"("userId", "reviewerId", "type");

-- CreateIndex
CREATE INDEX "StudyItem_userId_reviewerId_mastery_idx" ON "StudyItem"("userId", "reviewerId", "mastery");

-- CreateIndex
CREATE INDEX "StudyItem_userId_sectionId_idx" ON "StudyItem"("userId", "sectionId");

-- CreateIndex
CREATE INDEX "StudyItem_userId_sourceBlockId_idx" ON "StudyItem"("userId", "sourceBlockId");

-- CreateIndex
CREATE UNIQUE INDEX "StudyItem_userId_id_key" ON "StudyItem"("userId", "id");

-- CreateIndex
CREATE INDEX "StudyAttempt_userId_studyItemId_createdAt_idx" ON "StudyAttempt"("userId", "studyItemId", "createdAt");

-- CreateIndex
CREATE INDEX "StudyAttempt_userId_quizRunId_idx" ON "StudyAttempt"("userId", "quizRunId");

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserPreference" ADD CONSTRAINT "UserPreference_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UploadedAsset" ADD CONSTRAINT "UploadedAsset_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExtractionJob" ADD CONSTRAINT "ExtractionJob_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExtractionJob" ADD CONSTRAINT "ExtractionJob_userId_assetId_fkey" FOREIGN KEY ("userId", "assetId") REFERENCES "UploadedAsset"("userId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SourceBlock" ADD CONSTRAINT "SourceBlock_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SourceBlock" ADD CONSTRAINT "SourceBlock_userId_assetId_fkey" FOREIGN KEY ("userId", "assetId") REFERENCES "UploadedAsset"("userId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reviewer" ADD CONSTRAINT "Reviewer_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewerSource" ADD CONSTRAINT "ReviewerSource_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewerSource" ADD CONSTRAINT "ReviewerSource_userId_reviewerId_fkey" FOREIGN KEY ("userId", "reviewerId") REFERENCES "Reviewer"("userId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewerSource" ADD CONSTRAINT "ReviewerSource_userId_assetId_fkey" FOREIGN KEY ("userId", "assetId") REFERENCES "UploadedAsset"("userId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewerSection" ADD CONSTRAINT "ReviewerSection_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewerSection" ADD CONSTRAINT "ReviewerSection_userId_reviewerId_fkey" FOREIGN KEY ("userId", "reviewerId") REFERENCES "Reviewer"("userId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SectionSource" ADD CONSTRAINT "SectionSource_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SectionSource" ADD CONSTRAINT "SectionSource_userId_sectionId_fkey" FOREIGN KEY ("userId", "sectionId") REFERENCES "ReviewerSection"("userId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SectionSource" ADD CONSTRAINT "SectionSource_userId_sourceBlockId_fkey" FOREIGN KEY ("userId", "sourceBlockId") REFERENCES "SourceBlock"("userId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudyItem" ADD CONSTRAINT "StudyItem_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudyItem" ADD CONSTRAINT "StudyItem_userId_reviewerId_fkey" FOREIGN KEY ("userId", "reviewerId") REFERENCES "Reviewer"("userId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudyItem" ADD CONSTRAINT "StudyItem_userId_sectionId_fkey" FOREIGN KEY ("userId", "sectionId") REFERENCES "ReviewerSection"("userId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudyItem" ADD CONSTRAINT "StudyItem_userId_sourceBlockId_fkey" FOREIGN KEY ("userId", "sourceBlockId") REFERENCES "SourceBlock"("userId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudyAttempt" ADD CONSTRAINT "StudyAttempt_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudyAttempt" ADD CONSTRAINT "StudyAttempt_userId_studyItemId_fkey" FOREIGN KEY ("userId", "studyItemId") REFERENCES "StudyItem"("userId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

