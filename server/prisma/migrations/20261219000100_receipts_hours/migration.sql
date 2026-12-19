-- CreateTable
CREATE TABLE "MutationReceipt" (
    "deviceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "response" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY ("deviceId", "userId", "requestId")
);

-- CreateTable
CREATE TABLE "DeviceHour" (
    "deviceId" TEXT NOT NULL,
    "hour" INTEGER NOT NULL,
    "samples" INTEGER NOT NULL DEFAULT 0,
    "wakes" INTEGER NOT NULL DEFAULT 0,

    PRIMARY KEY ("deviceId", "hour")
);

