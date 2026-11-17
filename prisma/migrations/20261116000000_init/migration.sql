-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "app";

-- CreateEnum
CREATE TYPE "app"."ContentStatus" AS ENUM ('DRAFT', 'APPROVED', 'PUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "app"."ProductType" AS ENUM ('HOUSEWARE', 'FOOD');

-- CreateEnum
CREATE TYPE "app"."KnowledgeType" AS ENUM ('USAGE', 'STORAGE', 'SHELF_LIFE', 'FAQ', 'WARNING', 'POLICY');

-- CreateEnum
CREATE TYPE "app"."StaffRole" AS ENUM ('ADMIN', 'EDITOR', 'SUPPORT');

-- CreateEnum
CREATE TYPE "app"."LeadSource" AS ENUM ('FORM', 'CHAT');

-- CreateEnum
CREATE TYPE "app"."LeadStatus" AS ENUM ('NEW', 'IN_PROGRESS', 'CLOSED', 'SPAM');

-- CreateEnum
CREATE TYPE "app"."ChatTurnStatus" AS ENUM ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "app"."ChatRole" AS ENUM ('USER', 'ASSISTANT');

-- CreateEnum
CREATE TYPE "app"."OfferDataSource" AS ENUM ('WOOCOMMERCE', 'MOCK');

-- CreateEnum
CREATE TYPE "app"."OfferAvailability" AS ENUM ('IN_STOCK', 'OUT_OF_STOCK', 'BACKORDER', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "app"."AuditActorType" AS ENUM ('STAFF', 'SYSTEM');

-- CreateTable
CREATE TABLE "app"."StaffProfile" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "displayName" TEXT,
    "role" "app"."StaffRole" NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "deactivatedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "StaffProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."SourceSnapshot" (
    "id" UUID NOT NULL,
    "sourceKey" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "httpStatus" INTEGER,
    "fetchedAt" TIMESTAMPTZ(3) NOT NULL,
    "contentSha256" CHAR(64) NOT NULL,
    "rawSha256" CHAR(64),
    "snapshotPath" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SourceSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."Category" (
    "id" UUID NOT NULL,
    "categoryKey" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "productType" "app"."ProductType" NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "sourceUrl" TEXT,
    "status" "app"."ContentStatus" NOT NULL DEFAULT 'DRAFT',
    "publishedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Category_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."Product" (
    "id" UUID NOT NULL,
    "productKey" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "categoryId" UUID NOT NULL,
    "externalProductUrl" TEXT NOT NULL,
    "wooCommerceProductId" INTEGER,
    "publishedRevisionId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Product_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."ProductRevision" (
    "id" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "revisionNumber" INTEGER NOT NULL,
    "status" "app"."ContentStatus" NOT NULL DEFAULT 'DRAFT',
    "name" TEXT NOT NULL,
    "brand" TEXT,
    "shortDescription" TEXT,
    "description" TEXT,
    "attributes" JSONB NOT NULL DEFAULT '[]',
    "images" JSONB NOT NULL DEFAULT '[]',
    "sourceSnapshotId" UUID,
    "changeNote" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approvedById" UUID,
    "approvedAt" TIMESTAMPTZ(3),
    "publishedById" UUID,
    "publishedAt" TIMESTAMPTZ(3),
    "archivedAt" TIMESTAMPTZ(3),

    CONSTRAINT "ProductRevision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."KnowledgeEntry" (
    "id" UUID NOT NULL,
    "entryKey" TEXT NOT NULL,
    "type" "app"."KnowledgeType" NOT NULL,
    "productId" UUID,
    "policyKind" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "publishedVersionId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "KnowledgeEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."KnowledgeVersion" (
    "id" UUID NOT NULL,
    "entryId" UUID NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "status" "app"."ContentStatus" NOT NULL DEFAULT 'DRAFT',
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "sourceUrl" TEXT NOT NULL,
    "sourceSection" TEXT,
    "sourceSnapshotId" UUID,
    "changeNote" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approvedById" UUID,
    "approvedAt" TIMESTAMPTZ(3),
    "publishedById" UUID,
    "publishedAt" TIMESTAMPTZ(3),
    "archivedAt" TIMESTAMPTZ(3),

    CONSTRAINT "KnowledgeVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."OfferCache" (
    "productId" UUID NOT NULL,
    "dataSource" "app"."OfferDataSource" NOT NULL,
    "hasOffer" BOOLEAN NOT NULL,
    "priceAmount" DECIMAL(18,4),
    "regularPriceAmount" DECIMAL(18,4),
    "currency" CHAR(3),
    "onSale" BOOLEAN NOT NULL DEFAULT false,
    "availability" "app"."OfferAvailability" NOT NULL DEFAULT 'UNKNOWN',
    "fetchedAt" TIMESTAMPTZ(3) NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "OfferCache_pkey" PRIMARY KEY ("productId")
);

-- CreateTable
CREATE TABLE "app"."Lead" (
    "id" UUID NOT NULL,
    "fullName" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "email" TEXT,
    "message" TEXT,
    "productId" UUID,
    "chatSessionId" UUID,
    "source" "app"."LeadSource" NOT NULL DEFAULT 'FORM',
    "consentAt" TIMESTAMPTZ(3) NOT NULL,
    "privacyVersion" TEXT NOT NULL,
    "status" "app"."LeadStatus" NOT NULL DEFAULT 'NEW',
    "assignedToId" UUID,
    "closedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Lead_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."ChatSession" (
    "id" UUID NOT NULL,
    "ownerTokenHash" CHAR(64) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastActiveAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "revokedAt" TIMESTAMPTZ(3),

    CONSTRAINT "ChatSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."ChatTurn" (
    "id" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "clientMessageId" UUID NOT NULL,
    "status" "app"."ChatTurnStatus" NOT NULL DEFAULT 'PENDING',
    "errorCode" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMPTZ(3),
    "completedAt" TIMESTAMPTZ(3),

    CONSTRAINT "ChatTurn_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."ChatMessage" (
    "id" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "turnId" UUID NOT NULL,
    "role" "app"."ChatRole" NOT NULL,
    "content" TEXT NOT NULL,
    "redactions" JSONB NOT NULL DEFAULT '{}',
    "citations" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChatMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."AuditLog" (
    "id" UUID NOT NULL,
    "actorType" "app"."AuditActorType" NOT NULL,
    "actorId" UUID,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "requestId" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."UsageBucket" (
    "scope" TEXT NOT NULL,
    "subjectHash" CHAR(64) NOT NULL,
    "windowStart" TIMESTAMPTZ(3) NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "UsageBucket_pkey" PRIMARY KEY ("scope","subjectHash","windowStart")
);

-- CreateIndex
CREATE UNIQUE INDEX "StaffProfile_email_key" ON "app"."StaffProfile"("email");

-- CreateIndex
CREATE INDEX "SourceSnapshot_sourceKey_fetchedAt_idx" ON "app"."SourceSnapshot"("sourceKey", "fetchedAt");

-- CreateIndex
CREATE UNIQUE INDEX "SourceSnapshot_sourceKey_contentSha256_key" ON "app"."SourceSnapshot"("sourceKey", "contentSha256");

-- CreateIndex
CREATE UNIQUE INDEX "Category_categoryKey_key" ON "app"."Category"("categoryKey");

-- CreateIndex
CREATE UNIQUE INDEX "Category_slug_key" ON "app"."Category"("slug");

-- CreateIndex
CREATE INDEX "Category_status_sortOrder_idx" ON "app"."Category"("status", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "Product_productKey_key" ON "app"."Product"("productKey");

-- CreateIndex
CREATE UNIQUE INDEX "Product_slug_key" ON "app"."Product"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "Product_wooCommerceProductId_key" ON "app"."Product"("wooCommerceProductId");

-- CreateIndex
CREATE UNIQUE INDEX "Product_publishedRevisionId_key" ON "app"."Product"("publishedRevisionId");

-- CreateIndex
CREATE INDEX "Product_categoryId_idx" ON "app"."Product"("categoryId");

-- CreateIndex
CREATE INDEX "ProductRevision_productId_status_idx" ON "app"."ProductRevision"("productId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ProductRevision_productId_revisionNumber_key" ON "app"."ProductRevision"("productId", "revisionNumber");

-- CreateIndex
CREATE UNIQUE INDEX "KnowledgeEntry_entryKey_key" ON "app"."KnowledgeEntry"("entryKey");

-- CreateIndex
CREATE UNIQUE INDEX "KnowledgeEntry_publishedVersionId_key" ON "app"."KnowledgeEntry"("publishedVersionId");

-- CreateIndex
CREATE INDEX "KnowledgeEntry_type_productId_idx" ON "app"."KnowledgeEntry"("type", "productId");

-- CreateIndex
CREATE INDEX "KnowledgeVersion_entryId_status_idx" ON "app"."KnowledgeVersion"("entryId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "KnowledgeVersion_entryId_versionNumber_key" ON "app"."KnowledgeVersion"("entryId", "versionNumber");

-- CreateIndex
CREATE INDEX "OfferCache_expiresAt_idx" ON "app"."OfferCache"("expiresAt");

-- CreateIndex
CREATE INDEX "Lead_status_createdAt_idx" ON "app"."Lead"("status", "createdAt");

-- CreateIndex
CREATE INDEX "Lead_assignedToId_status_idx" ON "app"."Lead"("assignedToId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ChatSession_ownerTokenHash_key" ON "app"."ChatSession"("ownerTokenHash");

-- CreateIndex
CREATE INDEX "ChatSession_expiresAt_idx" ON "app"."ChatSession"("expiresAt");

-- CreateIndex
CREATE INDEX "ChatTurn_sessionId_createdAt_idx" ON "app"."ChatTurn"("sessionId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ChatTurn_sessionId_clientMessageId_key" ON "app"."ChatTurn"("sessionId", "clientMessageId");

-- CreateIndex
CREATE UNIQUE INDEX "ChatTurn_id_sessionId_key" ON "app"."ChatTurn"("id", "sessionId");

-- CreateIndex
CREATE INDEX "ChatMessage_sessionId_createdAt_idx" ON "app"."ChatMessage"("sessionId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ChatMessage_turnId_role_key" ON "app"."ChatMessage"("turnId", "role");

-- CreateIndex
CREATE INDEX "AuditLog_entityType_entityId_createdAt_idx" ON "app"."AuditLog"("entityType", "entityId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_actorId_createdAt_idx" ON "app"."AuditLog"("actorId", "createdAt");

-- CreateIndex
CREATE INDEX "UsageBucket_expiresAt_idx" ON "app"."UsageBucket"("expiresAt");

-- AddForeignKey
ALTER TABLE "app"."Product" ADD CONSTRAINT "Product_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "app"."Category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."Product" ADD CONSTRAINT "Product_publishedRevisionId_fkey" FOREIGN KEY ("publishedRevisionId") REFERENCES "app"."ProductRevision"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."ProductRevision" ADD CONSTRAINT "ProductRevision_productId_fkey" FOREIGN KEY ("productId") REFERENCES "app"."Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."ProductRevision" ADD CONSTRAINT "ProductRevision_sourceSnapshotId_fkey" FOREIGN KEY ("sourceSnapshotId") REFERENCES "app"."SourceSnapshot"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."ProductRevision" ADD CONSTRAINT "ProductRevision_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "app"."StaffProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."ProductRevision" ADD CONSTRAINT "ProductRevision_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "app"."StaffProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."ProductRevision" ADD CONSTRAINT "ProductRevision_publishedById_fkey" FOREIGN KEY ("publishedById") REFERENCES "app"."StaffProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."KnowledgeEntry" ADD CONSTRAINT "KnowledgeEntry_productId_fkey" FOREIGN KEY ("productId") REFERENCES "app"."Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."KnowledgeEntry" ADD CONSTRAINT "KnowledgeEntry_publishedVersionId_fkey" FOREIGN KEY ("publishedVersionId") REFERENCES "app"."KnowledgeVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."KnowledgeVersion" ADD CONSTRAINT "KnowledgeVersion_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "app"."KnowledgeEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."KnowledgeVersion" ADD CONSTRAINT "KnowledgeVersion_sourceSnapshotId_fkey" FOREIGN KEY ("sourceSnapshotId") REFERENCES "app"."SourceSnapshot"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."KnowledgeVersion" ADD CONSTRAINT "KnowledgeVersion_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "app"."StaffProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."KnowledgeVersion" ADD CONSTRAINT "KnowledgeVersion_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "app"."StaffProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."KnowledgeVersion" ADD CONSTRAINT "KnowledgeVersion_publishedById_fkey" FOREIGN KEY ("publishedById") REFERENCES "app"."StaffProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."OfferCache" ADD CONSTRAINT "OfferCache_productId_fkey" FOREIGN KEY ("productId") REFERENCES "app"."Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."Lead" ADD CONSTRAINT "Lead_productId_fkey" FOREIGN KEY ("productId") REFERENCES "app"."Product"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."Lead" ADD CONSTRAINT "Lead_chatSessionId_fkey" FOREIGN KEY ("chatSessionId") REFERENCES "app"."ChatSession"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."Lead" ADD CONSTRAINT "Lead_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "app"."StaffProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."ChatTurn" ADD CONSTRAINT "ChatTurn_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "app"."ChatSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."ChatMessage" ADD CONSTRAINT "ChatMessage_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "app"."ChatSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."ChatMessage" ADD CONSTRAINT "ChatMessage_turnId_sessionId_fkey" FOREIGN KEY ("turnId", "sessionId") REFERENCES "app"."ChatTurn"("id", "sessionId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."AuditLog" ADD CONSTRAINT "AuditLog_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "app"."StaffProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
