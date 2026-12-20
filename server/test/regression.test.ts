/**
 * @file regression.test.ts
 * @purpose Regression probes for widget rendering edge cases and unreachable provider error mapping.
 * @author Kalendar contributors
 * @date 2026-12-20
 * @version 0.1.0
 */
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { hashPassword } from "better-auth/crypto";
import { openDatabase } from "../src/database.ts";
import { createApp } from "../src/app.ts";
import { provisionDevice, publishRevision } from "../src/repository.ts";
import { renderCardPreview, renderPhoto } from "../src/render.ts";
import { resolveCardGeometry } from "../src/content.ts";
import { SCREEN_HEIGHT, SCREEN_WIDTH } from "../src/bundle.ts";
import sharp from "sharp";

test("renderCardPreview handles empty birthday lines and wide single-word PT-BR titles without crashing", async () => {
  const photo = await renderPhoto("demo/01-familia.jpg");

  // 1. birthday with empty lines (valid per contentInput schema and PWA form)
  const bdayPng = await renderCardPreview(photo, [{
    widgetId: 1,
    photoIndex: 0,
    flags: 0,
    ...resolveCardGeometry("birthday", "top-left", "top-left"),
    validFrom: 0,
    validUntil: 0,
    type: "birthday",
    title: "HOJE",
    lines: []
  }]);
  const bdayMeta = await sharp(bdayPng).metadata();
  assert.equal(bdayMeta.width, SCREEN_WIDTH);
  assert.equal(bdayMeta.height, SCREEN_HEIGHT);

  // 2. weather with single PT-BR word "Nublado" (136x136 tile)
  const weatherPng = await renderCardPreview(photo, [{
    widgetId: 2,
    photoIndex: 0,
    flags: 0,
    ...resolveCardGeometry("weather", "top-left", "top-left"),
    validFrom: 0,
    validUntil: 0,
    type: "weather",
    title: "Nublado",
    lines: []
  }]);
  const weatherMeta = await sharp(weatherPng).metadata();
  assert.equal(weatherMeta.width, SCREEN_WIDTH);
  assert.equal(weatherMeta.height, SCREEN_HEIGHT);

  // 3. unbroken 50-char title within contentInput max(50)
  const longPng = await renderCardPreview(photo, [{
    widgetId: 3,
    photoIndex: 0,
    flags: 0,
    ...resolveCardGeometry("agenda", "top-left", "top-left"),
    validFrom: 0,
    validUntil: 0,
    type: "agenda",
    title: "W".repeat(50),
    lines: ["M".repeat(100)]
  }]);
  const longMeta = await sharp(longPng).metadata();
  assert.equal(longMeta.width, SCREEN_WIDTH);
  assert.equal(longMeta.height, SCREEN_HEIGHT);
});

test("admin widget creation and provider sync map edge cases to 201/400/502 rather than HTTP 500", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "k4-reg-"));
  const url = "file:" + path.join(directory, "reg.sqlite").replaceAll("\\", "/");
  const database = await openDatabase(url);
  try {
    execFileSync(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "deploy"], {
      env: { ...process.env, DATABASE_URL: url },
      stdio: "pipe"
    });
    const family = await database.family.create({ data: { name: "Reg" } });
    const userId = randomUUID();
    await database.user.create({
      data: {
        id: userId,
        name: "Reg",
        email: "reg@example.invalid",
        emailVerified: true,
        createdAt: new Date(),
        updatedAt: new Date()
      }
    });
    await database.account.create({
      data: {
        id: randomUUID(),
        accountId: userId,
        providerId: "credential",
        userId,
        password: await hashPassword("Pass!123456"),
        createdAt: new Date(),
        updatedAt: new Date()
      }
    });
    await database.member.create({ data: { userId, familyId: family.id, role: "admin" } });
    const dev = await provisionDevice(database, family.id, "K4");
    await publishRevision(database, dev.deviceId);

    const app = createApp(database, {
      DATABASE_URL: url,
      PUBLIC_BASE_URL: "http://127.0.0.1:3000",
      BETTER_AUTH_SECRET: randomBytes(48).toString("hex"),
      PORT: 3000,
      LISTEN_HOST: "127.0.0.1",
      ALLOW_INSECURE_DEMO: "1"
    });
    const server = app.listen(0, "127.0.0.1");
    try {
      await new Promise<void>(resolve => server.once("listening", resolve));
      const address = server.address();
      assert.ok(address && typeof address !== "string");
      const origin = "http://127.0.0.1:" + address.port;

      const login = await fetch(origin + "/api/auth/sign-in/email", {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: "http://127.0.0.1:3000" },
        body: JSON.stringify({ email: "reg@example.invalid", password: "Pass!123456" })
      });
      assert.equal(login.status, 200);
      const cookie = login.headers.get("set-cookie")!;
      const headers = { Cookie: cookie, "Content-Type": "application/json" };

      // Empty lines on birthday -> 201 (not 500)
      const bdayRes = await fetch(`${origin}/v1/admin/devices/${dev.deviceId}/widgets`, {
        method: "POST",
        headers,
        body: JSON.stringify({ type: "birthday", title: "HOJE", lines: [] })
      });
      assert.equal(bdayRes.status, 201);

      // Single wide PT-BR word on weather -> 201 (not 500)
      const weatherRes = await fetch(`${origin}/v1/admin/devices/${dev.deviceId}/widgets`, {
        method: "POST",
        headers,
        body: JSON.stringify({ type: "weather", title: "Nublado", lines: [] })
      });
      assert.equal(weatherRes.status, 201);

      // Whitespace-only title -> 400 validation error (not 500)
      const wsRes = await fetch(`${origin}/v1/admin/devices/${dev.deviceId}/widgets`, {
        method: "POST",
        headers,
        body: JSON.stringify({ type: "notice", title: "   ", lines: ["Oi"] })
      });
      assert.equal(wsRes.status, 400);

      // Unreachable ICS URL -> 502 (not 500)
      const icsRes = await fetch(`${origin}/v1/admin/families/${family.id}/providers/ics_calendar/sync`, {
        method: "POST",
        headers,
        body: JSON.stringify({ url: "http://127.0.0.1:1/cal.ics" })
      });
      assert.equal(icsRes.status, 502);

      // Unreachable Immich URL -> 502 (not 500)
      const immichRes = await fetch(`${origin}/v1/admin/families/${family.id}/providers/immich/sync`, {
        method: "POST",
        headers,
        body: JSON.stringify({ url: "http://127.0.0.1:1", apiKey: "test-key" })
      });
      assert.equal(immichRes.status, 502);
    } finally {
      server.close();
    }
  } finally {
    await database.$disconnect();
    await rm(directory, { recursive: true, force: true });
  }
});
