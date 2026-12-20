-- CreateTable
CREATE TABLE "ClientRelease" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "arch" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "binary" BLOB NOT NULL,
    "notes" TEXT NOT NULL DEFAULT '',
    "publishedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE UNIQUE INDEX "ClientRelease_arch_version_key" ON "ClientRelease"("arch", "version");

-- CreateIndex
CREATE INDEX "ClientRelease_arch_idx" ON "ClientRelease"("arch");
