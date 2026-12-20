import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { openDatabase } from "../src/database.ts";
import { createAuth } from "../src/auth.ts";
import { symmetricEncrypt } from "better-auth/crypto";
import { provisionDevice, createContent } from "../src/repository.ts";
import { syncGoogleProvider } from "../src/providers/google.ts";

test("Google OAuth sync protects family membership, updates calendar widgets and imports selected photos once", async t => {
  const directory = await mkdtemp(path.join(tmpdir(), "k4-google-"));
  const databaseUrl = "file:" + path.join(directory, "google.sqlite").replaceAll("\\", "/");
  const database = await openDatabase(databaseUrl);
  t.after(async () => { await database.$disconnect(); await rm(directory, { recursive: true, force: true }); });
  execFileSync(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "deploy"], {
    env: { ...process.env, DATABASE_URL: databaseUrl }, stdio: "pipe"
  });

  const family = await database.family.create({ data: { name: "F1" } });
  const other = await database.family.create({ data: { name: "F2" } });
  const userId = randomUUID();
  await database.user.create({ data: { id: userId, name: "Teste", email: "google@example.invalid", emailVerified: true,
    createdAt: new Date(), updatedAt: new Date() } });
  await database.member.create({ data: { familyId: family.id, userId, role: "admin" } });
  const device = await provisionDevice(database, family.id, "K4");
  const second = await provisionDevice(database, family.id, "K4 extra");
  const config = { DATABASE_URL: databaseUrl, BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
    PUBLIC_BASE_URL: "https://k4.example.invalid", PORT: 3000, LISTEN_HOST: "127.0.0.1",
    ALLOW_INSECURE_DEMO: "0" as const, GOOGLE_CLIENT_ID: "synthetic", GOOGLE_CLIENT_SECRET: "synthetic" };
  const encryptedToken = await symmetricEncrypt({ key: config.BETTER_AUTH_SECRET, data: "synthetic" });
  await database.account.create({ data: { id: randomUUID(), accountId: "synthetic", providerId: "google", userId,
    accessToken: encryptedToken, accessTokenExpiresAt: new Date(Date.now() + 3600000),
    scope: "https://www.googleapis.com/auth/calendar.events.readonly,https://www.googleapis.com/auth/photospicker.mediaitems.readonly",
    createdAt: new Date(), updatedAt: new Date() } });
  const context = { userId, auth: createAuth(database, config) };
  let events = [{ summary: "Aniversário", eventType: "birthday", start: { date: new Date().toISOString().slice(0, 10) } }];
  let picked = false;
  const image = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#ffffff" } }).png().toBuffer();
  t.mock.method(globalThis, "fetch", async (input: URL | RequestInfo, init?: RequestInit) => {
    const url = new URL(String(input));
    assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer synthetic");
    if (url.hostname === "www.googleapis.com") return Response.json({ items: events });
    if (url.hostname === "lh3.googleusercontent.com") return new Response(new Uint8Array(image));
    assert.equal(url.hostname, "photospicker.googleapis.com");
    if (url.pathname === "/v1/sessions") return Response.json({ id: "test-picker", pickerUri: "https://photos.google.com/picker/test" });
    if (url.pathname === "/v1/sessions/test-picker") return Response.json({ id: "test-picker", mediaItemsSet: picked });
    if (url.pathname === "/v1/mediaItems") return Response.json({ mediaItems: [
      { type: "PHOTO", mediaFile: { baseUrl: "https://lh3.googleusercontent.com/test", mimeType: "image/png" } },
      { type: "VIDEO", mediaFile: { baseUrl: "https://lh3.googleusercontent.com/video", mimeType: "video/mp4" } }
    ] });
    throw new Error("Unexpected API URL");
  });
  const payload = { deviceId: device.deviceId };
  await assert.rejects(syncGoogleProvider(database, config, other.id, "google_calendar", payload, context), { status: 403 });
  await createContent(database, device.deviceId, { type: "notice", page: "home", title: "Manual", lines: [], anchor: "auto",
    priority: false, validFrom: 0, validUntil: 0 });
  await syncGoogleProvider(database, config, family.id, "google_calendar", payload, context);
  assert.equal(await database.contentWidget.count({ where: { deviceId: device.deviceId } }), 2);
  await syncGoogleProvider(database, config, family.id, "google_calendar", payload, context);
  assert.equal(await database.contentWidget.count({ where: { deviceId: device.deviceId } }), 2);
  events = [];
  await syncGoogleProvider(database, config, family.id, "google_calendar", payload, context);
  assert.equal(await database.contentWidget.count({ where: { deviceId: device.deviceId } }), 1);

  const selection = await syncGoogleProvider(database, config, family.id, "google_photos", payload, context);
  assert.equal(selection.synced, false);
  assert.ok("sessionId" in selection && selection.sessionId);
  const sessionId = selection.sessionId;
  await assert.rejects(syncGoogleProvider(database, config, family.id, "google_photos", { deviceId: second.deviceId, sessionId }, context), { status: 404 });
  const waiting = await syncGoogleProvider(database, config, family.id, "google_photos", { ...payload, sessionId }, context);
  assert.equal(waiting.synced, false);
  picked = true;
  const done = await syncGoogleProvider(database, config, family.id, "google_photos", { ...payload, sessionId }, context);
  assert.equal(done.synced, true);
  assert.equal(await database.photo.count({ where: { deviceId: device.deviceId } }), 1);
  await assert.rejects(syncGoogleProvider(database, config, family.id, "google_photos", { ...payload, sessionId }, context), { status: 404 });
});
