/**
 * @file integration.test.ts
 * @purpose Verify HTTP device sync, DeviceHour aggregation, admin CRUD, preview PNG, 409 overflow, providers, and SmartThings.
 * @author Kalendar contributors
 * @date 2026-12-19
 * @version 0.2.0
 */
import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { hashPassword } from "better-auth/crypto";
import { openDatabase } from "../src/database.ts";
import { createApp } from "../src/app.ts";
import { authorizeDevice, createContent, provisionDevice, publishRevision } from "../src/repository.ts";
import { SCREEN_HEIGHT, SCREEN_WIDTH } from "../src/bundle.ts";
import { buildWidgetsFromIcs, parseIcsEvents } from "../src/providers/ics-calendar.ts";

test("real SQLite HTTP device session, DeviceHour telemetry, and MCP auth boundary", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "k4-test-"));
  const url = "file:" + path.join(directory, "test.sqlite").replaceAll("\\", "/");
  const database = await openDatabase(url);
  try {
    execFileSync(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "deploy"], {
      env: { ...process.env, DATABASE_URL: url },
      stdio: "pipe"
    });
    const family = await database.family.create({ data: { name: "Synthetic" } });
    const accountId = randomUUID();
    await database.user.create({
      data: {
        id: accountId,
        name: "Demo",
        email: "demo@example.invalid",
        emailVerified: true,
        createdAt: new Date(),
        updatedAt: new Date()
      }
    });
    await database.account.create({
      data: {
        id: randomUUID(),
        accountId,
        providerId: "credential",
        userId: accountId,
        password: await hashPassword("SyntheticPassword!123"),
        createdAt: new Date(),
        updatedAt: new Date()
      }
    });
    await database.member.create({ data: { userId: accountId, familyId: family.id, role: "admin" } });
    const credential = await provisionDevice(database, family.id, "Demo");
    await publishRevision(database, credential.deviceId);
    const other = await database.family.create({ data: { name: "Another family" } });
    const inaccessible = await provisionDevice(database, other.id, "Other");
    await assert.rejects(() => authorizeDevice(database, { userId: accountId, scopes: new Set() }, inaccessible.deviceId), /not accessible/);

    const app = createApp(database, {
      DATABASE_URL: url,
      PUBLIC_BASE_URL: "http://localhost:3000",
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
      const headers = { Authorization: "Bearer " + credential.token };
      const initial = await fetch(origin + "/v1/device/bundle", { headers });
      assert.equal(initial.status, 200);
      assert.equal(initial.headers.get("etag"), '"1"');
      assert.equal(Buffer.from(await initial.arrayBuffer()).subarray(0, 4).toString(), "K4P1");
      assert.equal((await fetch(origin + "/v1/device/bundle", { headers: { ...headers, "If-None-Match": '"1"' } })).status, 304);
      assert.equal((await fetch(origin + "/v1/device/bundle")).status, 401);

      const occurredAtHour10 = 1766138400; // 2025-12-19T10:00:00Z -> UTC hour 10
      const event = {
        version: 1,
        events: [
          { id: "test-1", kind: "applied", revision: 1, occurredAt: occurredAtHour10 },
          { id: "test-2", kind: "telemetry", revision: 1, occurredAt: occurredAtHour10 + 120, battery: 82, wakeCount: 4 },
          { id: "test-3", kind: "interaction", revision: 1, occurredAt: occurredAtHour10 + 180, widgetId: 1 }
        ]
      };
      const sendEvents = () =>
        fetch(origin + "/v1/device/events", {
          method: "POST",
          headers: { ...headers, "Content-Type": "application/json" },
          body: JSON.stringify(event)
        });
      assert.deepEqual(await (await sendEvents()).json(), { accepted: 3, duplicates: 0 });
      assert.deepEqual(await (await sendEvents()).json(), { accepted: 0, duplicates: 3 });

      const deviceHour = await database.deviceHour.findUnique({
        where: { deviceId_hour: { deviceId: credential.deviceId, hour: 10 } }
      });
      assert.ok(deviceHour);
      assert.equal(deviceHour.samples, 3);
      assert.equal(deviceHour.wakes, 2);

      const login = await fetch(origin + "/api/auth/sign-in/email", {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: "http://localhost:3000" },
        body: JSON.stringify({ email: "demo@example.invalid", password: "SyntheticPassword!123" })
      });
      assert.equal(login.status, 200);
      const cookie = login.headers.get("set-cookie");
      assert.ok(cookie);
      assert.equal((await fetch(origin + "/v1/admin/devices", { headers: { Cookie: cookie } })).status, 200);

      const denied = await fetch(origin + "/mcp", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      assert.equal(denied.status, 401);
      assert.match(denied.headers.get("www-authenticate") ?? "", /Bearer/);

      const authHeaders = { Cookie: cookie, Origin: "http://localhost:3000", "Content-Type": "application/json" };
      const redirect = "http://127.0.0.1:4000/callback";
      const registration = await fetch(origin + "/api/auth/oauth2/register", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          client_name: "Synthetic test",
          application_type: "native",
          redirect_uris: [redirect],
          grant_types: ["authorization_code"],
          response_types: ["code"],
          token_endpoint_auth_method: "none",
          scope: "device:read"
        })
      });
      assert.equal(registration.status, 201, await registration.clone().text());
      const client = await registration.json();
      const verifier = randomBytes(48).toString("base64url");
      const challenge = createHash("sha256").update(verifier).digest("base64url");
      const authorizeQuery = new URLSearchParams({
        client_id: client.client_id,
        response_type: "code",
        redirect_uri: redirect,
        scope: "device:read",
        state: randomUUID(),
        code_challenge: challenge,
        code_challenge_method: "S256",
        resource: "http://localhost:3000/mcp"
      });
      const authorization = await fetch(origin + "/api/auth/oauth2/authorize?" + authorizeQuery, {
        headers: { Cookie: cookie },
        redirect: "manual"
      });
      assert.equal(authorization.status, 200, await authorization.clone().text());
      const consentLocation = new URL((await authorization.json()).url, "http://localhost:3000");
      assert.equal(consentLocation.pathname, "/consent");
      const consent = await fetch(origin + "/api/auth/oauth2/consent", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ accept: true, oauth_query: consentLocation.search.slice(1) })
      });
      assert.equal(consent.status, 200, await consent.clone().text());
      const code = new URL((await consent.json()).url).searchParams.get("code");
      assert.ok(code);
      const tokenResponse = await fetch(origin + "/api/auth/oauth2/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          client_id: client.client_id,
          code,
          redirect_uri: redirect,
          code_verifier: verifier,
          resource: "http://localhost:3000/mcp"
        })
      });
      assert.equal(tokenResponse.status, 200, await tokenResponse.clone().text());
      const access = await tokenResponse.json();
      assert.ok(access.access_token);
      const mcpResponse = await fetch(origin + "/mcp", {
        method: "POST",
        headers: {
          Authorization: "Bearer " + access.access_token,
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          "MCP-Protocol-Version": "2026-07-28",
          "Mcp-Method": "server/discover"
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "server/discover",
          params: { _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {} } }
        })
      });
      assert.equal(mcpResponse.status, 200, await mcpResponse.clone().text());
      const envelope = { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {} };
      async function mcpCall(method: string, parameters: Record<string, unknown>) {
        const callHeaders = {
          Authorization: "Bearer " + access.access_token,
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          "MCP-Protocol-Version": "2026-07-28",
          "Mcp-Method": method
        };
        const result = await fetch(origin + "/mcp", {
          method: "POST",
          headers: { ...callHeaders, ...(typeof parameters.name === "string" ? { "Mcp-Name": parameters.name } : {}) },
          body: JSON.stringify({ jsonrpc: "2.0", id: 2, method, params: { ...parameters, _meta: envelope } })
        });
        assert.equal(result.status, 200, await result.clone().text());
        return result.json();
      }
      const tools = await mcpCall("tools/list", {});
      assert.equal(tools.result.tools.length, 14);
      const listed = await mcpCall("tools/call", { name: "list_devices", arguments: {} });
      assert.deepEqual(JSON.parse(listed.result.content[0].text).map((device: { id: string }) => device.id), [credential.deviceId]);
      const deniedMutation = await mcpCall("tools/call", { name: "refresh_device", arguments: { deviceId: credential.deviceId } });
      assert.equal(deniedMutation.result.isError, true);
      await database.device.update({ where: { id: credential.deviceId }, data: { revoked: true } });
      assert.equal((await fetch(origin + "/v1/device/bundle", { headers })).status, 401);
    } finally {
      server.close();
    }
  } finally {
    await database.$disconnect();
    await rm(directory, { recursive: true, force: true });
  }
});

test("admin CRUD, preview PNG, K4P1 409 overflow mapping, providers, and SmartThings webhook", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "k4-m3-"));
  const photosRoot = path.join(directory, "photos");
  const albumDir = path.join(photosRoot, "familia");
  await mkdir(albumDir, { recursive: true });
  const sampleImage = await readFile("demo/01-familia.jpg");
  await writeFile(path.join(albumDir, "01.jpg"), sampleImage);

  const url = "file:" + path.join(directory, "m3.sqlite").replaceAll("\\", "/");
  const database = await openDatabase(url);
  try {
    execFileSync(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "deploy"], {
      env: { ...process.env, DATABASE_URL: url },
      stdio: "pipe"
    });

    const family = await database.family.create({ data: { name: "Casa Silva" } });
    const userId = randomUUID();
    await database.user.create({
      data: {
        id: userId,
        name: "Ana",
        email: "ana@example.invalid",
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
        password: await hashPassword("CasaSilvaSeguro!2026"),
        createdAt: new Date(),
        updatedAt: new Date()
      }
    });
    await database.member.create({ data: { userId, familyId: family.id, role: "admin" } });
    const device = await provisionDevice(database, family.id, "Cozinha");
    await publishRevision(database, device.deviceId);

    const webhookSecret = "smartthings-secret-token-01";
    const app = createApp(database, {
      DATABASE_URL: url,
      PUBLIC_BASE_URL: "http://127.0.0.1:3000",
      BETTER_AUTH_SECRET: randomBytes(48).toString("hex"),
      PORT: 3000,
      LISTEN_HOST: "127.0.0.1",
      ALLOW_INSECURE_DEMO: "0",
      ALLOW_INSECURE_HTTP: "1",
      SMARTTHINGS_WEBHOOK_SECRET: webhookSecret,
      LOCAL_PHOTOS_ROOT: photosRoot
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
        body: JSON.stringify({ email: "ana@example.invalid", password: "CasaSilvaSeguro!2026" })
      });
      assert.equal(login.status, 200);
      const cookie = login.headers.get("set-cookie");
      assert.ok(cookie);
      // Verify ALLOW_INSECURE_HTTP=1 did not mark cookie Secure on LAN HTTP
      assert.equal(/;\s*Secure\b/i.test(cookie), false);

      const authHeaders = { Cookie: cookie, "Content-Type": "application/json" };

      // GET /v1/admin/me
      const meResp = await fetch(origin + "/v1/admin/me", { headers: { Cookie: cookie } });
      assert.equal(meResp.status, 200);
      const me = await meResp.json();
      assert.equal(me.user.email, "ana@example.invalid");
      assert.equal(me.families[0].id, family.id);

      // Upload photo via JSON base64 + anchor
      const uploadJson = await fetch(`${origin}/v1/admin/devices/${device.deviceId}/photos`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ filename: "01.jpg", dataBase64: sampleImage.toString("base64"), anchor: "top-right" })
      });
      assert.equal(uploadJson.status, 201);
      const photo1 = await uploadJson.json();
      assert.ok(photo1.photoId);

      // Upload photo via raw image/jpeg
      const uploadRaw = await fetch(`${origin}/v1/admin/devices/${device.deviceId}/photos?anchor=bottom-left`, {
        method: "POST",
        headers: { Cookie: cookie, "Content-Type": "image/jpeg" },
        body: sampleImage
      });
      assert.equal(uploadRaw.status, 201);
      const photo2 = await uploadRaw.json();

      // Update photo anchor
      const patchPhoto = await fetch(`${origin}/v1/admin/devices/${device.deviceId}/photos/${photo1.photoId}`, {
        method: "PATCH",
        headers: authHeaders,
        body: JSON.stringify({ anchor: "top-left" })
      });
      assert.equal(patchPhoto.status, 200);

      // Create & patch widget with anchor
      const createWidget = await fetch(`${origin}/v1/admin/devices/${device.deviceId}/widgets`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          type: "agenda",
          title: "10:00",
          lines: ["Pediatra", "Hoje"],
          priority: true,
          anchor: "top-right"
        })
      });
      assert.equal(createWidget.status, 201);
      const createdWidget = await createWidget.json();

      const patchWidget = await fetch(`${origin}/v1/admin/devices/${device.deviceId}/widgets/${createdWidget.widgetId}`, {
        method: "PATCH",
        headers: authHeaders,
        body: JSON.stringify({ title: "10:30", anchor: "bottom-right" })
      });
      assert.equal(patchWidget.status, 200);

      // PATCH /settings
      const patchSettings = await fetch(`${origin}/v1/admin/devices/${device.deviceId}/settings`, {
        method: "PATCH",
        headers: authHeaders,
        body: JSON.stringify({ photoSeconds: 180, widgetSeconds: 45, baseSeconds: 600, maximumSeconds: 2400 })
      });
      assert.equal(patchSettings.status, 200);

      // GET /preview.png -> valid 600x800 16-level quantized PNG
      const previewResp = await fetch(
        `${origin}/v1/admin/devices/${device.deviceId}/preview.png?photoIndex=0&widgetId=${createdWidget.widgetId}`,
        { headers: { Cookie: cookie } }
      );
      assert.equal(previewResp.status, 200);
      assert.equal(previewResp.headers.get("content-type"), "image/png");
      const previewBuf = Buffer.from(await previewResp.arrayBuffer());
      const previewMeta = await sharp(previewBuf).metadata();
      assert.equal(previewMeta.width, SCREEN_WIDTH);
      assert.equal(previewMeta.height, SCREEN_HEIGHT);
      const previewRaw = await sharp(previewBuf).greyscale().removeAlpha().raw().toBuffer();
      assert.ok(previewRaw.every(value => value % 17 === 0));

      // GET /state
      const stateResp = await fetch(`${origin}/v1/admin/devices/${device.deviceId}/state`, {
        headers: { Cookie: cookie }
      });
      assert.equal(stateResp.status, 200);
      const state = await stateResp.json();
      assert.equal(state.photos.length, 2);
      assert.equal(state.widgets.length, 1);
      assert.equal(state.widgets[0].anchor, "bottom-right");
      assert.equal(state.device.photoSeconds, 180);

      // Delete second photo
      const delPhoto = await fetch(`${origin}/v1/admin/devices/${device.deviceId}/photos/${photo2.photoId}`, {
        method: "DELETE",
        headers: { Cookie: cookie }
      });
      assert.equal(delPhoto.status, 200);

      // Providers: Google gated status + ICS sync + local_photos path traversal block
      const providersResp = await fetch(`${origin}/v1/admin/families/${family.id}/providers`, {
        headers: { Cookie: cookie }
      });
      assert.equal(providersResp.status, 200);
      const providers = await providersResp.json();
      const googleCal = providers.find((p: { kind: string }) => p.kind === "google_calendar");
      assert.equal(googleCal.configured, false);
      assert.match(googleCal.note, /GOOGLE_CLIENT_ID/);

      // local_photos traversal attempt -> 403
      const traversalSync = await fetch(`${origin}/v1/admin/families/${family.id}/providers/local_photos/sync`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ directory: "../escape", deviceId: device.deviceId })
      });
      assert.equal(traversalSync.status, 403);

      // local_photos valid subpath -> imports 1 photo
      const validLocalSync = await fetch(`${origin}/v1/admin/families/${family.id}/providers/local_photos/sync`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ directory: "familia", deviceId: device.deviceId, anchor: "top-left" })
      });
      assert.equal(validLocalSync.status, 200);
      assert.equal((await validLocalSync.json()).imported, 1);

      // ICS calendar PUT + sync
      const now = new Date();
      const y = now.getUTCFullYear();
      const m = String(now.getUTCMonth() + 1).padStart(2, "0");
      const d = String(now.getUTCDate()).padStart(2, "0");
      const icsSample = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "BEGIN:VEVENT",
        `DTSTART:${y}${m}${d}`,
        "SUMMARY:Aniversário da Bia",
        "CATEGORIES:BIRTHDAY",
        "END:VEVENT",
        "BEGIN:VEVENT",
        `DTSTART:${y}${m}${d}T143000Z`,
        "SUMMARY:Reunião da escola",
        "END:VEVENT",
        "END:VCALENDAR"
      ].join("\r\n");

      const putIcs = await fetch(`${origin}/v1/admin/families/${family.id}/providers/ics_calendar`, {
        method: "PUT",
        headers: authHeaders,
        body: JSON.stringify({ enabled: true, config: { icsContent: icsSample, deviceId: device.deviceId } })
      });
      assert.equal(putIcs.status, 200);

      const syncIcs = await fetch(`${origin}/v1/admin/families/${family.id}/providers/ics_calendar/sync`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({})
      });
      assert.equal(syncIcs.status, 200);
      const syncResult = await syncIcs.json();
      assert.ok(syncResult.widgetTypes.includes("birthday"));
      assert.ok(syncResult.widgetTypes.includes("agenda"));

      // SmartThings webhook auth & signal propagation
      const stDenied = await fetch(`${origin}/v1/signals/smartthings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ familyId: family.id, signal: "sleeping" })
      });
      assert.equal(stDenied.status, 401);

      const stAccepted = await fetch(`${origin}/v1/signals/smartthings`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${webhookSecret}`
        },
        body: JSON.stringify({ familyId: family.id, capability: "presenceSensor", attribute: "presence", value: "present" })
      });
      assert.equal(stAccepted.status, 200);
      const stJson = await stAccepted.json();
      assert.equal(stJson.signal, "returning");
      assert.equal(stJson.updatedCount, 1);

      // K4P1 overflow mapping -> HTTP 409 instead of 500
      // With 2 photos, max widgets = floor(128 / 4) = 32; fill remaining slots and overflow
      const currentState = await (await fetch(`${origin}/v1/admin/devices/${device.deviceId}/state`, { headers: { Cookie: cookie } })).json();
      const currentCount = currentState.widgets.length;
      for (let i = currentCount; i < 32; i++) {
        await createContent(database, device.deviceId, {
          page: "home",
          type: "weather",
          title: `${20 + (i % 9)}°`,
          lines: ["Sol"],
          priority: false,
          validFrom: 0,
          validUntil: 0
        });
      }
      const overflowResp = await fetch(`${origin}/v1/admin/devices/${device.deviceId}/widgets`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ type: "weather", title: "25°", lines: ["Sol"], priority: false })
      });
      assert.equal(overflowResp.status, 409);
      const overflowJson = await overflowResp.json();
      assert.match(overflowJson.error, /Limite de pacote/);
    } finally {
      server.close();
    }
  } finally {
    await database.$disconnect();
    await rm(directory, { recursive: true, force: true });
  }
});

test("ICS parser handles folded lines, birthday detection, and weekend grouping", () => {
  const ics = [
    "BEGIN:VCALENDAR",
    "BEGIN:VEVENT",
    "DTSTART:20261219",
    "SUMMARY:Aniversário do ",
    " João",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "DTSTART:20261219T120000Z",
    "SUMMARY:Almoço em família",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "DTSTART:20261220T090000Z",
    "SUMMARY:Parque",
    "END:VEVENT",
    "END:VCALENDAR"
  ].join("\r\n");
  const events = parseIcsEvents(ics);
  assert.equal(events.length, 3);
  assert.equal(events[0].isBirthday, true);
  assert.equal(events[0].summary, "Aniversário do João");

  const widgets = buildWidgetsFromIcs(events, {
    page: "home",
    anchor: "auto",
    now: new Date(Date.UTC(2026, 11, 19, 8, 0, 0)),
    horizonDays: 7
  });
  assert.ok(widgets.some(w => w.type === "birthday" && w.title === "HOJE"));
  assert.ok(widgets.some(w => w.type === "weekend" && w.lines.includes("SÁBADO") && w.lines.includes("DOMINGO")));
});
