-- Add short-lived Better Auth device requests without changing existing devices.
CREATE TABLE "DeviceCode" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "deviceCode" TEXT NOT NULL,
  "userCode" TEXT NOT NULL,
  "userId" TEXT,
  "expiresAt" DATETIME NOT NULL,
  "status" TEXT NOT NULL,
  "lastPolledAt" DATETIME,
  "pollingInterval" INTEGER,
  "clientId" TEXT,
  "scope" TEXT,
  "familyId" TEXT,
  "deviceName" TEXT,
  "targetId" TEXT
);
CREATE UNIQUE INDEX "DeviceCode_deviceCode_key" ON "DeviceCode"("deviceCode");
CREATE UNIQUE INDEX "DeviceCode_userCode_key" ON "DeviceCode"("userCode");
CREATE INDEX "DeviceCode_expiresAt_idx" ON "DeviceCode"("expiresAt");
