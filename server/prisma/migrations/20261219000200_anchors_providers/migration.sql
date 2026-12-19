-- AlterTable
ALTER TABLE "ContentWidget" ADD COLUMN "anchor" TEXT NOT NULL DEFAULT 'auto';

-- AlterTable
ALTER TABLE "Photo" ADD COLUMN "anchor" TEXT NOT NULL DEFAULT 'top-left';
ALTER TABLE "Photo" ADD COLUMN "createdAt" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "ProviderConfig" (
    "familyId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "configJson" TEXT NOT NULL DEFAULT '{}',
    "updatedAt" INTEGER NOT NULL DEFAULT 0,

    PRIMARY KEY ("familyId", "kind"),
    CONSTRAINT "ProviderConfig_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
